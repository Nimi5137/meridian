/** Bounded worker logic. The caller supplies a privileged server-only client. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { fetchBoard, type Source } from './connectors';
import { processBatch, CollectingRecordStore, type RecordStore, type PipelineContext } from './pipeline';
import { SourceRegistry, type SourceRegistration } from './source-registry';
import type { FetchResult } from './sources';
import type { RawListing } from './normalize';

const claimSchema = z.object({
  task_id: z.string().uuid(),
  token: z.string().uuid(),
  source: z.enum(['greenhouse', 'lever', 'lever_eu', 'ashby', 'smartrecruiters']),
  board: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  company: z.string().min(1).max(200).refine((value) => !!value.trim()),
});

/**
 * Mission012 worker claim schema. Unlike the legacy worker, sources are not
 * limited to the five static ATS adapters: dynamic and feed-based sources are
 * registered in the source registry, so the source is a validated string
 * (non-empty, bounded) rather than a fixed enum.
 */
const mission12ClaimSchema = z.object({
  task_id: z.string().uuid(),
  token: z.string().uuid(),
  source: z.string().min(1).max(64),
  board: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  company: z.string().min(1).max(200).refine((value) => !!value.trim()),
});

/**
 * Run at most ten claims. Partial batches may already be committed on failure;
 * lease-fenced idempotent upserts make a subsequent retry safe. A successful
 * fetch is not enough: every batch and the final lease transition must succeed.
 */
export async function runIngestion(
  db: SupabaseClient,
  fetchListings: typeof fetchBoard = fetchBoard,
): Promise<{ processed: number; failed: number; imported: number }> {
  const scheduled = await db.rpc('enqueue_due_boards');
  if (scheduled.error) throw new Error('Could not enqueue due boards');
  let processed = 0, failed = 0, imported = 0;
  for (let i = 0; i < 10; i += 1) {
    const claim = await db.rpc('claim_ingestion_task');
    if (claim.error) throw new Error('Could not claim a task');
    if (!Array.isArray(claim.data)) throw new Error('Invalid task claim response');
    if (claim.data.length === 0) break;
    if (claim.data.length !== 1) throw new Error('Invalid task claim response');
    const parsed = claimSchema.safeParse(claim.data[0]);
    if (!parsed.success) throw new Error('Invalid task claim response');
    const task = parsed.data;
    processed += 1;
    try {
      const jobs = await fetchListings(task.source as Source, task.board, task.company);
      for (let offset = 0; offset < jobs.length; offset += 100) {
        const batch = jobs.slice(offset, offset + 100);
        const result = await db.rpc('commit_ingestion_batch', {
          p_id: task.task_id,
          p_token: task.token,
          p_jobs: batch,
        });
        if (result.error || result.data !== batch.length) throw new Error('Batch commit failed or lease lost');
      }
      const finished = await db.rpc('finish_ingestion_task', {
        p_id: task.task_id, p_token: task.token, p_success: true, p_count: jobs.length, p_error: null,
      });
      if (finished.error || finished.data !== true) throw new Error('Task lease lost before completion');
      imported += jobs.length;
    } catch {
      failed += 1;
      try {
        const finished = await db.rpc('finish_ingestion_task', {
          p_id: task.task_id, p_token: task.token, p_success: false, p_count: 0, p_error: 'Provider or storage error',
        });
        if (finished.error || finished.data !== true) console.error('Task failure could not be recorded; lease recovery will retry');
      } catch {
        console.error('Task failure could not be recorded; lease recovery will retry');
      }
    }
  }
  return { processed, failed, imported };
}

/** A fetch function resolved from a validated source registration. */
export type SourceFetchFn = (
  board: string,
  company: string,
  transport?: typeof fetch,
  env?: Record<string, string | undefined>,
) => Promise<RawListing[] | FetchResult>;

/** Normalize a fetch result (RawListing[] or FetchResult) into a FetchResult. */
function toFetchResult(result: RawListing[] | FetchResult): FetchResult {
  return Array.isArray(result)
    ? { listings: result, partial: false, reason: null, pages: 0, total: null, skipped: 0 }
    : result;
}

/**
 * Mission012 pipeline worker. Runs the full connected flow against the durable
 * ingestion queue: claim task → resolve registered source → fetch via adapter →
 * normalize → deduplicate → lifecycle → enrichment → lease-fenced persistent
 * commit → source health event → task completion.
 *
 * It preserves the existing queue, task claiming, lease fencing, and retry
 * guarantees: the batch is committed through the lease-fenced
 * `commit_ingestion_records` RPC, never a direct per-record write. Reads
 * (candidate lookup) go through the RecordStore; writes are buffered and
 * committed in one lease-fenced call, so a lost lease prevents the commit and a
 * retry is safe (idempotent upserts).
 *
 * SOURCE RESOLUTION (correction round 2): when a `registry` is provided, each
 * claimed (source, board, company) is resolved through the source registry to a
 * validated, enabled registration before any fetch. Unknown sources, missing
 * registrations, and unavailable adapters fail clearly. The registry, adapters,
 * and durable queue are therefore connected — the injected `fetchListings` is
 * only a test fallback used when no registry is supplied.
 *
 * The fetch adapter, store, and registry are injected so the flow is testable
 * without a hosted database or network.
 */
export interface Mission12WorkerOptions {
  /** Read-through store for candidate lookup and reconciliation. */
  store: RecordStore;
  /**
   * Operator source registry. When provided, each claimed source is resolved
   * through it (queued source + board → validated registration → adapter →
   * fetch → pipeline). Required for the production path.
   */
  registry?: SourceRegistry;
  /**
   * Resolves a validated registration to a fetch function (adapter selection).
   * Required when `registry` is provided.
   */
  resolveFetch?: (reg: SourceRegistration) => SourceFetchFn;
  /**
   * Test/fallback fetch function. Used only when no registry is supplied.
   * Production must supply `registry` + `resolveFetch`.
   */
  fetchListings?: (source: string, board: string, company: string, transport?: typeof fetch) => Promise<RawListing[] | FetchResult>;
  /** Optional AI adapter for enrichment. */
  enrichment?: { adapter: unknown; concurrency?: number };
  /** Max task claims per run. Default 10. */
  maxClaims?: number;
  /** Batch size for processing. Default 100. */
  batchSize?: number;
  /** Clock for deterministic lifecycle/enrichment timestamps. */
  now?: () => string;
}

export interface Mission12WorkerResult {
  processed: number;
  failed: number;
  imported: number;
  created: number;
  updated: number;
  merged: number;
  rejected: number;
  enriched: number;
  /** Records blocked from AI enrichment by the source-level policy (e.g. NAV). */
  enrichment_blocked: number;
}

/** Record a source health event (best-effort; observability must not break ingestion). */
async function recordEvent(
  db: SupabaseClient,
  source: string,
  board: string,
  event: 'fetch_success' | 'fetch_failure' | 'crawl_complete' | 'crawl_partial',
  fetched: number,
  created: number,
  merged: number,
  rejected: number,
  error: string | null,
): Promise<void> {
  try {
    const res = await db.rpc('record_source_ingestion_event', {
      p_source: source,
      p_board: board,
      p_event: event,
      p_fetched: fetched,
      p_created: created,
      p_merged: merged,
      p_rejected: rejected,
      p_error: error,
    });
    if (res.error) {
      console.error('Source health event could not be recorded');
    }
  } catch {
    console.error('Source health event could not be recorded');
  }
}

export async function runMission12Ingestion(
  db: SupabaseClient,
  options: Mission12WorkerOptions,
): Promise<Mission12WorkerResult> {
  const {
    store, registry, resolveFetch, fetchListings, enrichment,
    maxClaims = 10, batchSize = 100, now,
  } = options;
  const clock = now ?? (() => new Date().toISOString());

  const scheduled = await db.rpc('enqueue_due_boards');
  if (scheduled.error) throw new Error('Could not enqueue due boards');

  const result: Mission12WorkerResult = {
    processed: 0, failed: 0, imported: 0,
    created: 0, updated: 0, merged: 0, rejected: 0, enriched: 0,
    enrichment_blocked: 0,
  };

  for (let i = 0; i < maxClaims; i += 1) {
    const claim = await db.rpc('claim_ingestion_task');
    if (claim.error) throw new Error('Could not claim a task');
    if (!Array.isArray(claim.data)) throw new Error('Invalid task claim response');
    if (claim.data.length === 0) break;
    if (claim.data.length !== 1) throw new Error('Invalid task claim response');
    const parsed = mission12ClaimSchema.safeParse(claim.data[0]);
    if (!parsed.success) throw new Error('Invalid task claim response');
    const task = parsed.data;
    result.processed += 1;

    try {
      // Resolve the claimed source through the registry (production path).
      let fetchFn: SourceFetchFn | undefined;
      let registration: SourceRegistration | null = null;
      if (registry) {
        registration = registry.find(task.source, task.board, task.company);
        if (!registration) {
          throw new Error(`Unknown source: ${task.source}/${task.board}`);
        }
        if (!registration.schedule.enabled) {
          throw new Error(`Source not enabled: ${task.source}/${task.board}`);
        }
        if (!resolveFetch) {
          throw new Error('No adapter resolver configured for the source registry');
        }
        fetchFn = resolveFetch(registration);
      } else if (fetchListings) {
        // Test fallback: the injected fetch function stands in for the
        // registry + adapter path.
        fetchFn = (board, company, transport) =>
          fetchListings(task.source, board, company, transport);
      } else {
        throw new Error('No source resolution configured (registry or fetchListings)');
      }

      const fetchResult = toFetchResult(await fetchFn(task.board, task.company));
      const listings = fetchResult.listings;

      // Reads go through the real store; writes are buffered, not written
      // directly, so the lease-fenced RPC remains the only write path.
      const collecting = new CollectingRecordStore(store);
      const ctx: PipelineContext = {
        meta: { source: task.source, board: task.board, company: task.company, now: clock() },
        now: clock(),
        enrichment: enrichment as PipelineContext['enrichment'],
      };
      const { summary } = await processBatch(listings, collecting, ctx, batchSize);

      const records = collecting.clear();

      // Item 6: commit in bounded batches of at most 100 records. Every batch
      // uses the SAME task id and lease token (lease-fenced). A failed batch
      // stops further commits and fails the task; previously committed batches
      // remain safe under retry through idempotent upserts. The final task
      // completion happens only after every batch succeeds. Empty batches are
      // handled naturally (the loop simply does not run).
      const COMMIT_BATCH = 100;
      let committed = 0;
      for (let offset = 0; offset < records.length; offset += COMMIT_BATCH) {
        const batch = records.slice(offset, offset + COMMIT_BATCH);
        const commit = await db.rpc('commit_ingestion_records', {
          p_id: task.task_id,
          p_token: task.token,
          p_records: batch,
        });
        if (commit.error || commit.data !== batch.length) {
          throw new Error('Batch commit failed or lease lost');
        }
        committed += batch.length;
      }

      // Source health: a fully successful crawl (all records committed, no
      // rejections, and the fetch covered the full provider result set) is a
      // COMPLETE crawl; anything short is PARTIAL. The counts reflect ACTUAL
      // committed records, not merely fetched records.
      const complete = summary.rejected === 0 && committed === records.length && !fetchResult.partial;
      const healthError = fetchResult.partial ? (fetchResult.reason ?? 'Incomplete fetch') : null;
      await recordEvent(
        db, task.source, task.board,
        complete ? 'crawl_complete' : 'crawl_partial',
        committed, summary.created, summary.merged, summary.rejected, healthError,
      );

      const finished = await db.rpc('finish_ingestion_task', {
        p_id: task.task_id, p_token: task.token,
        p_success: true, p_count: committed, p_error: null,
      });
      if (finished.error || finished.data !== true) {
        throw new Error('Task lease lost before completion');
      }

      result.imported += committed;
      result.created += summary.created;
      result.updated += summary.updated;
      result.merged += summary.merged;
      result.rejected += summary.rejected;
      result.enriched += summary.enriched;
      result.enrichment_blocked += summary.enrichment_blocked;
    } catch (error) {
      result.failed += 1;
      const message = error instanceof Error ? error.message : 'Provider or storage error';
      await recordEvent(db, task.source, task.board, 'fetch_failure', 0, 0, 0, 0, message);
      try {
        const finished = await db.rpc('finish_ingestion_task', {
          p_id: task.task_id, p_token: task.token,
          p_success: false, p_count: 0, p_error: message,
        });
        if (finished.error || finished.data !== true) {
          console.error('Task failure could not be recorded; lease recovery will retry');
        }
      } catch {
        console.error('Task failure could not be recorded; lease recovery will retry');
      }
    }
  }
  return result;
}
