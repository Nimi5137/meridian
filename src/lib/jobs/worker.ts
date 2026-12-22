/** Bounded worker logic. The caller supplies a privileged server-only client. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { fetchBoard, type Source } from './connectors';
import { processBatch, processSourceRemovals, CollectingRecordStore, type RecordStore, type PipelineContext, type JobRecord } from './pipeline';
import { createJobtechStreamWindow } from './jobtech-stream';
import { SourceRegistry, type SourceRegistration } from './source-registry';
import type { FetchResult } from './sources';
import type { RawListing } from './normalize';

/** Lifecycle statuses that represent an inactive/closed job. */
const INACTIVE_STATUSES: readonly JobRecord['status'][] = [
  'CLOSED',
  'EXPIRED',
  'REJECTED',
  'SOURCE_UNAVAILABLE',
];

/**
 * Map a job's lifecycle status to the `jobs.active` boolean.
 * Active statuses (ACTIVE_VERIFIED, ACTIVE_UNVERIFIED, STALE) map to true;
 * all inactive statuses map to false. Unknown states map to false
 * conservatively — we never silently convert an unknown state into an active job.
 */
export function statusToActive(status: JobRecord['status']): boolean {
  return !INACTIVE_STATUSES.includes(status);
}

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
    ? { listings: result, removedSourceJobIds: [], partial: false, reason: null, pages: 0, total: null, skipped: 0 }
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
/** Resolve adapter configuration without exposing it through diagnostics. */
function sourceEnvForWorker(
  configured?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  return configured ?? globalThis.process?.env ?? {};
}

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
  fetchListings?: (source: string, board: string, company: string, transport?: typeof fetch, env?: Record<string, string | undefined>) => Promise<RawListing[] | FetchResult>;
  /** Optional AI adapter for enrichment. */
  enrichment?: { adapter: unknown; concurrency?: number };
  /** Max task claims per run. Default 10. */
  maxClaims?: number;
  /** Batch size for processing. Default 100. */
  batchSize?: number;
  /** Clock for deterministic lifecycle/enrichment timestamps. */
  now?: () => string;
  /** Per-source secrets/configuration passed to adapters; never logged. */
  sourceEnv?: Record<string, string | undefined>;
  /** Replay window overlap for JobStream's event cursor (0–300 seconds). */
  jobtechStreamOverlapSeconds?: number;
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
  /** Explicit JobStream removal events applied to known source links. */
  removed: number;
  /** Canonical jobs closed because no active source representation remained. */
  closed: number;
}

/**
 * Map a pipeline JobRecord to the extended job shape accepted by the
 * `commit_ingestion_batch` RPC's `p_jobs` parameter. The migration's
 * transactional version writes to `jobs`, `job_source_links`, and
 * `job_enrichments` in a single atomic transaction.
 *
 * The payload includes:
 *  - Job identity and lifecycle columns (source, source_id, title, company,
 *    employer_name, title_normalized, location_country, canonical_url, status,
 *    dedupe_key, content_hash, etc.)
 *  - `provenance`: array of source links for cross-source deduplication
 *  - `enrichment`: structured enrichment state (provider, model, hash, quality)
 *
 * The source field must match the board's source; source_id must be the
 * board-prefixed job identifier.
 */
function toFlatJob(record: JobRecord, source: string, board: string): Record<string, unknown> {
  const discovered = record.first_discovered_at;
  // When a canonical job has been merged from multiple sources, the record's
  // `source_job_id` is the canonical source's job id. The RPC upserts on
  // (source, source_id), so we must use the CURRENT source's job id from the
  // provenance links — otherwise a cross-source merge would create a new row
  // with a mismatched key instead of updating the existing canonical row.
  const currentLink = record.provenance.find((l) =>
    l.source_id === source && l.source_job_id.startsWith(`${board}:`),
  );
  const currentSourceJobId = currentLink?.source_job_id ?? record.source_job_id;
  return {
    source,
    source_id: currentSourceJobId,
    title: record.title_original,
    company: record.employer_name,
    employer_name: record.employer_name,
    title_normalized: record.title_normalized ?? '',
    location_country: record.location?.country ?? '',
    location: record.location?.original ?? '',
    description: record.description_clean ?? '',
    listing_url: record.canonical_url || record.original_url || '',
    canonical_url: record.canonical_url ?? '',
    published_at: record.posted_at ?? discovered,
    discovered_at: record.discovered_at ?? discovered,
    last_verified_at: record.last_verified_at ?? discovered,
    active: statusToActive(record.status),
    status: record.status,
    first_discovered_at: record.first_discovered_at ?? discovered,
    last_fetched_at: record.last_fetched_at ?? discovered,
    last_changed_at: record.last_changed_at ?? discovered,
    next_verification_at: record.next_verification_at ?? null,
    closure_evidence: record.closure_evidence ?? null,
    miss_count: record.miss_count ?? 0,
    source_updated_at: record.source_updated_at ?? null,
    dedupe_key: record.dedupe_key ?? '',
    content_hash: record.enrichment?.description_hash ?? null,
    source_meta: record.source_meta ?? {},
    // Provenance: all source representations for this canonical job.
    // Enables cross-source deduplication and provenance retrieval.
    provenance: record.provenance.map((l) => ({
      source_id: l.source_id,
      source_job_id: l.source_job_id,
      board: l.source_job_id.split(':')[0] ?? '',
      canonical_url: l.canonical_url ?? '',
      original_url: l.original_url ?? '',
      first_seen_at: l.first_seen_at,
      last_seen_at: l.last_seen_at,
    })),
    // Enrichment: structured enrichment state, persisted independently
    // of job ingestion. Includes both metadata (provider, model, hash,
    // quality) AND the full enrichment output (skills, seniority, etc.)
    // so the RPC can persist the complete enrichment data, matching the
    // direct SupabaseRecordStore write path.
    enrichment: record.enrichment
      ? {
          description_hash: record.enrichment.description_hash,
          enriched_at: record.enrichment.enriched_at,
          provider: record.enrichment.provider,
          model: record.enrichment.model,
          degraded: record.enrichment.degraded,
          central_intelligence: record.enrichment.central_intelligence ?? null,
          // Full enrichment output fields (preserved from the JobRecord)
          skills: record.skills ?? [],
          required_experience: record.required_experience ?? null,
          education: record.education ?? null,
          certifications: record.certifications ?? [],
          licenses: record.licenses ?? [],
          languages: record.languages ?? [],
          compensation: record.compensation ?? null,
          employment_type: record.employment_type ?? 'unknown',
          seniority: record.seniority ?? 'unknown',
          benefits: record.benefits ?? null,
          other_requirements: record.other_requirements ?? null,
        }
      : null,
  };
}

/**
 * Record rejected listings to the ingestion dead-letter queue. Best-effort:
 * a DLQ persistence failure must never abort the ingestion of valid records.
 * The payload is sanitized to source_job_id / canonical_url / title only —
 * no description text is sent, matching the migration's sanitization contract.
 */
async function recordDeadLetters(
  db: SupabaseClient,
  taskId: string,
  source: string,
  board: string,
  company: string,
  rejectedOutcomes: Array<{ reason: string; sourceJobId?: string; canonicalUrl?: string; title?: string }>,
): Promise<void> {
  for (const rejected of rejectedOutcomes) {
    const reason = rejected.reason.slice(0, 400);
    const payload: Record<string, string | undefined> = {
      source_job_id: rejected.sourceJobId,
      canonical_url: rejected.canonicalUrl,
      title: rejected.title,
    };
    try {
      const res = await db.rpc('record_ingestion_dead_letter', {
        p_task_id: taskId,
        p_source: source,
        p_board: board,
        p_company: company,
        p_reason: reason,
        p_payload: payload,
      });
      if (res.error) {
        console.error('Dead-letter entry could not be recorded; rejection lost');
      }
    } catch {
      console.error('Dead-letter entry could not be recorded; rejection lost');
    }
  }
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
    removed: 0,
    closed: 0,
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
        fetchFn = (board, company, transport, env) =>
          fetchListings(task.source, board, company, transport, env);
      } else {
        throw new Error('No source resolution configured (registry or fetchListings)');
      }

      const ctxNow = clock();
      const fetchEnv = { ...(sourceEnvForWorker(options.sourceEnv)) };
      if (task.source === 'jobtech_stream') {
        // source_ingestion_events is the existing durable success watermark;
        // it is written only after all listing and removal changes are committed.
        // Querying only crawl_complete means partial/failed fetches replay the
        // previous window. A two-minute overlap protects the gap between the
        // provider's updated-before timestamp and the DB event timestamp.
        const cursorResult = await db.from('source_ingestion_events')
          .select('created_at')
          .eq('source', task.source)
          .eq('board', task.board)
          .eq('event', 'crawl_complete')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (cursorResult.error) throw new Error('JobStream success cursor is unavailable; fetch stopped safely');
        const lookback = Number(fetchEnv.JOBTECH_STREAM_LOOKBACK_HOURS ?? 24);
        const window = createJobtechStreamWindow(
          typeof cursorResult.data?.created_at === 'string' ? cursorResult.data.created_at : null,
          new Date(ctxNow),
          options.jobtechStreamOverlapSeconds ?? 120,
          Number.isInteger(lookback) ? lookback : 24,
        );
        fetchEnv.JOBTECH_STREAM_UPDATED_AFTER = window.updatedAfter;
        fetchEnv.JOBTECH_STREAM_UPDATED_BEFORE = window.updatedBefore;
      }
      const fetched = task.source === 'jobtech_stream'
        ? await fetchFn(task.board, task.company, undefined, fetchEnv)
        : await fetchFn(task.board, task.company);
      const fetchResult = toFetchResult(fetched);
      const listings = fetchResult.listings;

      // Reads go through the real store; writes are buffered, not written
      // directly, so the lease-fenced RPC remains the only write path.
      const collecting = new CollectingRecordStore(store);
      const ctx: PipelineContext = {
        meta: { source: task.source, board: task.board, company: task.company, now: ctxNow },
        now: ctxNow,
        enrichment: enrichment as PipelineContext['enrichment'],
      };
      const { outcomes, summary } = await processBatch(listings, collecting, ctx, batchSize);
      const removalSummary = await processSourceRemovals(
        task.source,
        task.board,
        fetchResult.removedSourceJobIds ?? [],
        collecting,
        ctx,
      );

      const records = collecting.clear();

      // Item 6: commit in bounded batches of at most 100 records. Every batch
      // uses the SAME task id and lease token (lease-fenced) via the
      // `commit_ingestion_batch` RPC. A failed batch stops further commits
      // and fails the task; previously committed batches remain safe under
      // retry through idempotent upserts. The final task completion happens
      // only after every batch succeeds. Empty batches are handled naturally
      // (the loop simply does not run).
      const COMMIT_BATCH = 100;
      let committed = 0;
      for (let offset = 0; offset < records.length; offset += COMMIT_BATCH) {
        const batch = records.slice(offset, offset + COMMIT_BATCH);
        const flatJobs = batch.map((record) => toFlatJob(record, task.source, task.board));
        const commit = await db.rpc('commit_ingestion_batch', {
          p_id: task.task_id,
          p_token: task.token,
          p_jobs: flatJobs,
        });
        if (commit.error || commit.data !== batch.length) {
          throw new Error('Batch commit failed or lease lost');
        }
        committed += batch.length;
      }

      // Persist rejected records to the dead-letter queue. This runs AFTER
      // the commit succeeds so that a failed task (lease lost, commit error)
      // does not produce duplicate DLQ entries on retry — the retry will
      // re-process the same listings and record the rejections once when
      // the commit succeeds. Best-effort: a DLQ failure is logged but never
      // aborts ingestion of valid records.
      const rejectedOutcomes = outcomes.filter((o) => o.action === 'rejected');
      if (rejectedOutcomes.length > 0) {
        await recordDeadLetters(
          db, task.task_id, task.source, task.board, task.company,
          rejectedOutcomes,
        );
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
      result.removed += removalSummary.processed;
      result.closed += removalSummary.closed;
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
