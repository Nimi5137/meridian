/**
 * Mission012 — the ingestion pipeline that ties the stages together:
 * normalize → deduplicate → lifecycle → record.
 *
 * The pipeline is storage-agnostic: it operates through a `RecordStore`
 * interface, so it is fully testable with an in-memory store and can be wired
 * to Supabase through the proposed-migration storage layer without changing
 * this logic. Ingestion is idempotent (upsert keyed on source_job_id) and
 * recoverable: a batch may be re-run safely.
 */

import type { NormalizedListing } from './normalize';
import { normalizeListing, type RawListing, type NormalizeMeta } from './normalize';
import {
  findDuplicate,
  mergeProvenance,
  canonicalKey,
  type SourceLink,
} from './dedupe';
import {
  evaluateLifecycle,
  initialState,
  type JobState,
  type LifecycleEvent,
} from './lifecycle';
import type { EnrichmentState } from './enrichment';

export interface JobRecord extends NormalizedListing {
  status: JobState['status'];
  miss_count: number;
  outage_count: number;
  closure_evidence: string | null;
  source_confidence: number;
  change_count: number;
  /** All known source representations traced to this canonical listing. */
  provenance: SourceLink[];
  /** Dedupe canonical key. */
  dedupe_key: string;
  enrichment: EnrichmentState | null;
}

export interface RecordStore {
  /** Fetch a record by its ingestion identity key (source + source job id). */
  getBySourceJobId(sourceJobId: string): Promise<JobRecord | null>;
  /** Fetch a canonical record by its canonical URL, when present. */
  getByCanonicalUrl(url: string): Promise<JobRecord | null>;
  /** Persist a record (upsert). Returns the stored record. */
  upsert(record: JobRecord): Promise<JobRecord>;
}

/**
 * The ingestion identity key. Composite on (source, source_job_id): the same
 * board id can legitimately exist under two different sources, so a bare
 * source_job_id is not unique.
 */
export function recordKey(record: { source_id: string; source_job_id: string }): string {
  return `${record.source_id}::${record.source_job_id}`;
}

export interface PipelineContext {
  meta: NormalizeMeta;
  now: string;
  /** Max consecutive misses before closure. */
  closeAfterMisses?: number;
}

export type PipelineAction = 'created' | 'updated' | 'merged' | 'rejected';

export interface PipelineOutcome {
  action: PipelineAction;
  record: JobRecord | null;
  reason: string;
}

export interface BatchSummary {
  processed: number;
  created: number;
  updated: number;
  merged: number;
  rejected: number;
}

function toRecord(listing: NormalizedListing, state: JobState, provenance: SourceLink[]): JobRecord {
  return {
    ...listing,
    status: state.status,
    miss_count: state.miss_count,
    outage_count: state.outage_count,
    closure_evidence: state.closure_evidence,
    source_confidence: state.source_confidence,
    change_count: state.change_count,
    provenance,
    dedupe_key: canonicalKey(listing),
    enrichment: null,
  };
}

function baseProvenance(listing: NormalizedListing, now: string): SourceLink[] {
  return [
    {
      source_id: listing.source_id,
      source_job_id: listing.source_job_id,
      canonical_url: listing.canonical_url,
      original_url: listing.original_url,
      first_seen_at: now,
      last_seen_at: now,
    },
  ];
}

/**
 * Process one normalized listing against the store.
 *
 * Flow: dedupe against the canonical record (by canonical URL, then by the
 * strongest available identity), apply lifecycle, persist. A listing that
 * duplicates an existing canonical is merged (provenance appended, canonical
 * kept) rather than inserted as a new row.
 */
export async function processListing(
  listing: NormalizedListing,
  store: RecordStore,
  ctx: PipelineContext,
): Promise<PipelineOutcome> {
  const now = ctx.now;

  // Resolve a candidate canonical to dedupe against.
  let canonical: JobRecord | null = null;
  if (listing.canonical_url) {
    canonical = await store.getByCanonicalUrl(listing.canonical_url);
  }
  if (!canonical) {
    const existing = await store.getBySourceJobId(recordKey(listing));
    if (existing) canonical = existing;
  }

  if (canonical && recordKey(canonical) !== recordKey(listing)) {
    const decision = findDuplicate(canonical as NormalizedListing, listing);
    if (decision.isDuplicate) {
      const mergedProv = mergeProvenance(canonical as NormalizedListing, listing, now, canonical.provenance);
      // Refresh the canonical's last-seen without changing its identity.
      const refreshed: JobRecord = {
        ...canonical,
        last_fetched_at: now,
        last_changed_at: now,
        provenance: mergedProv.sources,
        source_confidence: Math.max(canonical.source_confidence, decision.confidence),
      };
      const stored = await store.upsert(refreshed);
      return { action: 'merged', record: stored, reason: decision.reason };
    }
  }

  // No canonical: apply lifecycle for the incoming event.
  const event: LifecycleEvent = listing.last_verified_at ? 'VERIFIED_ACTIVE' : 'DISCOVERED';
  const prior =
    canonical && recordKey(canonical) === recordKey(listing) ? canonical : null;
  const baseState: JobState = prior
    ? { ...prior, last_fetched_at: now, change_count: prior.change_count }
    : initialState(listing.posted_at, listing.discovered_at);

  const result = evaluateLifecycle({
    current: baseState,
    event,
    now,
    closeAfterMisses: ctx.closeAfterMisses,
  });

  const provenance = prior ? prior.provenance : baseProvenance(listing, now);
  const record = toRecord({ ...listing, last_verified_at: result.state.last_verified_at }, result.state, provenance);
  record.internal_id = prior?.internal_id ?? null;
  const stored = await store.upsert(record);

  return {
    action: prior ? 'updated' : 'created',
    record: stored,
    reason: result.reason,
  };
}

/**
 * Process a batch of raw listings: normalize each, then run the pipeline.
 * Per-listing failures are captured as 'rejected' and never abort the batch.
 * Idempotent: re-running the same batch yields the same store state.
 */
export async function processBatch(
  rawListings: RawListing[],
  store: RecordStore,
  ctx: PipelineContext,
): Promise<{ outcomes: PipelineOutcome[]; summary: BatchSummary }> {
  const outcomes: PipelineOutcome[] = [];
  let created = 0;
  let updated = 0;
  let merged = 0;
  let rejected = 0;

  for (const raw of rawListings) {
    try {
      const listing = normalizeListing(raw, ctx.meta);
      const outcome = await processListing(listing, store, ctx);
      outcomes.push(outcome);
      if (outcome.action === 'created') created += 1;
      else if (outcome.action === 'updated') updated += 1;
      else if (outcome.action === 'merged') merged += 1;
    } catch (error) {
      rejected += 1;
      outcomes.push({
        action: 'rejected',
        record: null,
        reason: error instanceof Error ? error.message : 'Invalid listing',
      });
    }
  }

  return {
    outcomes,
    summary: { processed: rawListings.length, created, updated, merged, rejected },
  };
}

/**
 * In-memory `RecordStore` for tests and benchmarks. Deterministic and
 * bounded; not a production store.
 */
export class InMemoryRecordStore implements RecordStore {
  private bySourceJobId = new Map<string, JobRecord>();
  private byCanonicalUrl = new Map<string, JobRecord>();
  private byKey = new Map<string, JobRecord>();

  async getBySourceJobId(sourceJobId: string): Promise<JobRecord | null> {
    return this.bySourceJobId.get(sourceJobId) ?? null;
  }

  async getByCanonicalUrl(url: string): Promise<JobRecord | null> {
    return this.byCanonicalUrl.get(url) ?? null;
  }

  async upsert(record: JobRecord): Promise<JobRecord> {
    const key = recordKey(record);
    const existing = this.bySourceJobId.get(key);
    if (existing) {
      this.byCanonicalUrl.delete(existing.canonical_url);
      this.byKey.delete(existing.dedupe_key);
    }
    this.bySourceJobId.set(key, record);
    if (record.canonical_url) this.byCanonicalUrl.set(record.canonical_url, record);
    this.byKey.set(record.dedupe_key, record);
    return record;
  }

  size(): number {
    return this.bySourceJobId.size;
  }

  /** All stored records (for observability, benchmarks and tests). */
  all(): JobRecord[] {
    return [...this.bySourceJobId.values()];
  }
}
