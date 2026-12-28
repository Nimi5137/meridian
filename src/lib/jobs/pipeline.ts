/**
 * Mission012 — the ingestion pipeline that ties the stages together:
 * normalize → deduplicate → lifecycle → enrichment → record.
 *
 * The pipeline is storage-agnostic: it operates through a `RecordStore`
 * interface, so it is testable with an in-memory store and production-ready
 * with the Supabase-backed store. Ingestion is idempotent (upsert keyed on
 * the composite source+job identity) and recoverable: a batch may be re-run
 * safely, and lease-fenced commits prevent double-commit after a lease loss.
 *
 * Enrichment is part of the real pipeline: new listings are enriched after
 * normalization/validation, re-enrichment happens only when the relevant
 * source content changes, and unchanged or already-successful enrichments are
 * preserved (never reset, never re-paid for).
 */

import type { NormalizedListing } from './normalize';
import { normalizeListing, validateNormalizedListingForIngestion, type RawListing, type NormalizeMeta } from './normalize';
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
import {
  enrichBatch,
  contentHash,
  type EnrichmentState,
  type EnrichmentOutcome,
} from './enrichment';
import { partitionForAiEnrichment } from './ai-policy';
import type { Adapter } from '@/lib/ai/service';
import type { HeadcountDescriptionProcessor } from './headcount-job-description-intelligence-schema';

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

/** Query for indexed multi-signal candidate lookup during deduplication. */
export interface CandidateQuery {
  source_id: string;
  board?: string;
  employerName?: string | null;
  title?: string | null;
  country?: string | null;
  /** Optional description fingerprint to narrow the candidate set. */
  fingerprint?: string | null;
  /** Hard cap on returned candidates to avoid unbounded scans. */
  limit?: number;
}

export interface RecordStore {
  /** Fetch a record by its ingestion identity key (source + source job id). */
  getBySourceJobId(sourceJobId: string): Promise<JobRecord | null>;
  /** Fetch a canonical record by its canonical URL, when present. */
  getByCanonicalUrl(url: string): Promise<JobRecord | null>;
  /** Indexed multi-signal candidate lookup for deduplication. */
  findCandidates(query: CandidateQuery): Promise<JobRecord[]>;
  /**
   * All stored records for a source+board, for complete-crawl reconciliation.
   * Returns an async iterable so the consumer can process a large board
   * incrementally with a bounded working set (no full-board accumulation).
   */
  findBySourceBoard(sourceId: string, board: string): AsyncIterable<JobRecord>;
  /** Persist a record (upsert). Returns the stored record. */
  upsert(record: JobRecord): Promise<JobRecord>;
  /** Persist provenance links for a canonical record (upsert per link). */
  upsertProvenance(record: JobRecord): Promise<void>;
}

/**
 * The ingestion identity key. Composite on (source, source_job_id): the same
 * board id can legitimately exist under two different sources, so a bare
 * source_job_id is not unique.
 */
export function recordKey(record: { source_id: string; source_job_id: string }): string {
  return `${record.source_id}::${record.source_job_id}`;
}

const REMOVED_SOURCE_LINKS_META_KEY = 'meridian_removed_source_links';
const CLOSED_JOB_STATUSES = new Set<JobState['status']>(['CLOSED', 'EXPIRED', 'REJECTED']);

function sourceLinkKey(link: Pick<SourceLink, 'source_id' | 'source_job_id'>): string {
  return recordKey(link);
}

/** Read the bounded tombstone set stored in the existing source_meta JSON. */
function removedSourceLinkKeys(sourceMeta: unknown): Set<string> {
  if (!sourceMeta || typeof sourceMeta !== 'object' || Array.isArray(sourceMeta)) return new Set();
  const values = (sourceMeta as Record<string, unknown>)[REMOVED_SOURCE_LINKS_META_KEY];
  if (!Array.isArray(values)) return new Set();
  return new Set(values.filter((value): value is string =>
    typeof value === 'string' && value.length > 0 && value.length <= 4200,
  ));
}

/** Preserve provider metadata while recording/removing one source-link tombstone. */
function sourceLinkIsActive(link: SourceLink, removed: ReadonlySet<string>): boolean {
  return !removed.has(sourceLinkKey(link));
}

function mergeSourceMetadata(existing: unknown, incoming: unknown, removedLinks: Set<string>): Record<string, unknown> {
  const left = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? existing as Record<string, unknown>
    : {};
  const right = incoming && typeof incoming === 'object' && !Array.isArray(incoming)
    ? incoming as Record<string, unknown>
    : {};
  const merged: Record<string, unknown> = { ...left, ...right };
  if (removedLinks.size > 0) merged[REMOVED_SOURCE_LINKS_META_KEY] = [...removedLinks].sort();
  else delete merged[REMOVED_SOURCE_LINKS_META_KEY];
  return merged;
}

export interface SourceRemovalSummary {
  processed: number;
  closed: number;
  missing: number;
  duplicate: number;
}

/**
 * Apply explicit source-native removal events to existing canonical jobs.
 * Provenance rows are retained for audit/history; an internal marker in the
 * existing source_meta JSON identifies withdrawn representations. A canonical
 * job is closed only when every known source representation is withdrawn.
 */
export async function processSourceRemovals(
  sourceId: string,
  board: string,
  sourceJobIds: string[],
  store: RecordStore,
  ctx: PipelineContext,
): Promise<SourceRemovalSummary> {
  const summary: SourceRemovalSummary = { processed: 0, closed: 0, missing: 0, duplicate: 0 };
  const uniqueIds = [...new Set(sourceJobIds.map((id) => id.trim()).filter(Boolean))];

  for (const id of uniqueIds) {
    if (id.length > 4096) {
      summary.missing += 1;
      continue;
    }
    const sourceJobId = `${board}:${id}`;
    const key = recordKey({ source_id: sourceId, source_job_id: sourceJobId });
    const record = await store.getBySourceJobId(key);
    if (!record) {
      summary.missing += 1;
      continue;
    }
    const hasLink = record.provenance.some((link) =>
      link.source_id === sourceId && link.source_job_id === sourceJobId,
    );
    if (!hasLink) {
      summary.missing += 1;
      continue;
    }

    const removed = removedSourceLinkKeys(record.source_meta);
    if (removed.has(key)) {
      summary.duplicate += 1;
      continue;
    }
    removed.add(key);
    const remainingActiveLinks = record.provenance.filter((link) => sourceLinkIsActive(link, removed));
    const updatedSourceMeta = mergeSourceMetadata(record.source_meta, null, removed);
    let updated: JobRecord = {
      ...record,
      source_meta: updatedSourceMeta,
    };

    if (remainingActiveLinks.length === 0) {
      const result = evaluateLifecycle({
        current: {
          ...record,
          status: record.status,
          miss_count: record.miss_count,
          outage_count: record.outage_count,
          closure_evidence: record.closure_evidence,
          source_confidence: record.source_confidence,
          change_count: record.change_count,
          last_fetched_at: record.last_fetched_at,
          last_verified_at: record.last_verified_at,
          discovered_at: record.discovered_at,
          posted_at: record.posted_at,
          last_changed_at: record.last_changed_at,
          next_verification_at: record.next_verification_at,
        },
        event: 'CLOSURE_CONFIRMED',
        now: ctx.now,
        evidence: `JobTech JobStream explicitly removed ad ${id}`,
      });
      updated = { ...updated, ...result.state, source_meta: updatedSourceMeta };
      summary.closed += 1;
    } else {
      // Another active source representation still confirms this canonical
      // vacancy. Keep the job's current lifecycle state; only retire this link.
      updated = { ...updated, last_fetched_at: ctx.now };
    }

    const stored = await store.upsert(updated);
    await store.upsertProvenance(stored);
    summary.processed += 1;
  }

  return summary;
}

export interface PipelineContext {
  meta: NormalizeMeta;
  now: string;
  /** Max consecutive misses before closure. */
  closeAfterMisses?: number;
  /** Days without verification before a listing becomes STALE. */
  staleAfterDays?: number;
  /** Optional AI adapter for enrichment (injected; never a mock in production). */
  enrichment?: {
    adapter: Adapter;
    concurrency?: number;
    attempts?: number;
  };
  /** Separate employer-description workflow; never feeds text into legacy enrichment. */
  headcountDescriptionProcessor?: HeadcountDescriptionProcessor;
}

export type PipelineAction = 'created' | 'updated' | 'merged' | 'rejected';

export interface PipelineOutcome {
  action: PipelineAction;
  record: JobRecord | null;
  reason: string;
  /** Identifying fields of the raw listing, captured even on rejection so the
   *  dead-letter queue can record what was rejected without the full record. */
  sourceJobId?: string;
  canonicalUrl?: string;
  title?: string;
}

export interface BatchSummary {
  processed: number;
  created: number;
  updated: number;
  merged: number;
  rejected: number;
  enriched: number;
  enrichment_reused: number;
  enrichment_failed: number;
  /** Records blocked from AI enrichment by the source-level policy (e.g. NAV). */
  enrichment_blocked: number;
}

export function toRecord(
  listing: NormalizedListing,
  state: JobState,
  provenance: SourceLink[],
  priorEnrichment: EnrichmentState | null,
): JobRecord {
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
    // Preserve existing enrichment on update; do not reset to null. Re-enrich
    // only when the content actually changed (or a prior enrichment failed).
    enrichment: priorEnrichment,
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
 * Resolve candidate canonicals for a listing using multi-signal, indexed
 * lookups — not just exact canonical URL or source identity. This lets the
 * pipeline find candidates with different URLs (same employer/title/location).
 */
async function resolveCandidates(
  listing: NormalizedListing,
  store: RecordStore,
): Promise<JobRecord[]> {
  const candidates: JobRecord[] = [];
  const seen = new Set<string>();
  const push = (c: JobRecord | null) => {
    if (c && !seen.has(recordKey(c))) {
      seen.add(recordKey(c));
      candidates.push(c);
    }
  };

  // 1. Exact canonical URL (strongest signal).
  if (listing.canonical_url) push(await store.getByCanonicalUrl(listing.canonical_url));
  // 2. Exact ingestion identity.
  push(await store.getBySourceJobId(recordKey(listing)));
  // 3. Indexed multi-signal candidate lookup by employer/title/location.
  const fp = contentHash(listing.description_clean);
  const found = await store.findCandidates({
    source_id: listing.source_id,
    employerName: listing.employer_name || null,
    title: listing.title_normalized || null,
    country: listing.location?.country || null,
    fingerprint: fp,
    limit: 50,
  });
  for (const c of found) push(c);
  return candidates;
}

/**
 * Process one normalized listing against the store.
 *
 * Flow: resolve candidate canonicals (canonical URL, identity, then indexed
 * multi-signal lookup), apply the deterministic `findDuplicate` decision,
 * apply lifecycle, persist. A listing that duplicates an existing canonical is
 * merged (provenance appended, canonical kept) rather than inserted as a new
 * row. A listing becomes ACTIVE_VERIFIED only when it carries verification
 * evidence (last_verified_at); otherwise it is discovered/unverified.
 */
export async function processListing(
  listing: NormalizedListing,
  store: RecordStore,
  ctx: PipelineContext,
): Promise<PipelineOutcome> {
  const now = ctx.now;

  const candidates = await resolveCandidates(listing, store);

  // Try to merge into an existing canonical that this listing duplicates.
  for (const canonical of candidates) {
    if (recordKey(canonical) === recordKey(listing)) continue;
    const decision = findDuplicate(canonical as NormalizedListing, listing);
    if (decision.isDuplicate) {
      const mergedProv = mergeProvenance(
        canonical as NormalizedListing,
        listing,
        now,
        canonical.provenance,
      );
      const incomingLinkKey = recordKey(listing);
      const removedLinks = removedSourceLinkKeys(canonical.source_meta);
      removedLinks.delete(incomingLinkKey);
      const refreshed: JobRecord = {
        ...canonical,
        last_fetched_at: now,
        last_changed_at: now,
        provenance: mergedProv.sources,
        source_confidence: Math.max(canonical.source_confidence, decision.confidence),
        source_meta: mergeSourceMetadata(canonical.source_meta, listing.source_meta, removedLinks),
      };
      if (CLOSED_JOB_STATUSES.has(canonical.status)) {
        const reopened = evaluateLifecycle({
          current: canonical,
          event: 'REOPENED',
          now,
          evidence: 'The source republished this job after a removal event',
        });
        const confirmed = evaluateLifecycle({
          current: reopened.state,
          event: listing.last_verified_at ? 'VERIFIED_ACTIVE' : 'DISCOVERED',
          now,
        });
        Object.assign(refreshed, confirmed.state);
      } else if (listing.last_verified_at) {
        const confirmed = evaluateLifecycle({
          current: canonical,
          event: 'VERIFIED_ACTIVE',
          now,
        });
        Object.assign(refreshed, confirmed.state);
      }
      const stored = await store.upsert(refreshed);
      await store.upsertProvenance(stored);
      return { action: 'merged', record: stored, reason: decision.reason };
    }
  }

  // No duplicate: apply lifecycle for the incoming event.
  const prior = candidates.find((c) => recordKey(c) === recordKey(listing)) ?? null;
  const linkKey = recordKey(listing);
  const removedLinks = removedSourceLinkKeys(prior?.source_meta);
  removedLinks.delete(linkKey);
  let baseState: JobState = prior
    ? { ...prior, last_fetched_at: now, change_count: prior.change_count }
    : initialState(listing.posted_at, listing.discovered_at);

  // A positive source update can reopen a listing that was previously closed
  // by a JobStream removal. Reopening remains explicit and evidence-backed.
  if (prior && CLOSED_JOB_STATUSES.has(prior.status)) {
    baseState = evaluateLifecycle({
      current: baseState,
      event: 'REOPENED',
      now,
      evidence: 'The source republished this job after a removal event',
    }).state;
  }
  const event: LifecycleEvent = listing.last_verified_at ? 'VERIFIED_ACTIVE' : 'DISCOVERED';
  const result = evaluateLifecycle({
    current: baseState,
    event,
    now,
    closeAfterMisses: ctx.closeAfterMisses,
    staleAfterDays: ctx.staleAfterDays,
  });

  const provenance = prior ? prior.provenance : baseProvenance(listing, now);
  const record = toRecord(
    {
      ...listing,
      source_meta: mergeSourceMetadata(prior?.source_meta, listing.source_meta, removedLinks),
      last_verified_at: result.state.last_verified_at,
    },
    result.state,
    provenance,
    prior?.enrichment ?? null,
  );
  record.internal_id = prior?.internal_id ?? null;
  const stored = await store.upsert(record);
  await store.upsertProvenance(stored);

  return {
    action: prior ? 'updated' : 'created',
    record: stored,
    reason: result.reason,
  };
}

/**
 * Enrich the records that need it, using the injected AI adapter. New listings
 * are enriched; unchanged descriptions are reused (no duplicate AI call);
 * failed enrichments are retried. Results are persisted back to the store.
 * Returns per-record outcomes and a summary.
 */
async function runEnrichment(
  records: JobRecord[],
  store: RecordStore,
  ctx: PipelineContext,
): Promise<{ outcomes: Map<string, EnrichmentOutcome>; enriched: number; reused: number; failed: number; blocked: number }> {
  const enrichCtx = ctx.enrichment;
  if (!enrichCtx) return { outcomes: new Map(), enriched: 0, reused: 0, failed: 0, blocked: 0 };

  // Headcount Labs has its own facts → summary workflow. The legacy enricher
  // retains verbatim evidence quotes and must never receive Headcount records.
  const legacyRecords = records.filter((record) => record.source_id !== 'headcountlabs');
  if (legacyRecords.length === 0) return { outcomes: new Map(), enriched: 0, reused: 0, failed: 0, blocked: 0 };

  // Source-level AI policy: blocked-source records never reach the AI adapter.
  const { allowed, blocked: blockedRecords } = partitionForAiEnrichment(legacyRecords);
  const blocked = blockedRecords.length;

  const states = new Map<string, EnrichmentState>();
  for (const r of allowed) {
    if (r.enrichment) states.set(r.source_job_id, r.enrichment);
  }
  const { results, summary } = await enrichBatch(
    enrichCtx.adapter,
    allowed,
    states,
    enrichCtx.concurrency ?? 4,
    { attempts: enrichCtx.attempts ?? 1 },
  );

  // Counts come from the authoritative enrichBatch summary, not recomputed
  // here: a reused listing returns ok:true and would otherwise be miscounted
  // as enriched (it was not, since no AI call was made).
  for (const r of records) {
    const outcome = results.get(r.source_job_id);
    if (!outcome) continue;
    const prior = states.get(r.source_job_id) ?? null;
    // Preserve an existing VALID enrichment when a retry fails: do not
    // overwrite it with a degraded result. The failure is still counted in
    // the summary (enrichment_failed) and remains observable; the prior
    // enrichment row (keyed on its own content_hash) is untouched.
    if (!outcome.ok && prior && !prior.degraded) continue;
    const state: EnrichmentState = {
      description_hash: contentHash(r.description_clean),
      enriched_at: ctx.now,
      provider: outcome.ok ? outcome.provider : prior?.provider ?? 'unknown',
      model: outcome.ok ? outcome.model : prior?.model ?? 'unknown',
      degraded: outcome.degraded,
      central_intelligence: outcome.ok
        ? outcome.value.central_intelligence ?? prior?.central_intelligence
        : prior?.central_intelligence,
    };
    r.enrichment = state;
    await store.upsert(r);
  }
  return { outcomes: results, enriched: summary.enriched, reused: summary.reused, failed: summary.failed, blocked };
}

/** Default bounded batch size for processing. */
export const DEFAULT_BATCH_SIZE = 100;

/**
 * Process a batch of raw listings: normalize each, run the pipeline
 * (dedupe → lifecycle), then enrich where needed. Per-listing failures are
 * captured as 'rejected' and never abort the batch. Idempotent: re-running the
 * same batch yields the same store state, and enrichment is not re-paid for
 * unchanged content.
 *
 * Processing is bounded: the input is processed in chunks of `batchSize` so a
 * large dataset is never held entirely in memory at once.
 */
export async function processBatch(
  rawListings: RawListing[],
  store: RecordStore,
  ctx: PipelineContext,
  batchSize = DEFAULT_BATCH_SIZE,
): Promise<{ outcomes: PipelineOutcome[]; summary: BatchSummary }> {
  const outcomes: PipelineOutcome[] = [];
  let created = 0;
  let updated = 0;
  let merged = 0;
  let rejected = 0;
  let enriched = 0;
  let enrichmentReused = 0;
  let enrichmentFailed = 0;
  let enrichmentBlocked = 0;

  const size = Math.max(1, Math.min(batchSize, DEFAULT_BATCH_SIZE));
  for (let offset = 0; offset < rawListings.length; offset += size) {
    const chunk = rawListings.slice(offset, offset + size);
    // Pass 1: normalize + dedupe + lifecycle, persist records.
    const storedRecords: JobRecord[] = [];
    for (const raw of chunk) {
      let normalized: NormalizedListing | null = null;
      const isHeadcount = ctx.meta.source === 'headcountlabs';
      const sourceRaw = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? raw as Record<string, unknown>
        : {};
      const sourceMeta = sourceRaw.source_meta && typeof sourceRaw.source_meta === 'object' && !Array.isArray(sourceRaw.source_meta)
        ? sourceRaw.source_meta as Record<string, unknown>
        : {};
      // Employer-owned text is isolated before normalization. Even when a
      // provider sends a conventional description field, it cannot reach the
      // normalized listing, generic enrichment, dedupe fingerprint or job row.
      const transientDescription = isHeadcount
        ? (typeof sourceRaw.description_for_intelligence === 'string'
            ? sourceRaw.description_for_intelligence
            : typeof sourceRaw.description === 'string' ? sourceRaw.description : '')
        : '';
      const safeRaw: RawListing = isHeadcount ? { ...sourceRaw } as unknown as RawListing : raw;
      if (isHeadcount) {
        for (const key of ['description_for_intelligence', 'description', 'content', 'descriptionPlain', 'descriptionHtml', 'text']) {
          delete (safeRaw as Record<string, unknown>)[key];
        }
        (safeRaw as Record<string, unknown>).description = '';
      }

      try {
        normalized = normalizeListing(safeRaw, ctx.meta);
        const validationError = validateNormalizedListingForIngestion(normalized, ctx.meta);
        if (validationError) throw new Error(validationError);

        const outcome = await processListing(normalized, store, ctx);
        if (outcome.action === 'created') created += 1;
        else if (outcome.action === 'updated') updated += 1;
        else if (outcome.action === 'merged') merged += 1;

        if (isHeadcount && outcome.record?.source_id === 'headcountlabs') {
          let presentationApplied = false;
          const processor = ctx.headcountDescriptionProcessor;
          if (transientDescription.trim() && processor) {
            const postings = Array.isArray(sourceMeta.postings) ? sourceMeta.postings : [];
            const firstPosting = postings.find((item) => item && typeof item === 'object') as Record<string, unknown> | undefined;
            const sourcePostingId = typeof firstPosting?.source_posting_id === 'string'
              ? firstPosting.source_posting_id
              : null;
            const result = await processor({
              description: transientDescription,
              title: normalized.title_original,
              employer: normalized.employer_name,
              currentness: typeof sourceMeta.currentness === 'string' ? sourceMeta.currentness : null,
              stale: sourceMeta.stale === true,
              providerJobId: typeof sourceRaw.id === 'string' || typeof sourceRaw.id === 'number'
                ? String(sourceRaw.id)
                : normalized.source_job_id,
              sourceId: typeof sourceMeta.description_source_id === 'string'
                ? sourceMeta.description_source_id
                : '',
              sourcePostingId,
              postingUrl: typeof sourceMeta.original_posting_url === 'string' && sourceMeta.original_posting_url.trim()
                ? sourceMeta.original_posting_url
                : normalized.original_url,
            });
            if (result.status === 'ready') {
              outcome.record.enrichment = {
                description_hash: result.descriptionHash,
                enriched_at: result.presentation.generated_at,
                provider: result.presentation.provider,
                model: result.presentation.model,
                degraded: false,
                description_presentation: result.presentation,
              };
              enriched += 1;
              presentationApplied = true;
            } else if (result.status === 'blocked') {
              enrichmentBlocked += 1;
            } else if (result.status === 'failed') {
              enrichmentFailed += 1;
            }
          } else if (transientDescription.trim() && !processor) {
            enrichmentBlocked += 1;
          }

          if (!presentationApplied) {
            // A revoked/missing permission or failed summary must not leave a
            // stale employer-description presentation attached to the job.
            outcome.record.enrichment = null;
          }
          await store.upsert(outcome.record);
        }

        outcomes.push(outcome);
        if (outcome.record) storedRecords.push(outcome.record);
      } catch (error) {
        rejected += 1;
        const rawRecord = sourceRaw;
        outcomes.push({
          action: 'rejected',
          record: null,
          // Do not include raw description content in rejection details.
          reason: error instanceof Error ? error.message.slice(0, 400) : 'Invalid listing',
          sourceJobId: normalized?.source_job_id ?? (() => {
            const rawId = rawRecord.id ?? rawRecord.jobId ?? rawRecord.job_id ??
              rawRecord.postingId ?? rawRecord.source_id;
            const safeId = typeof rawId === 'string'
              ? rawId.trim()
              : typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 0
                ? String(rawId)
                : '';
            const board = ctx.meta.board.trim();
            return safeId && safeId.length + board.length + 1 <= 4096
              ? `${board}:${safeId}`
              : undefined;
          })(),
          canonicalUrl:
            normalized?.canonical_url ||
            normalized?.original_url ||
            (typeof rawRecord.canonical_url === 'string' ? rawRecord.canonical_url : undefined),
          title:
            normalized?.title_original ??
            (typeof rawRecord.title_original === 'string'
              ? rawRecord.title_original
              : typeof rawRecord.title === 'string'
                ? rawRecord.title
                : undefined),
        });
      }
    }

    // Pass 2: enrich the records that need it (bounded concurrency).
    if (ctx.enrichment && storedRecords.length > 0) {
      const enrichResult = await runEnrichment(storedRecords, store, ctx);
      enriched += enrichResult.enriched;
      enrichmentReused += enrichResult.reused;
      enrichmentFailed += enrichResult.failed;
      enrichmentBlocked += enrichResult.blocked;
    }
  }

  return {
    outcomes,
    summary: {
      processed: rawListings.length,
      created,
      updated,
      merged,
      rejected,
      enriched,
      enrichment_reused: enrichmentReused,
      enrichment_failed: enrichmentFailed,
      enrichment_blocked: enrichmentBlocked,
    },
  };
}

/**
 * Complete-crawl reconciliation. After a FULLY successful crawl of a
 * source+board, mark listings that were seen in a prior crawl but are absent
 * from this crawl as misses. A listing is only closed after repeated misses
 * (scoped to the same source+board). Listings confirmed by another source are
 * NOT marked as misses (their other provenance keeps them alive).
 *
 * Never run on a partial/failed crawl: the caller must only invoke this after
 * a complete successful fetch. A single missing observation never closes a
 * listing; source failures never mass-expire listings.
 */
export async function reconcileCrawl(
  store: RecordStore,
  sourceId: string,
  board: string,
  seenIds: Set<string>,
  ctx: PipelineContext,
): Promise<{ missed: number; closed: number }> {
  let missed = 0;
  let closed = 0;

  // Process the board incrementally: the store yields records page by page so
  // reconciliation never holds the entire board in memory.
  for await (const record of store.findBySourceBoard(sourceId, board)) {
    // Only reconcile records that have a provenance link for THIS source+board.
    const link = record.provenance.find(
      (l) => l.source_id === sourceId && l.source_job_id.startsWith(`${board}:`),
    );
    if (!link) continue;
    const removedLinks = removedSourceLinkKeys(record.source_meta);
    if (!sourceLinkIsActive(link, removedLinks)) continue; // explicit removal supersedes miss accounting
    if (seenIds.has(link.source_job_id)) continue; // still present this crawl

    // Any other active source representation (including a different board
    // under the same provider) still confirms this canonical vacancy.
    const confirmedByOther = record.provenance.some(
      (other) => {
        const otherBoard = other.source_job_id.split(':', 1)[0];
        const isOtherRepresentation = other.source_id !== sourceId || otherBoard !== board;
        return isOtherRepresentation && sourceLinkIsActive(other, removedLinks);
      },
    );
    if (confirmedByOther) continue;

    // Repeated miss, scoped to this source+board.
    const result = evaluateLifecycle({
      current: {
        ...record,
        status: record.status,
        miss_count: record.miss_count,
        outage_count: record.outage_count,
        closure_evidence: record.closure_evidence,
        source_confidence: record.source_confidence,
        change_count: record.change_count,
        last_fetched_at: record.last_fetched_at,
        last_verified_at: record.last_verified_at,
        discovered_at: record.discovered_at,
        posted_at: record.posted_at,
        last_changed_at: record.last_changed_at,
        next_verification_at: record.next_verification_at,
      },
      event: 'VERIFICATION_MISS',
      now: ctx.now,
      closeAfterMisses: ctx.closeAfterMisses,
      staleAfterDays: ctx.staleAfterDays,
    });
    missed += 1;
    if (result.status === 'CLOSED') closed += 1;
    const updated: JobRecord = {
      ...record,
      ...result.state,
      provenance: record.provenance,
      enrichment: record.enrichment,
    };
    await store.upsert(updated);
  }

  return { missed, closed };
}

/**
 * In-memory `RecordStore` for tests and benchmarks. Deterministic; has a
 * configurable capacity bound (`maxRecords`) so it is not misrepresented as
 * unbounded. NOT a production store.
 */
export class InMemoryRecordStore implements RecordStore {
  private bySourceJobId = new Map<string, JobRecord>();
  private byCanonicalUrl = new Map<string, JobRecord>();
  private byKey = new Map<string, JobRecord>();
  // Indexed multi-signal lookup structures (avoids O(n) scans per candidate
  // query — critical for benchmark and large-dataset performance).
  private byEmployer = new Map<string, Set<string>>();
  private byTitle = new Map<string, Set<string>>();
  private byCountry = new Map<string, Set<string>>();
  private readonly maxRecords: number;

  constructor(maxRecords = 1_000_000) {
    this.maxRecords = maxRecords;
  }

  private addIndex(index: Map<string, Set<string>>, key: string | null, dedupeKey: string) {
    if (!key) return;
    const set = index.get(key);
    if (set) set.add(dedupeKey);
    else index.set(key, new Set([dedupeKey]));
  }

  private removeIndex(index: Map<string, Set<string>>, key: string | null, dedupeKey: string) {
    if (!key) return;
    const set = index.get(key);
    if (!set) return;
    set.delete(dedupeKey);
    if (set.size === 0) index.delete(key);
  }

  async getBySourceJobId(sourceJobId: string): Promise<JobRecord | null> {
    return this.bySourceJobId.get(sourceJobId) ?? null;
  }

  async getByCanonicalUrl(url: string): Promise<JobRecord | null> {
    return this.byCanonicalUrl.get(url) ?? null;
  }

  async findCandidates(query: CandidateQuery): Promise<JobRecord[]> {
    const limit = query.limit ?? 50;
    // Indexed lookup: intersect the employer/title/country index sets instead
    // of scanning every record. Start from the most selective available signal.
    // All provided filters must match. If any filter's index is empty (the
    // key has no records), no record can satisfy all filters — return
    // immediately. This makes the common case (a unique title not yet stored)
    // O(1) instead of intersecting large employer/country sets.
    if (query.employerName && !this.byEmployer.has(query.employerName)) return [];
    if (query.title && !this.byTitle.has(query.title)) return [];
    if (query.country && !this.byCountry.has(query.country)) return [];

    // Gather the available index sets and start from the SMALLEST one, then
    // intersect the rest. This avoids copying a huge employer set (e.g. when
    // all records share one employer) on every query — the common case for
    // large datasets. Worst-case cost is bounded by the smallest selective set.
    const sets: Set<string>[] = [];
    if (query.employerName) sets.push(this.byEmployer.get(query.employerName)!);
    if (query.title) sets.push(this.byTitle.get(query.title)!);
    if (query.country) sets.push(this.byCountry.get(query.country)!);
    if (sets.length === 0) return [];
    sets.sort((a, b) => a.size - b.size);
    let candidateKeys: Set<string> = new Set(sets[0]);
    for (let i = 1; i < sets.length; i += 1) {
      const filtered: string[] = [];
      for (const k of candidateKeys) if (sets[i].has(k)) filtered.push(k);
      candidateKeys = new Set(filtered);
    }
    const matches: JobRecord[] = [];
    for (const key of candidateKeys) {
      if (matches.length >= limit) break;
      const record = this.byKey.get(key);
      if (record) matches.push(record);
    }
    return matches;
  }

  async *findBySourceBoard(sourceId: string, board: string): AsyncIterable<JobRecord> {
    // Iterate over a SNAPSHOT of the keys: the consumer (e.g. reconcileCrawl)
    // may upsert records during iteration, which would mutate the live map and
    // move re-inserted keys to the end, causing an infinite loop.
    for (const record of [...this.byKey.values()]) {
      if (record.provenance.some((l) => l.source_id === sourceId && l.source_job_id.startsWith(`${board}:`))) {
        yield record;
      }
    }
  }

  async upsert(record: JobRecord): Promise<JobRecord> {
    if (this.bySourceJobId.size >= this.maxRecords && !this.bySourceJobId.has(recordKey(record))) {
      throw new Error(`InMemoryRecordStore capacity exceeded (${this.maxRecords})`);
    }
    const key = recordKey(record);
    const existing = this.bySourceJobId.get(key);
    if (existing) {
      this.byCanonicalUrl.delete(existing.canonical_url);
      this.byKey.delete(existing.dedupe_key);
      this.removeIndex(this.byEmployer, existing.employer_name, existing.dedupe_key);
      this.removeIndex(this.byTitle, existing.title_normalized, existing.dedupe_key);
      this.removeIndex(this.byCountry, existing.location?.country ?? null, existing.dedupe_key);
    }
    this.bySourceJobId.set(key, record);
    if (record.canonical_url) this.byCanonicalUrl.set(record.canonical_url, record);
    this.byKey.set(record.dedupe_key, record);
    this.addIndex(this.byEmployer, record.employer_name, record.dedupe_key);
    this.addIndex(this.byTitle, record.title_normalized, record.dedupe_key);
    this.addIndex(this.byCountry, record.location?.country ?? null, record.dedupe_key);
    return record;
  }

  async upsertProvenance(_record: JobRecord): Promise<void> {
    // In-memory: provenance is already embedded in the record.
  }

  size(): number {
    return this.bySourceJobId.size;
  }

  /** All stored records (for observability, benchmarks and tests). */
  all(): JobRecord[] {
    return [...this.bySourceJobId.values()];
  }
}

/**
 * A store wrapper that delegates reads to a base store but BUFFERS writes
 * instead of performing them. The worker uses this so the pipeline can compute
 * records (using real indexed reads) while the actual persistence is committed
 * in one lease-fenced RPC call — never a direct per-record write.
 */
export class CollectingRecordStore implements RecordStore {
  public buffered: JobRecord[] = [];
  // Buffered-record indexes so that reads issued later in the same ingestion
  // run (deduplication of subsequent listings) see records buffered earlier in
  // the run, not just the base store. This is what makes same-crawl
  // deduplication work: a listing processed later can find and merge into a
  // record buffered earlier, before either has been persisted.
  private byRecordKey = new Map<string, JobRecord>();
  private byDedupeKey = new Map<string, JobRecord>();
  private byCanonicalUrl = new Map<string, JobRecord>();
  private byEmployer = new Map<string, Set<string>>();
  private byTitle = new Map<string, Set<string>>();
  private byCountry = new Map<string, Set<string>>();
  constructor(private readonly base: RecordStore) {}

  /** Index a buffered record for O(1) reads. Replaces any prior buffered
   *  version with the same ingestion identity OR the same canonical identity
   *  (dedupe_key), so the buffer never exposes stale intermediate versions. */
  private index(record: JobRecord): void {
    const key = recordKey(record);
    // Remove any prior buffered record for the same ingestion identity.
    this.unindex(this.byRecordKey.get(key));
    // Remove any prior buffered record for the same canonical identity.
    for (const [rk, existing] of this.byRecordKey) {
      if (existing.dedupe_key === record.dedupe_key && rk !== key) {
        this.unindex(existing);
      }
    }
    this.byRecordKey.set(key, record);
    this.byDedupeKey.set(record.dedupe_key, record);
    if (record.canonical_url) this.byCanonicalUrl.set(record.canonical_url, record);
    this.addIndex(this.byEmployer, record.employer_name, record.dedupe_key);
    this.addIndex(this.byTitle, record.title_normalized, record.dedupe_key);
    this.addIndex(this.byCountry, record.location?.country ?? null, record.dedupe_key);
  }

  private unindex(record: JobRecord | undefined): void {
    if (!record) return;
    this.byRecordKey.delete(recordKey(record));
    this.byDedupeKey.delete(record.dedupe_key);
    if (record.canonical_url) this.byCanonicalUrl.delete(record.canonical_url);
    this.removeIndex(this.byEmployer, record.employer_name, record.dedupe_key);
    this.removeIndex(this.byTitle, record.title_normalized, record.dedupe_key);
    this.removeIndex(this.byCountry, record.location?.country ?? null, record.dedupe_key);
  }

  /** Remove a buffered record from BOTH the buffered array and every index,
   *  keeping the buffer array and the indexes in the same canonical state. */
  private removeFromBuffer(record: JobRecord): void {
    const idx = this.buffered.indexOf(record);
    if (idx >= 0) this.buffered.splice(idx, 1);
    this.unindex(record);
  }

  /** Merge any source representations from `other` that are missing from
   *  `target`'s provenance, in place. Used when a canonical record is merged
   *  or replaced so no source representation is silently discarded. */
  private mergeProvenanceFrom(target: JobRecord, other: JobRecord): void {
    const links = target.provenance;
    for (const link of other.provenance) {
      const idx = links.findIndex(
        (l) => l.source_id === link.source_id && l.source_job_id === link.source_job_id,
      );
      if (idx >= 0) {
        links[idx] = { ...links[idx], last_seen_at: link.last_seen_at };
      } else {
        links.push({ ...link });
      }
    }
  }

  private addIndex(index: Map<string, Set<string>>, key: string | null, dedupeKey: string): void {
    if (!key) return;
    const set = index.get(key);
    if (set) set.add(dedupeKey);
    else index.set(key, new Set([dedupeKey]));
  }

  private removeIndex(index: Map<string, Set<string>>, key: string | null, dedupeKey: string): void {
    if (!key) return;
    const set = index.get(key);
    if (!set) return;
    set.delete(dedupeKey);
    if (set.size === 0) index.delete(key);
  }

  /** Buffered candidate matches by employer/title/country, deterministically
   *  ordered by dedupe_key. Mirrors the base store's indexed lookup. */
  private bufferedCandidates(query: CandidateQuery): JobRecord[] {
    const limit = query.limit ?? 50;
    if (query.employerName && !this.byEmployer.has(query.employerName)) return [];
    if (query.title && !this.byTitle.has(query.title)) return [];
    if (query.country && !this.byCountry.has(query.country)) return [];
    const sets: Set<string>[] = [];
    if (query.employerName) sets.push(this.byEmployer.get(query.employerName)!);
    if (query.title) sets.push(this.byTitle.get(query.title)!);
    if (query.country) sets.push(this.byCountry.get(query.country)!);
    if (sets.length === 0) return [];
    sets.sort((a, b) => a.size - b.size);
    let candidateKeys: Set<string> = new Set(sets[0]);
    for (let i = 1; i < sets.length; i += 1) {
      const filtered: string[] = [];
      for (const k of candidateKeys) if (sets[i].has(k)) filtered.push(k);
      candidateKeys = new Set(filtered);
    }
    const matches: JobRecord[] = [];
    for (const key of candidateKeys) {
      if (matches.length >= limit) break;
      const record = this.byDedupeKey.get(key);
      if (record) matches.push(record);
    }
    return matches;
  }

  /** Buffered records first (most up-to-date), then base-store candidates,
   *  deduplicated by CANONICAL identity (dedupe_key) as well as ingestion
   *  identity (recordKey). A buffered record and a base-store record that
   *  represent the same canonical vacancy collapse into ONE candidate: the
   *  buffered (most recently updated) record wins, with any source
   *  representations missing from it merged in from the base record. Genuinely
   *  distinct vacancies (different dedupe_key) are always preserved. */
  private async mergeCandidates(buffered: JobRecord[], base: JobRecord[]): Promise<JobRecord[]> {
    const out: JobRecord[] = [];
    const seenRecordKeys = new Set<string>();
    const seenDedupeKeys = new Map<string, JobRecord>();
    const push = (r: JobRecord): void => {
      seenRecordKeys.add(recordKey(r));
      seenDedupeKeys.set(r.dedupe_key, r);
      out.push(r);
    };
    for (const r of buffered) push(r);
    for (const r of base) {
      const k = recordKey(r);
      if (seenRecordKeys.has(k)) continue;
      const canonical = seenDedupeKeys.get(r.dedupe_key);
      if (canonical) {
        // Same canonical vacancy already represented: merge provenance and
        // keep the existing (buffered) record, do not emit a second candidate.
        this.mergeProvenanceFrom(canonical, r);
        seenRecordKeys.add(k);
      } else {
        push(r);
      }
    }
    return out;
  }

  getBySourceJobId(sourceJobId: string): Promise<JobRecord | null> {
    const buffered = this.byRecordKey.get(sourceJobId) ?? null;
    if (buffered) return Promise.resolve(buffered);
    return this.base.getBySourceJobId(sourceJobId);
  }

  getByCanonicalUrl(url: string): Promise<JobRecord | null> {
    const buffered = this.byCanonicalUrl.get(url) ?? null;
    if (buffered) return Promise.resolve(buffered);
    return this.base.getByCanonicalUrl(url);
  }

  async findCandidates(query: CandidateQuery): Promise<JobRecord[]> {
    const buffered = this.bufferedCandidates(query);
    const base = await this.base.findCandidates(query);
    return this.mergeCandidates(buffered, base);
  }

  async *findBySourceBoard(sourceId: string, board: string): AsyncIterable<JobRecord> {
    const matchesBoard = (record: JobRecord): boolean =>
      record.provenance.some(
        (l) => l.source_id === sourceId && l.source_job_id.startsWith(`${board}:`),
      );

    // Index the BOUNDED buffered set for this source+board as the pending
    // canonical records. This is the ONLY set held in memory here: it is
    // bounded by the number of records buffered in the current run, NOT by the
    // size of the base board, so reconciliation stays incremental and bounded.
    const pendingOrder: JobRecord[] = [];
    const pendingByRecordKey = new Map<string, JobRecord>();
    const pendingByDedupe = new Map<string, JobRecord>();
    for (const record of [...this.buffered]) {
      if (!matchesBoard(record)) continue;
      const k = recordKey(record);
      if (pendingByRecordKey.has(k)) continue;
      pendingByRecordKey.set(k, record);
      pendingByDedupe.set(record.dedupe_key, record);
      pendingOrder.push(record);
    }

    // Pass 1 — consume the base-store stream FIRST. Every base record that
    // matches a pending buffered canonical is merged into that canonical
    // BEFORE the canonical is yielded, so the consumer always sees complete
    // provenance. This is merge-before-consumption: no buffered canonical has
    // been yielded yet, so the consumer has not run and cannot have replaced
    // any buffered object — merging into the pending objects is therefore safe
    // and cannot touch an obsolete object. Base records with no buffered
    // canonical match are canonicals of their own and are yielded immediately
    // (incremental, no accumulation of the board).
    for await (const record of this.base.findBySourceBoard(sourceId, board)) {
      const k = recordKey(record);
      const byRecordKey = pendingByRecordKey.get(k);
      if (byRecordKey) {
        // Same ingestion identity: the buffered record is the current version.
        this.mergeProvenanceFrom(byRecordKey, record);
        continue;
      }
      const canonical = pendingByDedupe.get(record.dedupe_key);
      if (canonical) {
        // Same canonical vacancy: merge all provenance available from this
        // base record into the buffered canonical before it is yielded.
        this.mergeProvenanceFrom(canonical, record);
        continue;
      }
      yield record;
    }

    // Pass 2 — yield the pending buffered canonicals, now fully merged where a
    // matching base record was found. Each is yielded exactly once, in
    // deterministic (buffer) order. These are the current buffered objects:
    // they were captured before any yield, so the consumer could not have
    // replaced them during pass 1, and nothing is merged into them after they
    // are yielded.
    for (const record of pendingOrder) {
      yield record;
    }
  }

  async upsert(record: JobRecord): Promise<JobRecord> {
    // Buffer the record so later reads in this run see it. The actual
    // persistence happens in the lease-fenced commit RPC, never a direct
    // per-record write.
    //
    // Canonical replacement: the buffered array and every index must always
    // represent the same canonical records. So replace (remove from BOTH the
    // buffered array and the indexes) any buffered entry with the same
    // ingestion identity (recordKey) OR the same canonical identity
    // (dedupe_key). This is what removes a stale buffered entry when a record
    // is replaced by a different source representation of the same vacancy.
    const toReplace: JobRecord[] = [];
    for (const existing of this.buffered) {
      if (
        recordKey(existing) === recordKey(record) ||
        existing.dedupe_key === record.dedupe_key
      ) {
        toReplace.push(existing);
      }
    }
    const result = record;
    for (const existing of toReplace) {
      // Preserve the replaced record's source representations.
      this.mergeProvenanceFrom(result, existing);
      this.removeFromBuffer(existing);
    }
    this.index(result);
    this.buffered.push(result);
    return result;
  }

  async upsertProvenance(_record: JobRecord): Promise<void> {
    // Provenance is embedded in the buffered record.
  }

  /** Return and clear the buffered records for a lease-fenced commit. */
  clear(): JobRecord[] {
    const out = this.buffered;
    this.buffered = [];
    this.byRecordKey.clear();
    this.byDedupeKey.clear();
    this.byCanonicalUrl.clear();
    this.byEmployer.clear();
    this.byTitle.clear();
    this.byCountry.clear();
    return out;
  }
}
