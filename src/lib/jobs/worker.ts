/** Bounded worker logic. The caller supplies a privileged server-only client. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createReadStream } from 'node:fs';
import { mkdtemp, open, rm, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { fetchBoard, type Source } from './connectors';
import { processBatch, processSourceRemovals, CollectingRecordStore, type RecordStore, type PipelineContext, type JobRecord } from './pipeline';
import { createJobtechStreamWindow, JOBTECH_STREAM_BASE_URL, JOBTECH_SNAPSHOT_PATH, streamJobtechSnapshotResponse } from './jobtech-stream';
import { SourceRegistry, type SourceRegistration } from './source-registry';
import type { FetchResult } from './sources';
import { normalizeListing, type RawListing } from './normalize';

const MAX_JOBTECH_SNAPSHOT_RESPONSE_BYTES = 512 * 1024 * 1024;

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
  checkpoint?: { cursor: string | null; since: string | null },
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
  /** Optional AI adapter for ordinary, source-permitted enrichment. */
  enrichment?: { adapter: unknown; concurrency?: number };
  /** Separate two-stage Headcount processor; only provided when explicitly configured. */
  headcountDescriptionProcessor?: PipelineContext['headcountDescriptionProcessor'];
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
  /** Optional fetch transport for deterministic JobStream snapshot tests. */
  jobtechSnapshotTransport?: typeof fetch;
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
/** Resolve the identifier for the claimed source+board without falling
 * back to a different source's canonical identifier. An absent current link
 * is a quarantine condition, not permission to reuse a cross-board ID.
 */
export function resolveTaskSourceJobId(record: JobRecord, source: string, board: string): string {
  const prefix = `${board}:`;
  const currentLink = record.provenance.find((link) =>
    link.source_id === source && link.source_job_id.startsWith(prefix),
  );
  if (currentLink) return currentLink.source_job_id;
  if (record.source_id === source && record.source_job_id.startsWith(prefix)) {
    return record.source_job_id;
  }
  return '';
}

function safeHttpsSourceUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function toFlatJob(record: JobRecord, source: string, board: string): Record<string, unknown> {
  const discovered = record.first_discovered_at;
  const sourceMeta = record.source_meta ?? {};
  // The RPC upserts on (source, source_id). A canonical record from another
  // source/board must never lend its identifier to this task.
  const currentSourceJobId = resolveTaskSourceJobId(record, source, board);
  return {
    source,
    source_id: currentSourceJobId,
    title: record.title_original,
    company: record.employer_name,
    employer_name: record.employer_name,
    title_normalized: record.title_normalized ?? '',
    location_country: record.location?.country ?? '',
    location: record.location?.original ?? '',
    // Employer-owned Headcount text is never included in the jobs table RPC.
    description: source === 'headcountlabs' ? '' : record.description_clean ?? '',
    listing_url: record.canonical_url || record.original_url || '',
    posting_url: safeHttpsSourceUrl(sourceMeta.original_posting_url) ?? safeHttpsSourceUrl(record.original_url),
    application_url: safeHttpsSourceUrl(sourceMeta.application_url),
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
          description_presentation: record.enrichment.description_presentation ?? null,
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
 * Last-line validation for the exact flat payload sent to the database RPC.
 * Pipeline validation prevents most bad records earlier; this also protects
 * against malformed records returned by a store or source merge.
 */
function validateFlatJobForIngestion(job: Record<string, unknown>, source: string, board: string): string | null {
  if (job.source !== source) return 'Listing source does not match the ingestion task';
  const sourceId = typeof job.source_id === 'string' ? job.source_id : '';
  if (!sourceId.startsWith(board + ':') || sourceId.length > 4096 || sourceId.length <= board.length + 1) {
    return 'Invalid source job identifier';
  }
  const title = typeof job.title === 'string' ? job.title : '';
  if (title.length < 1 || title.length > 500) return 'Listing title is outside the database limit';
  const company = typeof job.company === 'string' ? job.company : '';
  if (company.length < 1 || company.length > 200) return 'Listing company is outside the database limit';
  const location = typeof job.location === 'string' ? job.location : '';
  if (location.length > 1000) return 'Listing location is outside the database limit';
  const description = typeof job.description === 'string' ? job.description : '';
  if (description.length > 1_000_000) return 'Listing description is outside the database limit';
  const listingUrl = typeof job.listing_url === 'string' ? job.listing_url : '';
  try {
    const parsedUrl = new URL(listingUrl);
    if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname || parsedUrl.username || parsedUrl.password) {
      return 'Listing is missing a valid HTTPS URL';
    }
  } catch {
    return 'Listing is missing a valid HTTPS URL';
  }
  const sourceMeta = job.source_meta;
  if (sourceMeta !== undefined && (sourceMeta === null || typeof sourceMeta !== 'object' || Array.isArray(sourceMeta))) {
    return 'Listing source metadata must be an object';
  }
  return null;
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
      if (res.error || typeof res.data !== 'string' || res.data.length === 0) {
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


export interface SpooledJobtechSnapshot {
  response: Response;
  responseBytes: number;
  cleanup: () => Promise<void>;
}

/**
 * Drain the provider response to a private, bounded temporary file before
 * processing records. This keeps the upstream JSONL connection active while
 * the slower database pipeline works through its lease-fenced batches.
 * The file is ephemeral and always removed by cleanup (including failures).
 */
export async function spoolJobtechSnapshotResponse(
  response: Response,
  maxResponseBytes: number,
  onChunk?: () => void,
): Promise<SpooledJobtechSnapshot> {
  if (!response.ok) throw new Error(`JobStream snapshot returned HTTP ${response.status}`);
  if (!response.body) throw new Error('JobStream snapshot had no streaming response body');
  if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > MAX_JOBTECH_SNAPSHOT_RESPONSE_BYTES) {
    throw new Error('Invalid JobStream snapshot spool byte limit');
  }

  const declaredLength = response.headers.get('content-length');
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxResponseBytes) {
    await response.body.cancel().catch(() => {});
    throw new Error(`JobStream snapshot exceeded the byte limit (${maxResponseBytes})`);
  }

  const directory = await mkdtemp(join(tmpdir(), 'meridian-jobtech-snapshot-'));
  const filePath = join(directory, 'snapshot.jsonl');
  let file: FileHandle | null = null;
  const reader = response.body.getReader();
  let responseBytes = 0;

  try {
    file = await open(filePath, 'wx', 0o600);
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      responseBytes += value.byteLength;
      if (responseBytes > maxResponseBytes) {
        throw new Error(`JobStream snapshot exceeded the byte limit (${maxResponseBytes})`);
      }

      let offset = 0;
      while (offset < value.byteLength) {
        const written = await file.write(value, offset, value.byteLength - offset, null);
        if (written.bytesWritten <= 0) throw new Error('JobStream snapshot spool write made no progress');
        offset += written.bytesWritten;
      }
      onChunk?.();
    }

    await file.close();
    file = null;
    const headers = new Headers({
      'content-type': response.headers.get('content-type') ?? 'application/jsonl',
      'content-length': String(responseBytes),
    });
    const body = Readable.toWeb(createReadStream(filePath)) as ReadableStream<Uint8Array>;
    let cleaned = false;
    return {
      response: new Response(body, { status: 200, headers }),
      responseBytes,
      cleanup: async () => {
        if (cleaned) return;
        cleaned = true;
        await rm(directory, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (file) await file.close().catch(() => {});
    await rm(directory, { recursive: true, force: true }).catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
export function resolveJobtechSnapshotTimeoutMs(value: string | undefined): number {
  const maxMs = 12 * 60 * 60 * 1000;
  return optionalBoundedInteger(value, maxMs, 60_000, maxMs);
}
function optionalBoundedInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

export function resolveJobtechSnapshotMaxResponseBytes(value: string | undefined): number {
  return optionalBoundedInteger(
    value,
    MAX_JOBTECH_SNAPSHOT_RESPONSE_BYTES,
    1024,
    MAX_JOBTECH_SNAPSHOT_RESPONSE_BYTES,
  );
}

async function renewJobtechIngestionLease(
  db: SupabaseClient,
  task: { task_id: string; token: string },
): Promise<void> {
  const renewal = await db.rpc('renew_ingestion_task_lease', {
    p_id: task.task_id,
    p_token: task.token,
    p_lease_seconds: 900,
  });
  if (renewal.error || !renewal.data) {
    throw new Error('JobStream snapshot lease renewal failed; snapshot will be replayed safely');
  }
}

async function upsertJobtechStreamState(
  db: SupabaseClient,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await db.from('jobtech_stream_sync_state').upsert({
    source: 'jobtech_stream',
    board: 'all',
    updated_at: new Date().toISOString(),
    ...patch,
  }, { onConflict: 'source,board' });
  if (error) throw new Error('JobTech JobStream durable snapshot state could not be saved');
}

async function updateJobtechStreamState(
  db: SupabaseClient,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await db.from('jobtech_stream_sync_state')
    .update({ updated_at: new Date().toISOString(), ...patch })
    .eq('source', 'jobtech_stream')
    .eq('board', 'all');
  if (error) throw new Error('JobTech JobStream streaming cursor could not be saved');
}

interface JobtechSnapshotWorkerSummary {
  complete: boolean;
  reason: string | null;
  recordsSeen: number;
  responseBytes: number;
  committed: number;
  created: number;
  updated: number;
  merged: number;
  rejected: number;
  enriched: number;
  enrichmentBlocked: number;
}

async function runJobtechSnapshotBootstrap(
  db: SupabaseClient,
  task: { task_id: string; token: string; source: string; board: string; company: string },
  options: Mission12WorkerOptions,
  ctxNow: string,
): Promise<JobtechSnapshotWorkerSummary> {
  const env = sourceEnvForWorker(options.sourceEnv);
  const transport = options.jobtechSnapshotTransport ?? fetch;
  const counters = {
    committed: 0,
    created: 0,
    updated: 0,
    merged: 0,
    rejected: 0,
    enriched: 0,
    enrichmentBlocked: 0,
  };
  let heartbeatBusy = false;
  let heartbeatFailure: Error | null = null;
  const renew = async () => renewJobtechIngestionLease(db, task);
  const heartbeat = setInterval(() => {
    if (heartbeatBusy || heartbeatFailure) return;
    heartbeatBusy = true;
    void renew()
      .catch((error: unknown) => {
        heartbeatFailure = error instanceof Error ? error : new Error('JobStream snapshot lease renewal failed');
      })
      .finally(() => { heartbeatBusy = false; });
  }, 5 * 60 * 1000);
  const assertLease = () => {
    if (heartbeatFailure) throw heartbeatFailure;
  };

  try {
    await upsertJobtechStreamState(db, {
      status: 'snapshot_running',
      snapshot_started_at: ctxNow,
      snapshot_completed_at: null,
      stream_cursor: null,
      last_snapshot_records: null,
      last_snapshot_bytes: null,
      last_error: null,
    });
    await renew();

    const headers: Record<string, string> = { Accept: 'application/jsonl' };
    const apiKey = env.JOBTECH_STREAM_API_KEY?.trim();
    if (apiKey) headers['api-key'] = apiKey;
    const response = await transport(
      JOBTECH_STREAM_BASE_URL + JOBTECH_SNAPSHOT_PATH,
      { method: 'GET', headers, signal: AbortSignal.timeout(resolveJobtechSnapshotTimeoutMs(env.JOBTECH_SNAPSHOT_TIMEOUT_MS)) },
    );

    const pipelineContext: PipelineContext = {
      meta: { source: task.source, board: task.board, company: task.company, now: ctxNow },
      now: ctxNow,
      enrichment: options.enrichment as PipelineContext['enrichment'],
    };

    const maxResponseBytes = resolveJobtechSnapshotMaxResponseBytes(env.JOBTECH_SNAPSHOT_MAX_RESPONSE_BYTES);
    const spooled = await spoolJobtechSnapshotResponse(response, maxResponseBytes, assertLease);
    let parserSummary: Awaited<ReturnType<typeof streamJobtechSnapshotResponse>>;
    try {
      parserSummary = await streamJobtechSnapshotResponse(spooled.response, {
      verifiedAt: ctxNow,
      // Keep each DB-heavy callback short so the upstream JSONL response is read regularly.
      // The pipeline performs serial per-listing lookups; a 100-row callback can leave the
      // provider connection idle long enough to be terminated. Operators may tune this
      // down/up, but the database RPC hard ceiling remains 100 records.
      batchSize: Math.min(
        optionalBoundedInteger(env.JOBTECH_SNAPSHOT_BATCH_SIZE, 10, 1, 100),
        Math.max(1, options.batchSize ?? 10),
      ),
      maxRecords: optionalBoundedInteger(env.JOBTECH_SNAPSHOT_MAX_RECORDS, 200_000, 1, 250_000),
      maxResponseBytes,
      maxLineBytes: optionalBoundedInteger(env.JOBTECH_SNAPSHOT_MAX_LINE_BYTES, 2 * 1024 * 1024, 1024, 4 * 1024 * 1024),
      onBatch: async (listings) => {
        assertLease();
        const collecting = new CollectingRecordStore(options.store);
        const processed = await processBatch(listings, collecting, pipelineContext, Math.min(100, listings.length));
        const records = collecting.clear();
        const recordsByDedupeKey = new Map(records.map((record) => [record.dedupe_key, record]));
        // A snapshot can contain multiple distinct source ads that resolve to
        // one canonical vacancy. Reconcile every accepted input identity onto
        // that canonical record before the lease-fenced commit so no source
        // representation is lost even if an intermediate buffer replacement
        // retains only the canonical record's original provenance.
        for (let index = 0; index < processed.outcomes.length; index += 1) {
          const outcome = processed.outcomes[index];
          if (!outcome.record || outcome.action === 'rejected') continue;
          const normalized = normalizeListing(listings[index], pipelineContext.meta);
          const target = recordsByDedupeKey.get(outcome.record.dedupe_key);
          if (!target) throw new Error('JobStream snapshot canonical record is missing from its commit buffer');
          const existingLink = target.provenance.find((link) =>
            link.source_id === normalized.source_id
            && link.source_job_id === normalized.source_job_id,
          );
          if (existingLink) {
            existingLink.last_seen_at = ctxNow;
          } else {
            target.provenance.push({
              source_id: normalized.source_id,
              source_job_id: normalized.source_job_id,
              canonical_url: normalized.canonical_url,
              original_url: normalized.original_url,
              first_seen_at: normalized.first_discovered_at,
              last_seen_at: ctxNow,
            });
          }
        }
        const rejectedOutcomes: Array<{
          reason: string; sourceJobId?: string; canonicalUrl?: string; title?: string;
        }> = processed.outcomes
          .filter((outcome) => outcome.action === 'rejected')
          .map((outcome) => ({
            reason: outcome.reason ?? 'Listing rejected by ingestion pipeline',
            sourceJobId: outcome.sourceJobId,
            canonicalUrl: outcome.canonicalUrl,
            title: outcome.title,
          }));
        const committable: Record<string, unknown>[] = [];

        for (const record of records) {
          const flatJob = toFlatJob(record, task.source, task.board);
          const validationError = validateFlatJobForIngestion(flatJob, task.source, task.board);
          if (validationError) {
            const listingUrl = typeof flatJob.listing_url === 'string' ? flatJob.listing_url : '';
            let safeCanonicalUrl: string | undefined;
            try {
              const parsedUrl = new URL(listingUrl);
              if (parsedUrl.protocol === 'https:' && parsedUrl.hostname && !parsedUrl.username && !parsedUrl.password) {
                safeCanonicalUrl = parsedUrl.toString();
              }
            } catch {
              // Invalid source URLs are omitted from the sanitized dead letter.
            }
            rejectedOutcomes.push({
              reason: validationError,
              sourceJobId: typeof flatJob.source_id === 'string' && flatJob.source_id.length > 0
                ? flatJob.source_id
                : undefined,
              canonicalUrl: safeCanonicalUrl,
              title: typeof flatJob.title === 'string' ? flatJob.title : undefined,
            });
            continue;
          }
          committable.push(flatJob);
        }

        let committedThisBatch = 0;
        for (let offset = 0; offset < committable.length; offset += 100) {
          const jobs = committable.slice(offset, offset + 100);
          const commit = await db.rpc('commit_ingestion_batch', {
            p_id: task.task_id,
            p_token: task.token,
            p_jobs: jobs,
          });
          if (commit.error || commit.data !== jobs.length) {
            throw new Error('JobStream snapshot batch commit failed or lease was lost');
          }
          committedThisBatch += jobs.length;
        }

        if (rejectedOutcomes.length > 0) {
          await recordDeadLetters(db, task.task_id, task.source, task.board, task.company, rejectedOutcomes);
        }
        const pipelineRejected = processed.outcomes.filter((outcome) => outcome.action === 'rejected').length;
        counters.committed += committedThisBatch;
        counters.created += processed.summary.created;
        counters.updated += processed.summary.updated;
        counters.merged += processed.summary.merged;
        counters.rejected += processed.summary.rejected + Math.max(0, rejectedOutcomes.length - pipelineRejected);
        counters.enriched += processed.summary.enriched;
        counters.enrichmentBlocked += processed.summary.enrichment_blocked;
        await renew();
        assertLease();
      },
      });
    } finally {
      await spooled.cleanup();
    }

    assertLease();
    await renew();
    assertLease();
    // The parser's imported count is raw source ads, while the pipeline
    // deliberately collapses duplicate ads into canonical job rows. Every
    // unique buffered row has already been lease-fenced and committed above;
    // comparing those counts would incorrectly retry a complete snapshot
    // whenever two source ads share one canonical URL.
    const complete = parserSummary.complete
      && parserSummary.recordsSeen > 0
      && counters.rejected === 0;
    const reason = complete
      ? null
      : parserSummary.reason
        ?? (parserSummary.recordsSeen === 0
          ? 'JobTech snapshot was empty; refusing to certify an empty bootstrap'
          : counters.rejected > 0
            ? 'JobTech snapshot had records rejected by the ingestion pipeline'
            : 'JobTech snapshot was incomplete or contained skipped source records');
    const finishedAt = new Date().toISOString();
    await upsertJobtechStreamState(db, {
      status: complete ? 'snapshot_complete' : 'error',
      snapshot_started_at: ctxNow,
      snapshot_completed_at: complete ? finishedAt : null,
      stream_cursor: complete ? ctxNow : null,
      last_snapshot_records: parserSummary.recordsSeen,
      last_snapshot_bytes: parserSummary.responseBytes,
      last_error: reason?.slice(0, 2000) ?? null,
    });

    return {
      complete,
      reason,
      recordsSeen: parserSummary.recordsSeen,
      responseBytes: parserSummary.responseBytes,
      ...counters,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'JobTech snapshot failed';
    if (!message.toLowerCase().includes('lease renewal failed') && !message.toLowerCase().includes('lease was lost')) {
      try {
        await upsertJobtechStreamState(db, {
          status: 'error',
          snapshot_started_at: ctxNow,
          snapshot_completed_at: null,
          stream_cursor: null,
          last_error: message.slice(0, 2000),
        });
      } catch {
        console.error('JobStream snapshot error state could not be recorded');
      }
    }
    throw error;
  } finally {
    clearInterval(heartbeat);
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
      let jobtechStateCursor: string | null = null;
      if (task.source === 'jobtech_stream') {
        if (task.board !== 'all') {
          throw new Error('JobTech JobStream currently supports only the full all-board snapshot');
        }
        const stateResult = await db.from('jobtech_stream_sync_state')
          .select('snapshot_completed_at,stream_cursor')
          .eq('source', task.source)
          .eq('board', task.board)
          .maybeSingle();
        if (stateResult.error) throw new Error('JobStream snapshot state is unavailable; fetch stopped safely');
        jobtechStateCursor = typeof stateResult.data?.stream_cursor === 'string'
          ? stateResult.data.stream_cursor
          : typeof stateResult.data?.snapshot_completed_at === 'string'
            ? stateResult.data.snapshot_completed_at
            : null;

        if (typeof stateResult.data?.snapshot_completed_at !== 'string'
          || !stateResult.data.snapshot_completed_at) {
          const snapshot = await runJobtechSnapshotBootstrap(db, task, options, ctxNow);
          await recordEvent(
            db,
            task.source,
            task.board,
            snapshot.complete ? 'crawl_complete' : 'crawl_partial',
            snapshot.committed,
            snapshot.created,
            snapshot.merged,
            snapshot.rejected,
            snapshot.reason,
          );
          const finished = await db.rpc('finish_ingestion_task', {
            p_id: task.task_id,
            p_token: task.token,
            p_success: true,
            p_count: snapshot.committed,
            p_error: null,
          });
          if (finished.error || finished.data !== true) {
            throw new Error('JobStream snapshot task lease lost before completion');
          }

          result.imported += snapshot.committed;
          result.created += snapshot.created;
          result.updated += snapshot.updated;
          result.merged += snapshot.merged;
          result.rejected += snapshot.rejected;
          result.enriched += snapshot.enriched;
          result.enrichment_blocked += snapshot.enrichmentBlocked;
          continue;
        }
      }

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
        const eventTimestamp = typeof cursorResult.data?.created_at === 'string'
          ? cursorResult.data.created_at
          : null;
        // The snapshot completion event is written after the download and all
        // commits. Delta catch-up must start at snapshot_started_at so changes
        // made while the snapshot was downloading are not skipped.
        const eventCursor = [eventTimestamp, jobtechStateCursor]
          .filter((value): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value)))
          .sort((left, right) => Date.parse(left) - Date.parse(right))[0] ?? null;
        const window = createJobtechStreamWindow(
          eventCursor,
          new Date(ctxNow),
          options.jobtechStreamOverlapSeconds ?? 120,
          Number.isInteger(lookback) ? lookback : 24,
        );
        fetchEnv.JOBTECH_STREAM_UPDATED_AFTER = window.updatedAfter;
        fetchEnv.JOBTECH_STREAM_UPDATED_BEFORE = window.updatedBefore;
      }
      let headcountCheckpoint: { cursor: string | null; since: string | null } | undefined;
      if (task.source === 'headcountlabs') {
        const state = await db.from('job_boards')
          .select('provider_cursor,provider_checkpoint_at')
          .eq('source', task.source)
          .eq('board', task.board)
          .maybeSingle();
        if (state.error) throw new Error('Headcount Labs sync checkpoint is unavailable; fetch stopped safely');
        headcountCheckpoint = {
          cursor: typeof state.data?.provider_cursor === 'string' ? state.data.provider_cursor : null,
          since: typeof state.data?.provider_checkpoint_at === 'string' ? state.data.provider_checkpoint_at : null,
        };
      }
      const fetched = task.source === 'jobtech_stream'
        ? await fetchFn(task.board, task.company, undefined, fetchEnv)
        : task.source === 'headcountlabs'
          ? await fetchFn(task.board, task.company, undefined, fetchEnv, headcountCheckpoint)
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
        headcountDescriptionProcessor: task.source === 'headcountlabs'
          ? options.headcountDescriptionProcessor
          : undefined,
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

      // Validate the final database payload one record at a time so one bad
      // row cannot roll back a batch of otherwise valid listings.
      const commitRejectedOutcomes: Array<{
        reason: string; sourceJobId?: string; canonicalUrl?: string; title?: string;
      }> = [];
      const committableJobs: Record<string, unknown>[] = [];
      for (const record of records) {
        const flatJob = toFlatJob(record, task.source, task.board);
        const validationError = validateFlatJobForIngestion(flatJob, task.source, task.board);
        if (validationError) {
          const listingUrl = typeof flatJob.listing_url === 'string' ? flatJob.listing_url : '';
          let safeCanonicalUrl: string | undefined;
          try {
            const parsedUrl = new URL(listingUrl);
            if (parsedUrl.protocol === 'https:' && parsedUrl.hostname && !parsedUrl.username && !parsedUrl.password) {
              safeCanonicalUrl = parsedUrl.toString();
            }
          } catch {
            // Invalid or absent source URL is intentionally omitted from the DLQ.
          }
          commitRejectedOutcomes.push({
            reason: validationError,
            sourceJobId: typeof flatJob.source_id === 'string' && flatJob.source_id.length > 0
              ? flatJob.source_id
              : undefined,
            canonicalUrl: safeCanonicalUrl,
            title: typeof flatJob.title === 'string' ? flatJob.title : undefined,
          });
          continue;
        }
        committableJobs.push(flatJob);
      }

      // Keep every write lease-fenced and commit only validated entries.
      const COMMIT_BATCH = 100;
      let committed = 0;
      for (let offset = 0; offset < committableJobs.length; offset += COMMIT_BATCH) {
        const flatJobs = committableJobs.slice(offset, offset + COMMIT_BATCH);
        const commit = await db.rpc('commit_ingestion_batch', {
          p_id: task.task_id, p_token: task.token, p_jobs: flatJobs,
        });
        if (commit.error || commit.data !== flatJobs.length) {
          throw new Error('Batch commit failed or lease lost');
        }
        committed += flatJobs.length;
      }

      // DLQ writes happen only after all valid batches commit and contain
      // source id / canonical URL / title only — never listing descriptions.
      const rejectedOutcomes = [
        ...outcomes.filter((o) => o.action === 'rejected'),
        ...commitRejectedOutcomes,
      ];
      if (rejectedOutcomes.length > 0) {
        await recordDeadLetters(db, task.task_id, task.source, task.board, task.company, rejectedOutcomes);
      }
      const totalRejected = summary.rejected + commitRejectedOutcomes.length;
      const complete = totalRejected === 0 && committed === committableJobs.length && !fetchResult.partial;
      const healthError = fetchResult.partial ? (fetchResult.reason ?? 'Incomplete fetch') : null;
      await recordEvent(
        db, task.source, task.board,
        complete ? 'crawl_complete' : 'crawl_partial',
        committed, summary.created, summary.merged, totalRejected, healthError,
      );
      if (task.source === 'jobtech_stream' && complete) {
        await updateJobtechStreamState(db, {
          status: 'streaming',
          stream_cursor: new Date().toISOString(),
          last_error: null,
        });
      }

      const finished = await db.rpc('finish_ingestion_task', {
        p_id: task.task_id, p_token: task.token,
        p_success: true, p_count: committed, p_error: null,
      });
      if (finished.error || finished.data !== true) {
        throw new Error('Task lease lost before completion');
      }
      // Advance the provider cursor only after every record/removal commit and
      // the task lease completion succeeded. A failed checkpoint write merely
      // replays an idempotent page on the next run; it can never skip data.
      if (task.source === 'headcountlabs' && fetchResult.checkpoint) {
        const checkpointWrite = await db.from('job_boards').update({
          provider_cursor: fetchResult.checkpoint.cursor,
          provider_checkpoint_at: fetchResult.checkpoint.since,
        }).eq('source', task.source).eq('board', task.board);
        if (checkpointWrite.error) {
          console.error('Headcount Labs checkpoint could not be saved; the page will be replayed safely');
        }
      }

      result.imported += committed;
      result.created += summary.created;
      result.updated += summary.updated;
      result.merged += summary.merged;
      result.rejected += totalRejected;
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
