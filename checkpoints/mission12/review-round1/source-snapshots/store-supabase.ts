/**
 * Mission012 — production Supabase-backed `RecordStore`.
 *
 * Implements the `RecordStore` contract against Meridian's job database using
 * the proposed Mission012 schema (lifecycle columns, `job_source_links`
 * provenance, `job_enrichments`, and the relevant indexes). It is written
 * against the proposed schema and exercised with mock clients; it is NOT
 * applied to the hosted database in this environment.
 *
 * Reads use indexed, bounded queries (no full-table scans). Writes are
 * idempotent upserts keyed on the composite ingestion identity. Lifecycle
 * status maps to the existing `active` search contract: CLOSED, EXPIRED, and
 * REJECTED vacancies are never presented as active.
 *
 * For the lease-fenced worker batch commit, the worker uses a
 * `CollectingRecordStore` (reads from this store, buffers writes) and commits
 * the batch through the extended `commit_ingestion_batch` RPC — never a direct
 * per-record write that would bypass lease fencing.
 */

import type { JobRecord, RecordStore, CandidateQuery } from './pipeline';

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

export interface QueryBuilder {
  select(columns: string): Filterable;
  insert(values: unknown): WriteBuilder;
  update(values: unknown): Filterable;
  upsert(values: unknown, options?: { onConflict?: string }): PromiseLike<RowResult>;
  eq(column: string, value: unknown): Filterable;
  order(column: string, options?: { ascending?: boolean }): Filterable;
  limit(count: number): Filterable;
  range(from: number, to: number): Filterable;
  maybeSingle(): PromiseLike<RowResult | null>;
  single(): PromiseLike<RowResult>;
}

export interface Filterable {
  eq(column: string, value: unknown): Filterable;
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

const CLOSED_STATUSES = new Set(['CLOSED', 'EXPIRED', 'REJECTED', 'SOURCE_UNAVAILABLE']);

/** Map a lifecycle status to the existing `active` search flag. */
export function statusToActive(status: JobRecord['status']): boolean {
  return !CLOSED_STATUSES.has(status);
}

/** Split a composite ingestion key back into (source_id, source_job_id). */
function splitKey(key: string): { source_id: string; source_job_id: string } {
  const idx = key.indexOf('::');
  return {
    source_id: key.slice(0, idx),
    source_job_id: key.slice(idx + 2),
  };
}

/** Convert a stored row (proposed schema) into a JobRecord. */
function rowToRecord(row: Record<string, unknown>): JobRecord {
  return {
    internal_id: (row.id as string) ?? null,
    source_id: row.source_id as string,
    source_job_id: (row.source_job_id as string) ?? '',
    canonical_url: (row.canonical_url as string) ?? '',
    original_url: (row.original_url as string) ?? '',
    employer_name: (row.employer_name as string) ?? '',
    employer_id: (row.employer_id as string) ?? null,
    first_discovered_at: (row.first_discovered_at as string) ?? '',
    title_original: (row.title_original as string) ?? '',
    title_normalized: (row.title_normalized as string) ?? '',
    occupation: (row.occupation as string) ?? null,
    seniority: (row.seniority as JobRecord['seniority']) ?? 'unknown',
    department: (row.department as string) ?? null,
    location: (row.location as JobRecord['location']) ?? { country: null, region: null, city: null, postal: null, remote_eligibility: null, workplace_arrangement: 'unknown', location_text: null },
    employment_type: (row.employment_type as JobRecord['employment_type']) ?? 'unknown',
    contract_duration: (row.contract_duration as string) ?? null,
    working_hours: (row.working_hours as string) ?? null,
    compensation: (row.compensation as JobRecord['compensation']) ?? { currency: null, period: 'unknown', min: null, max: null, frequency: null },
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
    description_clean: (row.description_clean as string) ?? '',
    posted_at: (row.posted_at as string) ?? null,
    discovered_at: (row.discovered_at as string) ?? '',
    last_fetched_at: (row.last_fetched_at as string) ?? null,
    last_verified_at: (row.last_verified_at as string) ?? null,
    last_changed_at: (row.last_changed_at as string) ?? null,
    next_verification_at: (row.next_verification_at as string) ?? null,
    source_confidence: (row.source_confidence as number) ?? 1,
    source_updated_at: (row.source_updated_at as string) ?? null,
    status: row.status as JobRecord['status'],
    miss_count: (row.miss_count as number) ?? 0,
    outage_count: (row.outage_count as number) ?? 0,
    closure_evidence: (row.closure_evidence as string) ?? null,
    change_count: (row.change_count as number) ?? 0,
    provenance: (row.provenance as JobRecord['provenance']) ?? [],
    dedupe_key: (row.dedupe_key as string) ?? '',
    enrichment: (row.enrichment as JobRecord['enrichment']) ?? null,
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
    if (res?.error || !res?.data) return null;
    const jobId = (res.data as { job_id: string }).job_id;
    return this.fetchJob(jobId);
  }

  async getByCanonicalUrl(url: string): Promise<JobRecord | null> {
    const res = await this.db
      .from('jobs')
      .select('*')
      .eq('canonical_url', url)
      .limit(1)
      .maybeSingle();
    if (res?.error || !res?.data) return null;
    return rowToRecord(res.data as Record<string, unknown>);
  }

  private async fetchJob(jobId: string): Promise<JobRecord | null> {
    const res = await this.db.from('jobs').select('*').eq('id', jobId).maybeSingle();
    if (res?.error || !res?.data) return null;
    return rowToRecord(res.data as Record<string, unknown>);
  }

  /**
   * Indexed, bounded multi-signal candidate lookup. Filters by employer,
   * title, and country, with a hard limit — never a full-table scan.
   */
  async findCandidates(query: CandidateQuery): Promise<JobRecord[]> {
    let q = this.db.from('jobs').select('*');
    if (query.employerName) q = q.eq('employer_name', query.employerName);
    if (query.title) q = q.eq('title_normalized', query.title);
    if (query.country) q = q.eq('location->>country', query.country);
    const limit = Math.min(query.limit ?? 50, 100);
    const res = await q.eq('status', 'ACTIVE_UNVERIFIED').limit(limit);
    const rows = await resolveRows(res);
    return rows.map((r) => rowToRecord(r));
  }

  async findBySourceBoard(sourceId: string, board: string): Promise<JobRecord[]> {
    const prefix = `${board}:`;
    const res = await this.db
      .from('job_source_links')
      .select('job_id')
      .eq('source_id', sourceId)
      .order('source_job_id')
      .limit(10_000);
    const rows = await resolveRows(res);
    const jobIds = rows
      .map((r) => {
        const row = r as { source_job_id?: string; job_id?: string };
        return row.source_job_id?.startsWith(prefix) ? row.job_id : null;
      })
      .filter((id): id is string => typeof id === 'string');
    if (jobIds.length === 0) return [];
    const out: JobRecord[] = [];
    for (const id of jobIds) {
      const rec = await this.fetchJob(id);
      if (rec) out.push(rec);
    }
    return out;
  }

  /**
   * Idempotent upsert of a full record. Persists the job row (with lifecycle
   * status and `active` mapping), provenance links, and enrichment. This is
   * the general write path; the lease-fenced worker batch commit uses the
   * RPC instead.
   */
  async upsert(record: JobRecord): Promise<JobRecord> {
    const jobRow = {
      source_id: record.source_id,
      source_job_id: record.source_job_id,
      canonical_url: record.canonical_url,
      original_url: record.original_url,
      employer_name: record.employer_name,
      employer_id: record.employer_id,
      first_discovered_at: record.first_discovered_at,
      title_original: record.title_original,
      title_normalized: record.title_normalized,
      occupation: record.occupation,
      seniority: record.seniority,
      department: record.department,
      location: record.location,
      employment_type: record.employment_type,
      contract_duration: record.contract_duration,
      working_hours: record.working_hours,
      compensation: record.compensation,
      benefits: record.benefits,
      skills: record.skills,
      required_experience: record.required_experience,
      education: record.education,
      certifications: record.certifications,
      licenses: record.licenses,
      languages: record.languages,
      other_requirements: record.other_requirements,
      preferred_qualifications: record.preferred_qualifications,
      description_original: record.description_original,
      description_clean: record.description_clean,
      posted_at: record.posted_at,
      discovered_at: record.discovered_at,
      last_fetched_at: record.last_fetched_at,
      last_verified_at: record.last_verified_at,
      last_changed_at: record.last_changed_at,
      next_verification_at: record.next_verification_at,
      source_confidence: record.source_confidence,
      source_updated_at: record.source_updated_at,
      status: record.status,
      miss_count: record.miss_count,
      outage_count: record.outage_count,
      closure_evidence: record.closure_evidence,
      change_count: record.change_count,
      dedupe_key: record.dedupe_key,
      active: statusToActive(record.status),
    };
    await this.db
      .from('jobs')
      .upsert([jobRow], { onConflict: 'source_id,source_job_id' });

    await this.upsertProvenance(record);

    if (record.enrichment) {
      await this.db
        .from('job_enrichments')
        .upsert(
          [
            {
              job_id: record.internal_id ?? record.dedupe_key,
              content_hash: record.enrichment.description_hash,
              model: record.enrichment.model,
              provider: record.enrichment.provider,
              degraded: record.enrichment.degraded,
              quality_ok: !record.enrichment.degraded,
              payload: record,
              enriched_at: record.enrichment.enriched_at,
            },
          ],
          { onConflict: 'job_id,content_hash' },
        );
    }
    return record;
  }

  async upsertProvenance(record: JobRecord): Promise<void> {
    const links = record.provenance.map((l) => ({
      job_id: record.internal_id ?? record.dedupe_key,
      source_id: l.source_id,
      source_job_id: l.source_job_id,
      canonical_url: l.canonical_url,
      original_url: l.original_url,
      first_seen_at: l.first_seen_at,
      last_seen_at: l.last_seen_at,
    }));
    if (links.length > 0) {
      await this.db
        .from('job_source_links')
        .upsert(links, { onConflict: 'source_id,source_job_id' });
    }
  }
}

/**
 * Resolve a query-builder result into a row array. The real Supabase builder
 * is thenable; the mock returns a real promise. Cast to PromiseLike so both
 * shapes resolve uniformly.
 */
async function resolveRows(qb: unknown): Promise<Record<string, unknown>[]> {
  const res = await (qb as PromiseLike<RowResult>);
  if (res.error) return [];
  return Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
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
