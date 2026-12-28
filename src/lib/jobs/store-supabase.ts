/**
 * Mission012 — production Supabase-backed `RecordStore`.
 *
 * Implements the `RecordStore` contract against Meridian's job database using
 * the proposed Mission012 schema (lifecycle columns, `job_source_links`
 * provenance, `job_enrichments`, and the relevant indexes). It is written
 * against the proposed schema and exercised with mock clients; it is NOT
 * applied to the hosted database in this environment.
 *
 * CORRECTION ROUND 2 — correctness guarantees:
 *
 *  * FAIL CLOSED: every database operation inspects the returned error and
 *    throws a meaningful error on failure. A failed write never returns
 *    success, and a failed read never silently degrades to an empty candidate
 *    list or a null record. The original database error is preserved as
 *    diagnostic context (its message) without leaking secrets.
 *
 *  * REAL FOREIGN KEYS: job upserts resolve the canonical `jobs.id` returned
 *    by the database and validate it is a present, well-formed UUID. That exact
 *    id is used for `job_source_links` and `job_enrichments`. A dedupe key is
 *    NEVER used as a foreign-key substitute. Cross-source duplicates reference
 *    the single canonical job id because every provenance link is written with
 *    the canonical id returned by the jobs upsert.
 *
 *  * CANDIDATE LOOKUP: `findCandidates` excludes only statuses that cannot
 *    legitimately participate in deduplication (CLOSED / EXPIRED / REJECTED /
 *    SOURCE_UNAVAILABLE). ACTIVE_VERIFIED, ACTIVE_UNVERIFIED, and STALE records
 *    are all eligible. The query is indexed and bounded with deterministic
 *    ordering, and missing filter values do not trigger a full-table scan.
 *
 *  * BOUNDED SOURCE-BOARD RETRIEVAL: `findBySourceBoard` pages the DISTINCT
 *    canonical-ID view `job_source_board_canonical` (exact source+board
 *    scoping) using TRUE keyset pagination on the unique canonical `job_id`,
 *    and fetches the referenced jobs in bounded batches — no N+1 per-job
 *    requests, no loading the whole dataset into memory, and no offset shift
 *    from concurrent inserts/deletes during a crawl.
 *
 * Reads use indexed, bounded queries (no full-table scans). Writes are
 * idempotent upserts keyed on the composite ingestion identity. Lifecycle
 * status maps to the existing `active` search contract: CLOSED, EXPIRED, and
 * REJECTED vacancies are never presented as active.
 *
 * For the lease-fenced worker batch commit, the worker uses a
 * `CollectingRecordStore` (reads from this store, buffers writes) and commits
 * the batch through the `commit_ingestion_records` RPC — never a direct
 * per-record write that would bypass lease fencing.
 */

import type { JobRecord, RecordStore, CandidateQuery } from './pipeline';
import { centralJobIntelligenceSchema } from './central-job-intelligence-schema';
import { headcountDescriptionPresentationSchema } from './headcount-job-description-intelligence-schema';

/**
 * Minimal Supabase query-builder surface used by the store. The real
 * `@supabase/supabase-js` client satisfies this; tests provide a mock.
 */
export interface RowResult {
  data: unknown;
  error: unknown;
}

export interface SupabaseLike {
  from(table: string): QueryBuilder;
}

/** A thenable upsert builder: chainable (`.select()`) and awaitable. */
export interface UpsertBuilder extends PromiseLike<RowResult> {
  select(columns?: string): PromiseLike<RowResult>;
}

export interface QueryBuilder {
  select(columns: string): Filterable;
  insert(values: unknown): WriteBuilder;
  update(values: unknown): Filterable;
  upsert(values: unknown, options?: { onConflict?: string }): UpsertBuilder;
  eq(column: string, value: unknown): Filterable;
  not(column: string, operator: string, value: unknown): Filterable;
  in(column: string, values: unknown[]): Filterable;
  gt(column: string, value: unknown): Filterable;
  order(column: string, options?: { ascending?: boolean }): Filterable;
  limit(count: number): Filterable;
  range(from: number, to: number): Filterable;
  maybeSingle(): PromiseLike<RowResult | null>;
  single(): PromiseLike<RowResult>;
}

export interface Filterable extends PromiseLike<RowResult> {
  eq(column: string, value: unknown): Filterable;
  not(column: string, operator: string, value: unknown): Filterable;
  in(column: string, values: unknown[]): Filterable;
  gt(column: string, value: unknown): Filterable;
  order(column: string, options?: { ascending?: boolean }): Filterable;
  limit(count: number): Filterable;
  range(from: number, to: number): Filterable;
  count(opts: { exact: boolean; head: boolean }): PromiseLike<RowResult>;
  maybeSingle(): PromiseLike<RowResult | null>;
  single(): PromiseLike<RowResult>;
}

interface WriteBuilder {
  eq(column: string, value: unknown): Filterable;
  select(): PromiseLike<RowResult>;
}

const CLOSED_STATUSES = ['CLOSED', 'EXPIRED', 'REJECTED', 'SOURCE_UNAVAILABLE'];

/** Statuses that cannot legitimately participate in deduplication. */
const NON_DEDUPE_STATUSES = CLOSED_STATUSES;

/** RFC-4122 UUID shape (any version/variant). */
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Map a lifecycle status to the existing `active` search flag. */
export function statusToActive(status: JobRecord['status']): boolean {
  return !CLOSED_STATUSES.includes(status);
}

/** Split a composite ingestion key back into (source_id, source_job_id). */
function splitKey(key: string): { source_id: string; source_job_id: string } {
  const idx = key.indexOf('::');
  return {
    source_id: key.slice(0, idx),
    source_job_id: key.slice(idx + 2),
  };
}

/** Derive the board segment from a source_job_id of the form `board:jobid`. */
function boardOf(sourceJobId: string): string {
  const idx = sourceJobId.indexOf(':');
  return idx === -1 ? '' : sourceJobId.slice(0, idx);
}

/**
 * Throw a meaningful error when a database operation failed, preserving the
 * original error message as diagnostic context. Never returns success after a
 * failed operation. The error message includes only the original message (which
 * is a safe, non-secret diagnostic); no credentials or tokens are included.
 */
function assertNoError(res: RowResult | null | undefined, op: string): void {
  if (res && res.error) {
    const detail = res.error instanceof Error ? res.error.message : String(res.error);
    throw new Error(`${op} failed: ${detail}`);
  }
}

/** Validate that a query result carries a row array; throw otherwise. */
function asRows(res: RowResult, op: string): Record<string, unknown>[] {
  if (res.error) {
    const detail = res.error instanceof Error ? res.error.message : String(res.error);
    throw new Error(`${op} failed: ${detail}`);
  }
  if (!Array.isArray(res.data)) {
    throw new Error(`${op} failed: expected a row array`);
  }
  return res.data as Record<string, unknown>[];
}

/** Validate that a value is a present, well-formed UUID; throw otherwise. */
function requireUuid(value: unknown, op: string): string {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new Error(`${op} failed: expected a valid UUID job id`);
  }
  return value;
}

/**
 * Map a `JobRecord` to the actual `jobs` table columns. The canonical jobs row
 * stores the identity, base listing fields, and lifecycle state. Rich
 * normalized fields that have no dedicated column are preserved in the
 * enrichment payload (JSONB) when enrichment is present.
 */
function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function toJobRow(record: JobRecord): Record<string, unknown> {
  const listingUrl = record.canonical_url || record.original_url || '';
  const sourceMeta = record.source_meta ?? {};
  return {
    source: record.source_id,
    source_id: record.source_job_id,
    title: record.title_original,
    company: record.employer_name,
    employer_name: record.employer_name,
    title_normalized: record.title_normalized,
    location_country: record.location?.country ?? null,
    location: record.location?.original ?? '',
    // Headcount employer-owned text is never persisted in the canonical job row.
    description: record.source_id === 'headcountlabs' ? '' : record.description_clean,
    listing_url: listingUrl,
    posting_url: safeHttpsUrl(sourceMeta.original_posting_url) ?? safeHttpsUrl(listingUrl),
    application_url: safeHttpsUrl(sourceMeta.application_url),
    // canonical_url is the dedup/canonical identity persisted in its own
    // column (added by the proposed migration) so `getByCanonicalUrl` is
    // valid. It falls back to null when the record has no canonical URL.
    canonical_url: record.canonical_url || null,
    published_at: record.posted_at,
    discovered_at: record.discovered_at,
    last_verified_at: record.last_verified_at,
    active: statusToActive(record.status),
    status: record.status,
    first_discovered_at: record.first_discovered_at,
    last_fetched_at: record.last_fetched_at,
    last_changed_at: record.last_changed_at,
    next_verification_at: record.next_verification_at,
    closure_evidence: record.closure_evidence,
    miss_count: record.miss_count,
    source_updated_at: record.source_updated_at,
    dedupe_key: record.dedupe_key,
    content_hash: record.enrichment?.description_hash ?? null,
    source_meta: record.source_meta ?? {},
  };
}

/** Convert a stored `jobs` row into a `JobRecord` (without provenance). */
function rowToRecord(row: Record<string, unknown>): JobRecord {
  return {
    internal_id: (row.id as string) ?? null,
    // The real `jobs` schema uses `source` for the provider identifier and
    // `source_id` for the source-specific job identifier. Map them correctly.
    source_id: (row.source as string) ?? '',
    source_job_id: (row.source_id as string) ?? '',
    canonical_url: (row.canonical_url as string) ?? '',
    source_meta: row.source_meta && typeof row.source_meta === 'object' && !Array.isArray(row.source_meta)
      ? row.source_meta as Record<string, unknown>
      : {},
    // The jobs row carries only `listing_url`; the original listing URL is
    // preserved in provenance links (see loadRecord). Fall back to listing_url.
    original_url: (row.listing_url as string) ?? '',
    employer_name: (row.company as string) ?? '',
    employer_id: (row.employer_id as string) ?? null,
    first_discovered_at: (row.first_discovered_at as string) ?? '',
    title_original: (row.title as string) ?? '',
    title_normalized: (row.title_normalized as string) ?? '',
    occupation: (row.occupation as string) ?? null,
    seniority: (row.seniority as JobRecord['seniority']) ?? 'unknown',
    department: (row.department as string) ?? null,
    location: {
      country: (row.location_country as string) ?? null,
      region: null,
      city: null,
      postal_code: null,
      remote_eligible: false,
      remote_geography: null,
      workplace: 'unknown',
      original: (row.location as string) ?? '',
    },
    employment_type: (row.employment_type as JobRecord['employment_type']) ?? 'unknown',
    contract_duration: (row.contract_duration as string) ?? null,
    working_hours: (row.working_hours as string) ?? null,
    compensation: {
      currency: null,
      period: 'unknown',
      min: null,
      max: null,
      frequency: null,
    },
    benefits: (row.benefits as string) ?? null,
    skills: (row.skills as string[]) ?? [],
    required_experience: (row.required_experience as string) ?? null,
    education: (row.education as string) ?? null,
    certifications: (row.certifications as string[]) ?? [],
    licenses: (row.licenses as string[]) ?? [],
    languages: (row.languages as JobRecord['languages']) ?? [],
    other_requirements: (row.other_requirements as string) ?? null,
    preferred_qualifications: (row.preferred_qualifications as string) ?? null,
    description_original: (row.description_original as string) ?? '',
    description_clean: (row.description as string) ?? '',
    posted_at: (row.published_at as string) ?? null,
    discovered_at: (row.discovered_at as string) ?? '',
    last_fetched_at: (row.last_fetched_at as string) ?? null,
    last_verified_at: (row.last_verified_at as string) ?? null,
    last_changed_at: (row.last_changed_at as string) ?? null,
    next_verification_at: (row.next_verification_at as string) ?? null,
    source_confidence: (row.source_confidence as number) ?? 1,
    source_updated_at: (row.source_updated_at as string) ?? null,
    status: (row.status as JobRecord['status']) ?? 'ACTIVE_UNVERIFIED',
    miss_count: (row.miss_count as number) ?? 0,
    outage_count: (row.outage_count as number) ?? 0,
    closure_evidence: (row.closure_evidence as string) ?? null,
    change_count: (row.change_count as number) ?? 0,
    provenance: [],
    dedupe_key: (row.dedupe_key as string) ?? '',
    // Enrichment is NOT a column on `jobs`: it lives in the `job_enrichments`
    // side table (keyed on jobs.id + content_hash). It is loaded separately
    // by `loadEnrichment` / `loadEnrichmentsForRows` and attached below. Reading
    // `row.enrichment` here would always be null (the column does not exist).
    enrichment: null,
  };
}

/** Convert a `job_source_links` row into a `SourceLink`. */
function rowToSourceLink(row: Record<string, unknown>): JobRecord['provenance'][number] {
  return {
    source_id: (row.source_id as string) ?? '',
    source_job_id: (row.source_job_id as string) ?? '',
    canonical_url: (row.canonical_url as string) ?? '',
    original_url: (row.original_url as string) ?? '',
    first_seen_at: (row.first_seen_at as string) ?? '',
    last_seen_at: (row.last_seen_at as string) ?? '',
  };
}

/**
 * Attach provenance to a record and derive `original_url` from the record's
 * own provenance link (the one matching its canonical identity). The jobs row
 * carries only `listing_url` + `canonical_url`; the original listing URL is
 * preserved in the provenance link, so it is reconstructed from there.
 */
function attachProvenance(record: JobRecord): void {
  const own = record.provenance.find(
    (l) => l.source_id === record.source_id && l.source_job_id === record.source_job_id,
  );
  if (own && own.original_url) record.original_url = own.original_url;
}

/**
 * Convert a `job_enrichments` row into an `EnrichmentState`. The row is keyed
 * on (job_id, content_hash), so a matching row is the enrichment for the job's
 * CURRENT description hash — enrichment for a different hash is never
 * associated with this job. `degraded` preserves the valid/degraded
 * distinction.
 */
function enrichmentFromRow(row: Record<string, unknown>): JobRecord['enrichment'] {
  return {
    description_hash: (row.content_hash as string) ?? '',
    enriched_at: (row.enriched_at as string) ?? '',
    provider: (row.provider as string) ?? '',
    model: (row.model as string) ?? '',
    degraded: Boolean(row.degraded),
    central_intelligence: (() => {
      const payload = row.payload && typeof row.payload === 'object'
        ? row.payload as Record<string, unknown>
        : {};
      const nested = payload.central_intelligence ??
        (payload.enrichment && typeof payload.enrichment === 'object'
          ? (payload.enrichment as Record<string, unknown>).central_intelligence
          : undefined);
      const parsed = centralJobIntelligenceSchema.safeParse(nested);
      return parsed.success ? parsed.data : undefined;
    })(),
    description_presentation: (() => {
      const payload = row.payload && typeof row.payload === 'object'
        ? row.payload as Record<string, unknown>
        : {};
      const nested = payload.description_presentation ??
        (payload.enrichment && typeof payload.enrichment === 'object'
          ? (payload.enrichment as Record<string, unknown>).description_presentation
          : undefined);
      const parsed = headcountDescriptionPresentationSchema.safeParse(nested);
      return parsed.success ? parsed.data : undefined;
    })(),
  };
}

export class SupabaseRecordStore implements RecordStore {
  constructor(private readonly db: SupabaseLike) {}

  async getBySourceJobId(sourceJobId: string): Promise<JobRecord | null> {
    const { source_id, source_job_id } = splitKey(sourceJobId);
    const res = await this.db
      .from('job_source_links')
      .select('job_id')
      .eq('source_id', source_id)
      .eq('source_job_id', source_job_id)
      .limit(1)
      .maybeSingle();
    assertNoError(res, 'getBySourceJobId link lookup');
    if (!res || !res.data) return null;
    const link = res.data as { job_id?: string };
    const jobId = requireUuid(link.job_id, 'getBySourceJobId');
    return this.loadRecord(jobId);
  }

  async getByCanonicalUrl(url: string): Promise<JobRecord | null> {
    const res = await this.db
      .from('jobs')
      .select('*')
      .eq('canonical_url', url)
      .limit(1)
      .maybeSingle();
    assertNoError(res, 'getByCanonicalUrl');
    if (!res || !res.data) return null;
    return this.loadRecordFromRow(res.data as Record<string, unknown>);
  }

  /**
   * Fetch a job row by id and build a full `JobRecord`, reconstructing the
   * provenance links from `job_source_links` (the canonical record's
   * multi-source representations). Fails closed on any DB error.
   */
  private async loadRecord(jobId: string): Promise<JobRecord | null> {
    const id = requireUuid(jobId, 'loadRecord');
    const res = await this.db.from('jobs').select('*').eq('id', id).maybeSingle();
    assertNoError(res, 'loadRecord');
    if (!res || !res.data) return null;
    return this.loadRecordFromRow(res.data as Record<string, unknown>);
  }

  private async loadRecordFromRow(row: Record<string, unknown>): Promise<JobRecord> {
    const jobId = requireUuid(row.id, 'loadRecordFromRow');
    const linksRes = await this.db
      .from('job_source_links')
      .select('source_id, source_job_id, board, canonical_url, original_url, first_seen_at, last_seen_at')
      .eq('job_id', jobId)
      .order('source_job_id', { ascending: true });
    const linkRows = asRows(linksRes, 'loadRecordFromRow provenance');
    const record = rowToRecord(row);
    record.provenance = linkRows.map(rowToSourceLink);
    attachProvenance(record);
    // Load enrichment from the `job_enrichments` side table, matching the job's
    // CURRENT description hash (jobs.content_hash). Fails closed on DB errors.
    record.enrichment = await this.loadEnrichment(jobId, row.content_hash);
    return record;
  }

  /**
   * Load the enrichment for a single job, matching the job's CURRENT content
   * hash. Enrichment rows are keyed on (job_id, content_hash), so a row with a
   * different hash is never associated with this job. Returns null when the job
   * has no content hash or no matching enrichment row. Fails closed on errors.
   */
  private async loadEnrichment(jobId: string, contentHash: unknown): Promise<JobRecord['enrichment']> {
    if (typeof contentHash !== 'string' || contentHash.length === 0) return null;
    const res = await this.db
      .from('job_enrichments')
      .select('content_hash, provider, model, degraded, enriched_at, payload')
      .eq('job_id', jobId)
      .eq('content_hash', contentHash)
      .order('enriched_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    assertNoError(res, 'loadEnrichment');
    if (!res || !res.data) return null;
    return enrichmentFromRow(res.data as Record<string, unknown>);
  }

  /**
   * Batch-load enrichment for many job rows in ONE bounded query (no N+1).
   * Each job's enrichment is matched to its CURRENT content hash, so enrichment
   * for a different description hash is never attached. Returns a map from
   * job id to enrichment (absent when there is none). Fails closed on errors.
   */
  private async loadEnrichmentsForRows(
    rows: Record<string, unknown>[],
  ): Promise<Map<string, JobRecord['enrichment']>> {
    const out = new Map<string, JobRecord['enrichment']>();
    const ids: string[] = [];
    const idToHash = new Map<string, string>();
    for (const row of rows) {
      const id = row.id;
      if (typeof id !== 'string') continue;
      const hash = row.content_hash;
      if (typeof hash !== 'string' || hash.length === 0) continue;
      ids.push(id);
      idToHash.set(id, hash);
    }
    if (ids.length === 0) return out;
    const res = await this.db
      .from('job_enrichments')
      .select('job_id, content_hash, provider, model, degraded, enriched_at, payload')
      .in('job_id', ids);
    assertNoError(res, 'loadEnrichmentsForRows');
    const enrichRows = asRows(res, 'loadEnrichmentsForRows');
    // Group by job id, then select the row whose content_hash matches the
    // job's current hash (the unique index guarantees at most one such row).
    const byJob = new Map<string, Record<string, unknown>[]>();
    for (const er of enrichRows) {
      const jid = er.job_id;
      if (typeof jid !== 'string') continue;
      const arr = byJob.get(jid) ?? [];
      arr.push(er);
      byJob.set(jid, arr);
    }
    for (const [jid, hash] of idToHash) {
      const candidates = byJob.get(jid) ?? [];
      const match = candidates.find((c) => c.content_hash === hash);
      if (match) out.set(jid, enrichmentFromRow(match));
    }
    return out;
  }

  /**
   * Indexed, bounded multi-signal candidate lookup. Filters by employer,
   * title, and the normalized country column, excludes only non-dedupeable
   * statuses, and applies a hard limit with deterministic ordering — never a
   * full-table scan. Missing filter values are omitted (not matched against
   * everything).
   */
  async findCandidates(query: CandidateQuery): Promise<JobRecord[]> {
    let q = this.db.from('jobs').select('*');
    if (query.employerName) q = q.eq('employer_name', query.employerName);
    if (query.title) q = q.eq('title_normalized', query.title);
    // Item 5: query the actual normalized country column (`location_country`),
    // NOT `location->>country` (location is a text column).
    if (query.country) q = q.eq('location_country', query.country);
    // Exclude only statuses that cannot participate in deduplication. Verified
    // and stale canonical records remain eligible candidates.
    q = q.not('status', 'in', `(${NON_DEDUPE_STATUSES.join(',')})`);
    const limit = Math.min(query.limit ?? 50, 100);
    const res = await q.order('dedupe_key', { ascending: true }).limit(limit);
    const rows = asRows(res, 'findCandidates');
    const records = rows.map((r) => rowToRecord(r));
    // Load enrichment for all candidates in ONE bounded query (no N+1), each
    // matched to its own current content hash.
    const enrichments = await this.loadEnrichmentsForRows(rows);
    for (const record of records) {
      if (record.internal_id) record.enrichment = enrichments.get(record.internal_id) ?? null;
    }
    return records;
  }

  /**
   * Bounded, paginated, MEMORY-BOUNDED retrieval of all records for a
   * source+board. Yields records one page at a time via an async generator so
   * the consumer can process a large board incrementally WITHOUT accumulating
   * every job in memory. Pages through the DISTINCT canonical-ID view
   * `job_source_board_canonical` (exact source+board scoping) using TRUE
   * KEYSET pagination, and fetches the referenced jobs + their provenance in
   * bounded batches — no N+1 per-job requests, no loading the whole dataset.
   * Supports boards larger than any single page.
   *
   * Keyset cursor: pages are ordered by the unique canonical `job_id`
   * (ascending) and every page after the first filters `job_id` strictly
   * greater than the last job id yielded by the previous page (PostgREST
   * `.gt()`). Unlike OFFSET/RANGE pagination, a concurrent insert or delete
   * before the cursor cannot shift rows and cause a duplicate or skip within
   * one crawl. The cursor is the single highest canonical job id yielded; no
   * board-wide set of ids is retained, so memory stays bounded by the page
   * size.
   *
   * Concurrency policy (per-row keyset, NOT a snapshot): records inserted
   * AFTER the cursor (job_id sorts greater than the cursor) are picked up in
   * the CURRENT crawl; records inserted BEFORE the cursor are deferred to the
   * NEXT crawl. This provides keyset stability (no offset shift) but does NOT
   * provide a transactionally consistent snapshot — see the Mission012
   * architecture docs.
   */
  async *findBySourceBoard(sourceId: string, board: string): AsyncIterable<JobRecord> {
    const LINK_PAGE = 500;
    const JOB_BATCH = 100;
    // Cursor holds the single highest canonical job id yielded so far. The
    // first page (cursor === null) has no greater-than filter.
    let cursor: string | null = null;

    for (;;) {
      // Page the DISTINCT canonical-ID view `job_source_board_canonical`, which
      // collapses every canonical job to a single (source_id, board, job_id)
      // tuple at the database level. This guarantees each canonical jobs.id is
      // yielded AT MOST ONCE across the whole board, even when the same job has
      // multiple job_source_links rows (e.g. several source job ids mapping to
      // one vacancy).
      //
      // TRUE KEYSET PAGINATION: order by the unique canonical job_id ascending
      // and, for every page after the first, filter job_id strictly greater
      // than the last job id yielded (`.gt()`). The moving cursor is immune to
      // the row shifting caused by concurrent inserts/deletes before it, so no
      // canonical is yielded twice or skipped within one crawl.
      const pageQuery = this.db
        .from('job_source_board_canonical')
        .select('source_id, board, job_id')
        .eq('source_id', sourceId)
        .eq('board', board);
      const res =
        cursor === null
          ? await pageQuery.order('job_id', { ascending: true }).limit(LINK_PAGE)
          : await pageQuery
              .gt('job_id', cursor)
              .order('job_id', { ascending: true })
              .limit(LINK_PAGE);
      const rows = asRows(res, 'findBySourceBoard canonical');
      if (rows.length === 0) break;

      // The view already returns distinct canonical job ids for this page.
      const ids = rows
        .map((r) => r.job_id)
        .filter((id): id is string => typeof id === 'string');
      // No valid canonical ids means the cursor cannot advance; terminate.
      if (ids.length === 0) break;

      // Advance the keyset cursor to the highest canonical job id on this page
      // (rows are ordered ascending, so the last id is the maximum).
      cursor = ids[ids.length - 1];

      // Fetch the jobs in bounded batches, and each batch's full provenance in
      // one additional bounded query (no N+1). Yield records incrementally so
      // the consumer's working set stays bounded by the batch size.
      for (let i = 0; i < ids.length; i += JOB_BATCH) {
        const batch = ids.slice(i, i + JOB_BATCH);
        const jobsRes = await this.db.from('jobs').select('*').in('id', batch);
        const jobRows = asRows(jobsRes, 'findBySourceBoard jobs');
        const linksRes = await this.db
          .from('job_source_links')
          .select('job_id, source_id, source_job_id, board, canonical_url, original_url, first_seen_at, last_seen_at')
          .in('job_id', batch);
        const linkRows = asRows(linksRes, 'findBySourceBoard links batch');
        const byJob = new Map<string, JobRecord['provenance']>();
        for (const lr of linkRows) {
          const jid = lr.job_id as string;
          const arr = byJob.get(jid) ?? [];
          arr.push(rowToSourceLink(lr));
          byJob.set(jid, arr);
        }
        // Load enrichment for the whole batch in ONE bounded query (no N+1),
        // alongside provenance, each matched to its own current content hash.
        const enrichments = await this.loadEnrichmentsForRows(jobRows);
        for (const jr of jobRows) {
          const record = rowToRecord(jr);
          record.provenance = byJob.get(jr.id as string) ?? [];
          attachProvenance(record);
          record.enrichment = enrichments.get(jr.id as string) ?? null;
          yield record;
        }
      }

      // A short (or empty) final page means the board has been fully read.
      if (rows.length < LINK_PAGE) break;
    }
  }

  /**
   * Idempotent upsert of a full record. Persists the job row (mapped to the
   * real `jobs` columns, with lifecycle status and `active` mapping), resolves
   * the canonical `jobs.id` returned by the database, then persists provenance
   * and enrichment keyed on that REAL id. This is the general write path; the
   * lease-fenced worker batch commit uses the RPC instead.
   *
   * Fails closed: a failed jobs upsert throws and no provenance/enrichment is
   * written. A missing or invalid returned job id throws.
   */
  async upsert(record: JobRecord): Promise<JobRecord> {
    const jobRow = toJobRow(record);

    const up = await this.db
      .from('jobs')
      .upsert([jobRow], { onConflict: 'source,source_id' })
      .select('id');
    assertNoError(up, 'upsert jobs');
    const rows = asRows(up, 'upsert jobs');
    if (rows.length === 0) {
      throw new Error('upsert jobs failed: no row returned');
    }
    const jobId = requireUuid(rows[0].id, 'upsert jobs');
    record.internal_id = jobId;

    await this.upsertProvenance(record);

    if (record.enrichment) {
      const enr = await this.db
        .from('job_enrichments')
        .upsert(
          [
            {
              job_id: jobId,
              content_hash: record.enrichment.description_hash,
              model: record.enrichment.model,
              provider: record.enrichment.provider,
              degraded: record.enrichment.degraded,
              quality_ok: !record.enrichment.degraded,
              payload: {
                central_intelligence: record.enrichment.central_intelligence ?? null,
                description_presentation: record.enrichment.description_presentation ?? null,
              },
              enriched_at: record.enrichment.enriched_at,
            },
          ],
          { onConflict: 'job_id,content_hash' },
        );
      assertNoError(enr, 'upsert enrichment');
    }
    return record;
  }

  /**
   * Persist provenance links for a canonical record, keyed on the REAL
   * canonical job id. If the record does not already carry a valid job id, the
   * canonical job is resolved by (source, source_id) first. A missing or
   * invalid job id throws — a dedupe key is never used as a foreign key.
   */
  async upsertProvenance(record: JobRecord): Promise<void> {
    const jobId = await this.resolveJobId(record);

    const links = record.provenance.map((l) => ({
      job_id: jobId,
      source_id: l.source_id,
      source_job_id: l.source_job_id,
      board: boardOf(l.source_job_id),
      canonical_url: l.canonical_url,
      original_url: l.original_url,
      first_seen_at: l.first_seen_at,
      last_seen_at: l.last_seen_at,
    }));
    if (links.length > 0) {
      const res = await this.db
        .from('job_source_links')
        .upsert(links, { onConflict: 'source_id,source_job_id' });
      assertNoError(res, 'upsertProvenance');
    }
  }

  /**
   * Resolve the canonical `jobs.id` for a record. Prefers a valid
   * `record.internal_id`; otherwise looks the job up by (source, source_id).
   * Throws if no valid id can be determined — never falls back to a dedupe key.
   */
  private async resolveJobId(record: JobRecord): Promise<string> {
    if (record.internal_id && UUID_RE.test(record.internal_id)) {
      return record.internal_id;
    }
    const res = await this.db
      .from('jobs')
      .select('id')
      .eq('source', record.source_id)
      .eq('source_id', record.source_job_id)
      .limit(1)
      .maybeSingle();
    assertNoError(res, 'resolveJobId');
    if (!res || !res.data) {
      throw new Error('resolveJobId failed: canonical job not found');
    }
    const row = res.data as { id?: string };
    return requireUuid(row.id, 'resolveJobId');
  }
}

/**
 * A store wrapper that delegates reads to a base store but BUFFERS writes
 * instead of performing them. The worker uses this so the pipeline can compute
 * records (using real indexed reads) while the actual persistence is committed
 * in one lease-fenced RPC call — never a direct per-record write.
 *
 * Defined in `pipeline.ts`; re-exported here for convenience.
 */
export { CollectingRecordStore } from './pipeline';
