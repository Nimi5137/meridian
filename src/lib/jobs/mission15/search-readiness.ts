/**
 * Mission015 — Search-readiness architecture (Workstream I).
 *
 * This module defines the CLEAN boundary between ingestion and search.
 * It does NOT replace the working `search.ts` (Mission007) — it defines
 * the architecture that ingestion must satisfy for records to be
 * search-ready, and provides a query planner that the search layer can
 * consume.
 *
 * Principles:
 *   - **Clean ingestion/search boundary.** Ingestion produces canonical
 *     records; search consumes them. Search never reads raw adapter
 *     output; it reads the persisted canonical records through this
 *     boundary.
 *   - **Searchable fields.** title, employer, location, country,
 *     remote, employment, seniority, salary, skills, languages,
 *     qualifications, licenses, freshness, active.
 *   - **Keyset/cursor pagination.** Stable, cursor-based pagination
 *     (not OFFSET) so large result sets paginate consistently without
 *     skipping or duplicating rows when data changes.
 *   - **Exclusion.** Expired, removed, invalid, and legally-blocked
 *     records are excluded from search results by default.
 *
 * The existing `search.ts` (Mission007) serves the curated `jobs` table
 * via Next.js server actions. This module serves the Mission015 canonical
 * records via the `JobRepository`. They are complementary: the search
 * layer can route to either based on the data source. We do NOT replace
 * the working search without demonstrable reason.
 */

import type { CanonicalJobRecord, JobLifecycleStatus } from './job-model';
import type { JobRepository } from './persistence-boundary';
import { isLive } from './lifecycle-state';
import type { PermissionProfile } from './permissions';
import {
  isDimensionBlocked,
  areConditionsFulfilled,
  isTrustedRevocationSnapshot,
  type FulfilmentStore,
  type TrustedRevocationSnapshot,
} from './guardrails';

/** Fields a search query can target. */
export type SearchField =
  | 'title'
  | 'employer'
  | 'location'
  | 'country'
  | 'remote'
  | 'employment'
  | 'seniority'
  | 'salary'
  | 'skills'
  | 'languages'
  | 'qualifications'
  | 'licenses'
  | 'freshness'
  | 'active';

export const SEARCH_FIELDS: readonly SearchField[] = [
  'title', 'employer', 'location', 'country', 'remote', 'employment',
  'seniority', 'salary', 'skills', 'languages', 'qualifications',
  'licenses', 'freshness', 'active',
] as const;

/** A search query. */
export interface SearchQuery {
  /** Free-text query (matched against title/employer/description). */
  q: string;
  /** Field-specific filters. */
  filters: Partial<Record<SearchField, string | string[]>>;
  /** Sort field and direction. */
  sort: { field: 'posted_at' | 'title' | 'employer'; direction: 'asc' | 'desc' };
  /** Cursor for keyset pagination. */
  cursor: string | null;
  /** Max results per page. */
  pageSize: number;
}

/** A search result page. */
export interface SearchResultPage {
  results: CanonicalJobRecord[];
  /** Cursor for the next page (null if no more). */
  nextCursor: string | null;
  /** Whether there are more results. */
  hasMore: boolean;
  /** Total matched (if cheaply computable; null otherwise). */
  total: number | null;
}

/**
 * Whether a record's status is eligible for search. Expired, removed,
 * invalid, and rejected records are excluded. REINSTATED records ARE
 * eligible (they have positive evidence of being live again).
 */
export function isSearchable(record: CanonicalJobRecord): boolean {
  return isLive(record.status);
}

/**
 * Whether a record is legally-blocked from user-facing display. This is
 * PROVENANCE-AWARE: it checks the permission profile for EVERY
 * contributing source in the record's provenance, not just the
 * `listing.source_id`.
 *
 * Round 4 fix: Meridian is a COMMERCIAL product. Paid-product display
 * requires BOTH `user_facing_display` AND `commercial_use` permissions
 * for every contributing source. The `isCommercialUse` parameter now
 * defaults to `true` (fail closed for commercial use). A non-commercial
 * or internal path must EXPLICITLY pass `false` — it is not the default
 * and cannot be selected by omitting the argument.
 *
 * Rules:
 *   - If ANY contributing source has `user_facing_display` PROHIBITED or
 *     UNKNOWN, the record is NOT displayable (fail closed).
 *   - If ANY contributing source has `user_facing_display` CONDITIONAL,
 *     ALL its conditions must be fulfilled. If not, the record is NOT
 *     displayable.
 *   - For COMMERCIAL use (default true), `commercial_use` is checked
 *     the same way across ALL contributing sources. If any contributing
 *     source does not have `commercial_use` ALLOWED (or CONDITIONAL
 *     with fulfilled conditions), the record is NOT displayable.
 *   - If a contributing source has no profile, the record is NOT
 *     displayable (fail closed).
 *   - Merged data cannot bypass a restricted contributor: a record with
 *     one provider allowing display but prohibiting commercial use is
 *     NOT displayable in the commercial path.
 *   - `revocationBySource` maps providerId → TrustedRevocationSnapshot,
 *     used to block display when a dimension is revoked for a source.
 *   - Round 8: `revocationBySource` is REQUIRED. Each entry must be a
 *     trusted snapshot from `loadTrustedRevocation()`. An ordinary
 *     caller-created `RevocationState` is NOT accepted — the runtime
 *     brand check fails closed. A missing revocation source is NOT
 *     proof that nothing has been revoked. When revocation state
 *     cannot be verified for a contributing source, the record is NOT
 *     displayable (fail closed).
 *
 * A record must satisfy ALL contributing sources to be displayable.
 * A single permitted source does NOT make a record displayable if
 * another contributing source is restricted.
 *
 * `fulfilmentBySource` maps providerId → FulfilmentStore, used to
 * verify CONDITIONAL fulfilment per source. If a CONDITIONAL source
 * has no fulfilment entry, the condition is treated as unfulfilled
 * (fail closed).
 */
export function isLegallyDisplayable(
  record: CanonicalJobRecord,
  permissionBySource: Map<string, PermissionProfile>,
  isCommercialUse = true,
  fulfilmentBySource?: Map<string, FulfilmentStore>,
  fulfilmentActivity = 'display',
  revocationBySource?: Map<string, TrustedRevocationSnapshot>,
): boolean {
  // Collect ALL contributing source IDs from provenance. The primary
  // source (listing.source_id) is included; provenance links for merged
  // representations are also contributing sources.
  const contributingSources = new Set<string>();
  if (record.listing.source_id) {
    contributingSources.add(record.listing.source_id);
  }
  for (const link of record.provenance) {
    if (link.source_id) {
      contributingSources.add(link.source_id);
    }
  }

  for (const sourceId of contributingSources) {
    const profile = permissionBySource.get(sourceId);
    if (!profile) return false; // no profile for any source = fail closed

    // Round 8: Revocation state is REQUIRED for display and must be a
    // trusted snapshot. If revocationBySource is not provided, or a
    // source has no trusted revocation state, the record is NOT
    // displayable (fail closed). An ordinary caller-created
    // RevocationState is NOT accepted — the runtime brand check fails.
    if (!revocationBySource) return false;
    const revState = revocationBySource.get(sourceId);
    if (!revState || !isTrustedRevocationSnapshot(revState)) return false;

    // Check revocation for this source.
    if (revState.revokedDimensions.has('user_facing_display')) {
      return false;
    }
    if (isCommercialUse && revState.revokedDimensions.has('commercial_use')) {
      return false;
    }

    // Check user_facing_display.
    const ufsGrant = profile.grants.user_facing_display;
    if (!ufsGrant) return false;
    if (ufsGrant.status === 'PROHIBITED' || ufsGrant.status === 'UNKNOWN') {
      return false;
    }
    if (ufsGrant.status === 'CONDITIONAL') {
      if (!fulfilmentBySource) return false;
      const store = fulfilmentBySource.get(sourceId);
      if (!store) return false;
      const check = areConditionsFulfilled(
        store, sourceId, 'user_facing_display', ufsGrant.conditions, fulfilmentActivity,
      );
      if (!check.fulfilled) return false;
    }

    // Check commercial_use. Meridian is a commercial product: paid-product
    // display requires commercial_use for EVERY contributing source.
    // Non-commercial/internal path must explicitly pass isCommercialUse=false.
    if (isCommercialUse) {
      const cuGrant = profile.grants.commercial_use;
      if (!cuGrant) return false;
      if (cuGrant.status === 'PROHIBITED' || cuGrant.status === 'UNKNOWN') {
        return false;
      }
      if (cuGrant.status === 'CONDITIONAL') {
        if (!fulfilmentBySource) return false;
        const store = fulfilmentBySource.get(sourceId);
        if (!store) return false;
        const check = areConditionsFulfilled(
          store, sourceId, 'commercial_use', cuGrant.conditions, fulfilmentActivity,
        );
        if (!check.fulfilled) return false;
      }
    }
  }

  return true;
}

/**
 * Returns the set of source IDs that contribute to a record. Useful
 * for debugging and diagnostics.
 */
export function contributingSources(record: CanonicalJobRecord): Set<string> {
  const sources = new Set<string>();
  if (record.listing.source_id) {
    sources.add(record.listing.source_id);
  }
  for (const link of record.provenance) {
    if (link.source_id) {
      sources.add(link.source_id);
    }
  }
  return sources;
}

/**
 * Default permission-by-source map for search. In production, this is
 * built from the provider registry. In tests, it is injected.
 */
export function buildPermissionMap(
  profiles: PermissionProfile[],
): Map<string, PermissionProfile> {
  return new Map(profiles.map((p) => [p.providerId, p]));
}

/**
 * Filter a set of records for search eligibility: must be live AND
 * legally displayable. For commercial use (default, paying customers),
 * the `commercial_use` dimension is checked for every contributing
 * source. Returns the filtered set.
 *
 * `fulfilmentBySource` is optional; when provided, CONDITIONAL
 * permissions are verified against it (fail closed if missing).
 * `revocationBySource` is optional; when provided, each entry must be
 * a trusted snapshot from `loadTrustedRevocation()`. Ordinary
 * caller-created RevocationState objects are rejected (fail closed).
 */
export function filterSearchable(
  records: CanonicalJobRecord[],
  permissionBySource: Map<string, PermissionProfile>,
  isCommercialUse = true,
  fulfilmentBySource?: Map<string, FulfilmentStore>,
  fulfilmentActivity = 'display',
  revocationBySource?: Map<string, TrustedRevocationSnapshot>,
): CanonicalJobRecord[] {
  return records.filter(
    (r) => isSearchable(r) && isLegallyDisplayable(r, permissionBySource, isCommercialUse, fulfilmentBySource, fulfilmentActivity, revocationBySource),
  );
}

/**
 * Encode a cursor for keyset pagination. The cursor encodes the sort
 * field value and the record's dedupe_key (for stable tie-breaking) as
 * a JSON object, then base64url-encodes it. JSON avoids separator
 * collisions (e.g. colons in ISO dates). Deterministic and URL-safe.
 */
export function encodeCursor(
  sortField: string,
  sortValue: string,
  dedupeKey: string,
): string {
  const payload = JSON.stringify({ sortField, sortValue, dedupeKey });
  return Buffer.from(payload, 'utf-8').toString('base64url');
}

/**
 * Decode a cursor. Returns null for invalid cursors (fail closed —
 * an invalid cursor yields no results rather than a full scan).
 */
export function decodeCursor(cursor: string): {
  sortField: string;
  sortValue: string;
  dedupeKey: string;
} | null {
  try {
    const decoded = Buffer.from(cursor, 'base64url').toString('utf-8');
    const obj = JSON.parse(decoded);
    if (
      !obj ||
      typeof obj.sortField !== 'string' ||
      typeof obj.sortValue !== 'string' ||
      typeof obj.dedupeKey !== 'string'
    ) {
      return null;
    }
    return { sortField: obj.sortField, sortValue: obj.sortValue, dedupeKey: obj.dedupeKey };
  } catch {
    return null;
  }
}

/**
 * Apply a search query to an in-memory set of records. This is the
 * reference implementation of the search boundary. In production, the
 * search layer would push these filters down to the database (Postgres
 * full-text + GIN indexes). The in-memory version is used for tests
 * and as the canonical definition of the query semantics.
 *
 * Uses keyset pagination: records are sorted by the sort field, then
 * the cursor position is found, then `pageSize` records are returned
 * after that position.
 */
export function searchRecords(
  records: CanonicalJobRecord[],
  query: SearchQuery,
  permissionBySource: Map<string, PermissionProfile>,
  isCommercialUse = true,
  fulfilmentBySource?: Map<string, FulfilmentStore>,
  fulfilmentActivity = 'display',
  revocationBySource?: Map<string, TrustedRevocationSnapshot>,
): SearchResultPage {
  // 1. Filter to searchable + legally displayable (+ commercial_use if applicable).
  const eligible = filterSearchable(records, permissionBySource, isCommercialUse, fulfilmentBySource, fulfilmentActivity, revocationBySource);

  // 2. Apply field filters.
  let filtered = eligible;
  const f = query.filters;
  if (f.country) {
    const countries = Array.isArray(f.country) ? f.country : [f.country];
    filtered = filtered.filter((r) => r.listing.location?.country && countries.includes(r.listing.location.country));
  }
  if (f.employment) {
    const types = Array.isArray(f.employment) ? f.employment : [f.employment];
    filtered = filtered.filter((r) => r.listing.employment_type && types.includes(r.listing.employment_type));
  }
  if (f.seniority) {
    const levels = Array.isArray(f.seniority) ? f.seniority : [f.seniority];
    filtered = filtered.filter((r) => r.listing.seniority && levels.includes(r.listing.seniority));
  }
  if (f.remote) {
    const remote = f.remote === 'true' || (Array.isArray(f.remote) && f.remote.includes('true'));
    filtered = filtered.filter((r) => r.listing.location?.remote_eligible === remote);
  }
  if (f.skills) {
    const skills = Array.isArray(f.skills) ? f.skills : [f.skills];
    filtered = filtered.filter((r) =>
      r.listing.skills.some((s) => skills.some((q) => s.toLowerCase().includes(q.toLowerCase()))),
    );
  }

  // 3. Free-text query against title/employer.
  if (query.q.trim()) {
    const q = query.q.trim().toLowerCase();
    filtered = filtered.filter(
      (r) =>
        r.listing.title_normalized?.includes(q) ||
        r.listing.employer_name?.toLowerCase().includes(q),
    );
  }

  // 4. Sort by the sort field.
  const dir = query.sort.direction === 'asc' ? 1 : -1;
  const sortField = query.sort.field;
  filtered = [...filtered].sort((a, b) => {
    const av = sortField === 'posted_at' ? (a.listing.posted_at ?? '') : (a.listing.title_normalized ?? a.listing.employer_name ?? '');
    const bv = sortField === 'posted_at' ? (b.listing.posted_at ?? '') : (b.listing.title_normalized ?? b.listing.employer_name ?? '');
    if (av < bv) return -1 * dir;
    if (av > bv) return 1 * dir;
    // Tie-break by dedupe_key for stable ordering.
    return a.dedupe_key < b.dedupe_key ? -1 : a.dedupe_key > b.dedupe_key ? 1 : 0;
  });

  // 5. Keyset pagination: find the cursor position.
  let startIndex = 0;
  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (decoded) {
      // Find the first record AFTER the cursor position (in sort order).
      startIndex = filtered.findIndex(
        (r) => r.dedupe_key === decoded.dedupeKey,
      );
      if (startIndex >= 0) startIndex += 1; // resume AFTER the cursor record
    }
    // Invalid cursor → fail closed: return no results.
    if (query.cursor && !decoded) {
      return { results: [], nextCursor: null, hasMore: false, total: 0 };
    }
  }

  // 6. Take the page.
  const page = filtered.slice(startIndex, startIndex + query.pageSize);
  const hasMore = startIndex + query.pageSize < filtered.length;
  const last = page[page.length - 1];
  const nextCursor = hasMore && last
    ? encodeCursor(sortField, sortField === 'posted_at' ? (last.listing.posted_at ?? '') : (last.listing.title_normalized ?? last.listing.employer_name ?? ''), last.dedupe_key)
    : null;

  return {
    results: page,
    nextCursor,
    hasMore,
    total: filtered.length,
  };
}

/**
 * The search-readiness boundary: a thin wrapper that loads records from
 * the repository and applies the search query. This is the interface
 * the search layer consumes. In production, the underlying repository
 * would be a Supabase-backed store with proper indexes; the query
 * semantics are identical.
 */
export class SearchReadinessBoundary {
  constructor(
    private readonly repository: JobRepository,
    private readonly permissionBySource: Map<string, PermissionProfile>,
    private readonly isCommercialUse = true,
    private readonly fulfilmentBySource?: Map<string, FulfilmentStore>,
    private readonly revocationBySource?: Map<string, TrustedRevocationSnapshot>,
  ) {}

  /**
   * Search the persisted canonical records. Loads all records (in
   * production, this would be a paginated DB query with pushed-down
   * filters). Returns a keyset-paginated result page.
   *
   * By default (isCommercialUse=true), records from providers without
   * `commercial_use` permission are excluded. A non-commercial or
   * internal path must explicitly pass `isCommercialUse=false`.
   * When `fulfilmentBySource` is provided, CONDITIONAL permissions are
   * verified against it (fail closed if missing). When
   * `revocationBySource` is provided, revoked dimensions block display.
   */
  async search(query: SearchQuery): Promise<SearchResultPage> {
    const all = await this.loadAll();
    return searchRecords(
      all, query, this.permissionBySource, this.isCommercialUse,
      this.fulfilmentBySource, undefined, this.revocationBySource,
    );
  }

  /**
   * Load all records from the repository. In production, this would be
   * a server-side paginated query; the in-memory version loads all for
   * testability. The boundary is the same.
   */
  private async loadAll(): Promise<CanonicalJobRecord[]> {
    // The InMemoryJobRepository exposes all(); a Supabase-backed
    // implementation would paginate. The search semantics are identical.
    const repo = this.repository as JobRepository & {
      all?: () => CanonicalJobRecord[] | Promise<CanonicalJobRecord[]>;
    };
    if (typeof repo.all === 'function') {
      return await repo.all();
    }
    // Fallback: count by status and reconstruct is not possible without
    // a listing method; in production, the repository would provide a
    // search/list method. This branch is a defensive no-op.
    return [];
  }
}

/**
 * Statuses excluded from search by default.
 */
export const EXCLUDED_FROM_SEARCH: ReadonlySet<JobLifecycleStatus> = new Set([
  'EXPIRED',
  'REMOVED',
  'REJECTED_INVALID',
]);

/**
 * Whether deep-linking to a provider's original listing page is
 * permitted. This checks the `deep_linking` dimension INDEPENDENTLY
 * of `application_facilitation`: a provider may allow deep-linking
 * without allowing application facilitation, and vice versa.
 *
 * Fail-closed: UNKNOWN or PROHIBITED blocks.
 */
export function canDeepLink(
  record: CanonicalJobRecord,
  permissionBySource: Map<string, PermissionProfile>,
): boolean {
  const profile = permissionBySource.get(record.listing.source_id);
  if (!profile) return false; // no profile = fail closed
  return !isDimensionBlocked(profile, 'deep_linking');
}

/**
 * Whether application facilitation (link-out / apply flows) to a
 * provider's listing is permitted. Checks the
 * `application_facilitation` dimension INDEPENDENTLY of
 * `deep_linking`.
 *
 * Fail-closed: UNKNOWN or PROHIBITED blocks.
 */
export function canFacilitateApplication(
  record: CanonicalJobRecord,
  permissionBySource: Map<string, PermissionProfile>,
): boolean {
  const profile = permissionBySource.get(record.listing.source_id);
  if (!profile) return false; // no profile = fail closed
  return !isDimensionBlocked(profile, 'application_facilitation');
}

/**
 * Whether AI enrichment is permitted for a provider's records. Checks
 * the `ai_processing` dimension. Fail-closed.
 */
export function canAiProcess(
  record: CanonicalJobRecord,
  permissionBySource: Map<string, PermissionProfile>,
): boolean {
  const profile = permissionBySource.get(record.listing.source_id);
  if (!profile) return false; // no profile = fail closed
  return !isDimensionBlocked(profile, 'ai_processing');
}

/**
 * Whether derived data (aggregations, embeddings, analytics) can be
 * created from a provider's records. Checks the `derived_data`
 * dimension. Fail-closed.
 */
export function canDeriveData(
  record: CanonicalJobRecord,
  permissionBySource: Map<string, PermissionProfile>,
): boolean {
  const profile = permissionBySource.get(record.listing.source_id);
  if (!profile) return false; // no profile = fail closed
  return !isDimensionBlocked(profile, 'derived_data');
}

/**
 * Whether redistribution of a provider's records to third parties is
 * permitted. Checks the `redistribution` dimension. Fail-closed.
 */
export function canRedistribute(
  record: CanonicalJobRecord,
  permissionBySource: Map<string, PermissionProfile>,
): boolean {
  const profile = permissionBySource.get(record.listing.source_id);
  if (!profile) return false; // no profile = fail closed
  return !isDimensionBlocked(profile, 'redistribution');
}
