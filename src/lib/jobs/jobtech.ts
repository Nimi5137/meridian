/**
 * Mission012 Phase 3 — Sweden JobTech / Platsbanken adapter.
 *
 * Implements the official JobTech JobSearch API (Arbetsförmedlingen's public
 * employment-service platform), the API that backs the Platsbanken job board.
 *
 * Official contract (verified 2026-12-06, https://www.jobtechdev.se/en/docs/apis/jobsearch/):
 *   - Base:  https://jobsearch.api.jobtechdev.se
 *   - Endpoint: GET /search  (active advertisements)
 *   - Authentication: none required for the public search endpoint (the dataset
 *     is published under CC0 1.0; an API key registration exists but is not
 *     required for the public search API).
 *   - Pagination: offset/limit; limit max 100; the offset ceiling is 2000
 *     (offset=2000 still returns rows, offset beyond that returns none).
 *   - Sort: pubdate-desc for newest-first incremental crawls.
 *   - Response: { hits: [...], total: { value: N } }.
 *
 * The adapter never invents fields: missing values stay missing. An
 * incomplete page sequence (offset ceiling, record cap, page-limit) is reported
 * explicitly through `fetchDetailed` as a partial result, never silently
 * truncated and reported as a complete import.
 */

import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import { BlockedSourceError } from './blocked-source';
import { ProviderHttpError, buildUrl, readBoundedJson, requestJson } from './provider-http';
import type { RawListing } from './normalize';

export const JOBTECH_BASE_URL = 'https://jobsearch.api.jobtechdev.se';
const JOBTECH_PAGE_LIMIT = 100;
/** The provider's offset ceiling: paging beyond this yields no further rows. */
const JOBTECH_MAX_OFFSET = 2000;

/**
 * Production defaults keep one JobTech crawl comfortably inside the
 * ingestion-task's 15-minute lease, even when provider requests need retries.
 * A 12-page cap permits more than the default 1,000 mapped records when
 * malformed results are skipped, while the 15-second / two-attempt request
 * budget bounds worst-case network time to about six minutes.
 */
export const JOBTECH_ADAPTER_DEFAULTS = {
  maxPages: 12,
  maxRecords: 1_000,
  timeoutMs: 15_000,
  requestDelayMs: 100,
  maxAttempts: 2,
  backoffMs: 500,
  maxResponseBytes: 8 * 1024 * 1024,
} as const;

/** Query filters encoded in an operator-managed JobTech board identifier. */
export interface JobtechBoardFilters {
  /** Free-text query used by legacy/custom board names. */
  query?: string;
  region?: string;
  municipality?: string;
  occupationField?: string;
}

/**
 * Resolve a board identifier to one JobTech search partition.
 *
 * Supported geographic/taxonomy forms:
 * - `all`: no query filter (the existing broad search).
 * - `region__<id>`: one region/län taxonomy id.
 * - `municipality__<id>`: one municipality taxonomy id.
 * - `occupation_field__<id>`: one occupation-field taxonomy id.
 *
 * Other board names keep their legacy meaning as a free-text query. Values
 * are deliberately opaque bounded identifiers: the adapter never guesses or
 * translates taxonomy labels into provider IDs.
 */
export function parseJobtechBoardFilters(board: string): JobtechBoardFilters {
  if (board === 'all') return {};

  const partitions: Array<{
    prefix: string;
    field: 'region' | 'municipality' | 'occupationField';
  }> = [
    { prefix: 'region__', field: 'region' },
    { prefix: 'municipality__', field: 'municipality' },
    { prefix: 'occupation_field__', field: 'occupationField' },
  ];

  for (const partition of partitions) {
    if (!board.startsWith(partition.prefix)) continue;
    const value = board.slice(partition.prefix.length);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(value)) {
      throw new Error(`Invalid JobTech ${partition.field} partition identifier`);
    }
    return { [partition.field]: value };
  }

  return { query: board };
}

export interface JobtechAdapterOptions {
  /** Free-text search query. Defaults to the registry board value. */
  query?: string;
  /** Employer filter (name or organisation number). Defaults to the company. */
  employer?: string;
  /** Publication date lower bound (inclusive), e.g. "2026-12-01T00:00:00". */
  publishedAfter?: string;
  /** Publication date upper bound (inclusive). */
  publishedBefore?: string;
  /** Region (län) taxonomy id or name. */
  region?: string;
  /** Municipality taxonomy id or name. */
  municipality?: string;
  /** Occupation field taxonomy id (e.g. Data/IT). */
  occupationField?: string;
  /** Max pages to read. Default 12 to fit the ingestion lease. */
  maxPages?: number;
  /** Max records to collect. Default 1000. */
  maxRecords?: number;
  /** Request timeout in ms. Default 15s. */
  timeoutMs?: number;
  /** Polite delay between page requests in ms. Default 100ms. */
  requestDelayMs?: number;
  /** Max HTTP attempts (including the first). Default 2. */
  maxAttempts?: number;
  /** Base backoff in ms between attempts. Default 500. */
  backoffMs?: number;
  /** Hard cap on response body bytes read. Default 8 MiB. */
  maxResponseBytes?: number;
}

/** Map JobTech employment-type codes to the normalized vocabulary. */
function mapEmploymentType(value: unknown): string | undefined {
  const concept = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
  const label = typeof value === 'string'
    ? value
    : firstString(concept?.label ?? concept?.name ?? concept?.value);
  if (!label) return undefined;
  const key = label.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const map: Record<string, string> = {
    permanent: 'full_time',
    tillsvidare: 'full_time',
    fixed_term: 'contract',
    temporary: 'temporary',
    substitute: 'temporary',
    vikariat: 'temporary',
    on_demand: 'contract',
    seasonal: 'temporary',
    heltid: 'full_time',
    deltid: 'part_time',
  };
  return map[key];
}

function firstString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

function locationFromWorkplace(workplace: unknown): Record<string, unknown> {
  if (Array.isArray(workplace)) return locationFromWorkplace(workplace[0]);
  if (!workplace || typeof workplace !== 'object') return {};
  const w = workplace as Record<string, unknown>;
  return {
    country: firstString(w.country ?? w.countryCode ?? w.country_code),
    region: firstString(w.region ?? w.regionCode ?? w.region_code ?? w.county),
    city: firstString(w.city ?? w.municipality ?? w.town),
    postal_code: firstString(w.postalCode ?? w.postcode ?? w.postal_code),
    original: firstString(w.street ?? w.address ?? w.full_address),
  };
}

export function mapJobtechHit(hit: unknown, sourceId = 'jobtech', verifiedAt?: string): RawListing | null {
  if (!hit || typeof hit !== 'object' || Array.isArray(hit)) return null;
  const h = hit as Record<string, unknown>;
  const id = firstString(h.id ?? h.ad_id ?? h.adId);
  if (!id) return null;
  const title = firstString(h.headline ?? h.title);
  if (!title) return null;

  const employer = h.employer && typeof h.employer === 'object' ? (h.employer as Record<string, unknown>) : {};
  const description =
    h.description && typeof h.description === 'object'
      ? firstString((h.description as Record<string, unknown>).text)
      : firstString(h.description);

  const location = locationFromWorkplace(
    h.workplace_address ?? h.workplace_addresses ?? h.workplace ?? h.location,
  );
  // Preserve the source location text even when structured fields are absent.
  if (!location.original) {
    const text = firstString(h.workplace_address_text ?? h.location_text ?? h.municipality);
    if (text) location.original = text;
  }

  const raw: RawListing = {
    // Bare provider id: normalizeListing prefixes the board itself when
    // building source_job_id (`${board}:${id}`).
    id,
    // The public Platsbanken ad page is the canonical user-facing source link.
    // Keep the employer's actual application URL separately as source metadata.
    url: firstString(h.webpage_url) ?? firstString(h.url) ?? firstString(h.application_url) ??
      (h.application_details && typeof h.application_details === 'object'
        ? firstString((h.application_details as Record<string, unknown>).url)
        : undefined),
    title,
    company: firstString(employer.name) ?? '',
    location,
    description: description ?? '',
    postedAt: firstString(h.publication_date ?? h.published_at ?? h.publishedAt),
    // JobSearch /search returns currently published ads; the successful fetch
    // is the verification event. Preserve provider modification time separately.
    last_verified_at: verifiedAt,
    updatedAt: firstString(h.last_modified ?? h.updated_at ?? h.updatedAt),
    source_id: sourceId,
  };
  // Preserve source-specific identifiers and metadata without inventing values.
  const meta: Record<string, unknown> = {};
  const applicationDetails = h.application_details && typeof h.application_details === 'object'
    ? h.application_details as Record<string, unknown>
    : {};
  const applicationUrl = firstString(applicationDetails.url ?? applicationDetails.application_url);
  if (applicationUrl) meta.application_url = applicationUrl;
  const orgNumber = firstString(employer.organization_number ?? employer.organisation_number ?? employer.orgnr);
  if (orgNumber) meta.employer_org_number = orgNumber;
  const occupation = h.occupation && typeof h.occupation === 'object' ? (h.occupation as Record<string, unknown>) : {};
  const occupationName = firstString(occupation.name ?? h.occupation_name);
  if (occupationName) meta.occupation = occupationName;
  const occupationField = firstString(h.occupation_field ?? (occupation as Record<string, unknown>).field);
  if (occupationField) meta.occupation_field = occupationField;
  const deadline = firstString(h.application_deadline ?? h.deadline);
  if (deadline) meta.application_deadline = deadline;
  const language = firstString(h.language ?? h.language_code);
  if (language) meta.language = language;
  const workingHours = firstString(h.working_hours ?? h.workingHours);
  if (workingHours) meta.working_hours = workingHours;
  const employmentType = mapEmploymentType(h.employment_type ?? h.employmentType ?? h.type);
  if (employmentType) raw.employmentType = employmentType;
  if (workingHours) raw.workingHours = workingHours;
  if (meta.language) raw.language = meta.language;
  if (Object.keys(meta).length > 0) raw.source_meta = meta;
  return raw;
}

/**
 * Create a JobTech JobSearch adapter. The transport and environment are
 * injected per fetch (via `FetchContext`), so the adapter is fully testable
 * with mocked responses and no network access.
 */
export function createJobtechAdapter(options: JobtechAdapterOptions = {}): SourceAdapter {
  const maxPages = Math.max(1, Math.min(options.maxPages ?? JOBTECH_ADAPTER_DEFAULTS.maxPages, 100));
  const maxRecords = Math.max(1, Math.min(options.maxRecords ?? JOBTECH_ADAPTER_DEFAULTS.maxRecords, 10_000));
  const timeoutMs = options.timeoutMs ?? JOBTECH_ADAPTER_DEFAULTS.timeoutMs;
  const requestDelayMs = options.requestDelayMs ?? JOBTECH_ADAPTER_DEFAULTS.requestDelayMs;

  const sleep = (ms: number): Promise<void> =>
    ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const transport = ctx.transport ?? fetch;
    const boardFilters = parseJobtechBoardFilters(ctx.board);
    const query = options.query ?? boardFilters.query;
    // In the global provider registry, ctx.company identifies the source, not
    // an employer filter. Employer filtering is explicit via adapter options.
    // Explicit adapter configuration takes precedence over board-encoded
    // partitions, which makes the adapter composable in controlled tests.
    const employer = options.employer;
    const region = options.region ?? boardFilters.region;
    const municipality = options.municipality ?? boardFilters.municipality;
    const occupationField = options.occupationField ?? boardFilters.occupationField;

    const listings: RawListing[] = [];
    const verifiedAt = new Date().toISOString();
    const seen = new Set<string>();
    let skipped = 0;
    let pages = 0;
    let total: number | null = null;
    let offset = 0;
    let partial = false;
    let reason: string | null = null;

    for (;;) {
      if (pages >= maxPages) {
        partial = true;
        reason = `JobTech page limit reached (${maxPages} pages)`;
        break;
      }
      pages += 1;
      const url = buildUrl(`${JOBTECH_BASE_URL}/search`, {
        q: query || undefined,
        employer: employer || undefined,
        limit: JOBTECH_PAGE_LIMIT,
        offset,
        sort: 'pubdate-desc',
        resdet: 'full',
        'published-after': options.publishedAfter,
        'published-before': options.publishedBefore,
        region,
        municipality,
        'occupation-field': occupationField,
      });
      const { data } = await requestJson('jobtech', transport, url, {}, {
        timeoutMs,
        maxAttempts: options.maxAttempts ?? JOBTECH_ADAPTER_DEFAULTS.maxAttempts,
        backoffMs: options.backoffMs ?? JOBTECH_ADAPTER_DEFAULTS.backoffMs,
        maxResponseBytes: options.maxResponseBytes ?? JOBTECH_ADAPTER_DEFAULTS.maxResponseBytes,
      });
      const envelope = data as Record<string, unknown> | null;
      if (!envelope || typeof envelope !== 'object') {
        throw new BlockedSourceError('jobtech', 'JobTech response was not a JSON object');
      }
      const hits = envelope.hits;
      if (!Array.isArray(hits)) {
        throw new BlockedSourceError('jobtech', 'JobTech response did not contain a hits array');
      }
      const totalObj = envelope.total as Record<string, unknown> | undefined;
      if (totalObj && typeof totalObj.value === 'number') {
        total = totalObj.value;
      }
      if (hits.length === 0) break;

      for (const hit of hits) {
        // Bound the batch: stop collecting at the record cap mid-page so the
        // batch never overshoots the configured maximum.
        if (listings.length >= maxRecords) {
          if (total !== null && listings.length < total) {
            partial = true;
            reason = `JobTech record limit reached (${maxRecords}); ${listings.length} of ${total} results retrieved`;
          }
          break;
        }
        const raw = mapJobtechHit(hit, 'jobtech', verifiedAt);
        if (!raw) {
          skipped += 1;
          continue;
        }
        const sourceJobId = String(raw.id);
        if (seen.has(sourceJobId)) continue; // duplicate within this fetch
        seen.add(sourceJobId);
        listings.push(raw);
      }
      if (listings.length >= maxRecords && total !== null && listings.length < total) {
        partial = true;
        reason = `JobTech record limit reached (${maxRecords}); ${listings.length} of ${total} results retrieved`;
      }

      offset += hits.length;
      if (hits.length < JOBTECH_PAGE_LIMIT) break;
      if (offset >= JOBTECH_MAX_OFFSET) {
        if (total !== null && listings.length < total) {
          partial = true;
          reason = `JobTech offset ceiling reached (${JOBTECH_MAX_OFFSET}); ${listings.length} of ${total} results retrieved`;
        }
        break;
      }
      if (listings.length >= maxRecords) {
        if (total !== null && listings.length < total) {
          partial = true;
          reason = `JobTech record limit reached (${maxRecords}); ${listings.length} of ${total} results retrieved`;
        }
        break;
      }
      await sleep(requestDelayMs);
    }

    return { listings, partial, reason, pages, total, skipped };
  };

  return {
    id: 'jobtech',
    kind: 'official_api',
    accessMethod: 'JobTech JobSearch public API (jobsearch.api.jobtechdev.se, CC0 dataset)',
    requiresAuthorization: false,
    async fetch(ctx) {
      return (await fetchDetailed(ctx)).listings;
    },
    fetchDetailed,
  };
}

export const jobtechAdapter = createJobtechAdapter();

/** Type guard helper for tests/observability. */
export function isProviderHttpError(error: unknown): error is ProviderHttpError {
  return error instanceof ProviderHttpError;
}

/** Re-export for adapter consumers that read bounded JSON directly. */
export { readBoundedJson };
