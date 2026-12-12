/**
 * Mission012 Phase 3 — USAJOBS (OPM) adapter.
 *
 * Implements the official USAJOBS Search API, the U.S. Office of Personnel
 * Management's public interface for federal job opportunity announcements.
 *
 * Official contract (verified 2026-12-06, https://developer.usajobs.gov/):
 *   - Base:  https://data.usajobs.gov
 *   - Endpoint: GET /api/search
 *   - Authentication: API key required. Three headers on every request:
 *       Host: data.usajobs.gov
 *       User-Agent: <email used to register the key>
 *       Authorization-Key: <API key>
 *     Credentials are read from the environment (USAJOBS_API_KEY,
 *     USAJOBS_USER_AGENT) and are never placed in source code, fixtures,
 *     logs, or documentation.
 *   - Pagination: Page + ResultsPerPage (max 500). A single query is silently
 *     capped at 10,000 results; the adapter detects this and reports a partial
 *     result explicitly.
 *   - Response: { SearchResult: { SearchResultCount, SearchResultCountAll,
 *     SearchResultItems: [ { MatchedObjectId, MatchedObjectDescriptor } ] } }.
 *
 * Missing credentials fail clearly before any request. Invalid credentials
 * (HTTP 401/403) are never retried. All error messages are redacted against
 * the API key and contact email.
 */

import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import { BlockedSourceError } from './blocked-source';
import { ProviderHttpError, buildUrl, requestJson } from './provider-http';
import type { RawListing } from './normalize';

export const USAJOBS_BASE_URL = 'https://data.usajobs.gov';
const USAJOBS_PAGE_SIZE = 100;
/** USAJOBS silently caps a single query at this many results. */
const USAJOBS_RESULT_CAP = 10_000;

export interface UsajobsAdapterOptions {
  /** Keyword search. Defaults to the registry board value. */
  keyword?: string;
  /** Location filter (city/state display). */
  locationName?: string;
  /** Occupational series code (e.g. "2210"). */
  jobCategoryCode?: string;
  /** Days back for DatePosted filter. */
  datePosted?: number;
  /** Max pages to read. Default 20. */
  maxPages?: number;
  /** Max records to collect. Default 1000. */
  maxRecords?: number;
  /** Request timeout in ms. Default 30s. */
  timeoutMs?: number;
  /** Max HTTP attempts (including the first). Default 3. */
  maxAttempts?: number;
  /** Base backoff in ms between attempts. Default 500. */
  backoffMs?: number;
  /** Hard cap on response body bytes read. Default 8 MiB. */
  maxResponseBytes?: number;
}

function firstString(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

/** Extract credentials from the environment map (defaults to process.env). */
function readCredentials(env: Record<string, string | undefined>): { apiKey: string; userAgent: string } {
  const apiKey = env.USAJOBS_API_KEY;
  const userAgent = env.USAJOBS_USER_AGENT;
  return { apiKey: apiKey ?? '', userAgent: userAgent ?? '' };
}

function mapItem(item: unknown, responseLanguage: string | undefined): RawListing | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const i = item as Record<string, unknown>;
  const matched = i.MatchedObjectDescriptor;
  if (!matched || typeof matched !== 'object' || Array.isArray(matched)) return null;
  const j = matched as Record<string, unknown>;

  const id = firstString(i.MatchedObjectId);
  if (!id) return null;
  const title = firstString(j.PositionTitle);
  if (!title) return null;

  const parts: string[] = [];
  for (const key of ['JobSummary', 'MajorDuties', 'Requirements', 'Evaluations'] as const) {
    const value = firstString(j[key]);
    if (value) parts.push(value);
  }

  const remuneration = Array.isArray(j.PositionRemuneration) ? (j.PositionRemuneration as Record<string, unknown>[]) : [];
  const pay = remuneration[0];
  const compensation: Record<string, unknown> = {};
  if (pay) {
    const min = firstString(pay.MinimumSalary ?? pay.min);
    const max = firstString(pay.MaximumSalary ?? pay.max);
    const period = firstString(pay.RateIntervalCode ?? pay.RateInterval);
    const currency = firstString(pay.CurrencyCode ?? pay.Currency);
    if (min) compensation.min = min;
    if (max) compensation.max = max;
    if (period) compensation.period = period;
    if (currency) compensation.currency = currency;
  }

  const meta: Record<string, unknown> = {};
  const agency = firstString(j.OrganizationName);
  if (agency) meta.agency = agency;
  const categories = Array.isArray(j.JobCategory) ? (j.JobCategory as Record<string, unknown>[]) : [];
  const series = categories.map((c) => firstString(c.Code)).filter(Boolean);
  if (series.length > 0) meta.occupational_series = series.join(';');
  if (responseLanguage) meta.response_language = responseLanguage;

  const raw: RawListing = {
    id,
    url: firstString(j.PositionURI),
    title,
    company: firstString(j.OrganizationName) ?? '',
    location: firstString(j.PositionLocationDisplay),
    description: parts.join('\n\n'),
    postedAt: firstString(j.PublicationStartDate),
    source_id: 'usajobs',
  };
  if (Object.keys(compensation).length > 0) raw.compensation = compensation;
  if (Object.keys(meta).length > 0) raw.source_meta = meta;
  return raw;
}

/**
 * Create a USAJOBS Search API adapter. Credentials are read from the
 * environment at fetch time (never hardcoded); the transport is injected via
 * `FetchContext` for deterministic tests.
 */
export function createUsajobsAdapter(options: UsajobsAdapterOptions = {}): SourceAdapter {
  const maxPages = Math.max(1, Math.min(options.maxPages ?? 20, 100));
  const maxRecords = Math.max(1, Math.min(options.maxRecords ?? 1000, 10_000));
  const timeoutMs = options.timeoutMs ?? 30_000;

  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = ctx.env ?? (globalThis.process?.env ?? {});
    const { apiKey, userAgent } = readCredentials(env);
    if (!apiKey) {
      throw new BlockedSourceError('usajobs', 'Missing USAJOBS API key (set USAJOBS_API_KEY)');
    }
    if (!userAgent) {
      throw new BlockedSourceError('usajobs', 'Missing USAJOBS contact email (set USAJOBS_USER_AGENT)');
    }
    const transport = ctx.transport ?? fetch;
    const secrets = [apiKey, userAgent];

    const listings: RawListing[] = [];
    const seen = new Set<string>();
    let skipped = 0;
    let pages = 0;
    let total: number | null = null;
    let partial = false;
    let reason: string | null = null;
    let page = 1;

    for (;;) {
      if (pages >= maxPages) {
        partial = true;
        // Preserve a more specific reason (e.g. the 10,000 result cap) when
        // one was already recorded for this crawl.
        if (!reason) reason = `USAJOBS page limit reached (${maxPages} pages)`;
        break;
      }
      pages += 1;
      const url = buildUrl(`${USAJOBS_BASE_URL}/api/search`, {
        Keyword: (options.keyword ?? (ctx.board === 'all' ? undefined : ctx.board)) || undefined,
        LocationName: options.locationName,
        JobCategoryCode: options.jobCategoryCode,
        DatePosted: options.datePosted,
        ResultsPerPage: USAJOBS_PAGE_SIZE,
        Page: page,
        Fields: 'Full',
      });
      const { data } = await requestJson(
        'usajobs',
        transport,
        url,
        {
          headers: {
            Host: 'data.usajobs.gov',
            'User-Agent': userAgent,
            'Authorization-Key': apiKey,
            Accept: 'application/json',
          },
        },
        {
          timeoutMs,
          secrets,
          maxAttempts: options.maxAttempts,
          backoffMs: options.backoffMs,
          maxResponseBytes: options.maxResponseBytes,
        },
      );
      const envelope = data as Record<string, unknown> | null;
      const searchResult = envelope?.SearchResult as Record<string, unknown> | undefined;
      if (!searchResult || typeof searchResult !== 'object') {
        throw new BlockedSourceError('usajobs', 'USAJOBS response did not contain a SearchResult object');
      }
      const items = searchResult.SearchResultItems;
      if (!Array.isArray(items)) {
        throw new BlockedSourceError('usajobs', 'USAJOBS response did not contain a SearchResultItems array');
      }
      const countAll = searchResult.SearchResultCountAll;
      if (typeof countAll === 'number') total = countAll;
      const responseLanguage = firstString((envelope as Record<string, unknown>).LanguageCode);

      if (total !== null && total >= USAJOBS_RESULT_CAP && listings.length + items.length < total) {
        partial = true;
        reason = `USAJOBS 10,000 result cap applies to this query; ${listings.length + items.length} of ${total} results retrieved`;
      }

      for (const item of items) {
        const raw = mapItem(item, responseLanguage);
        if (!raw) {
          skipped += 1;
          continue;
        }
        const id = String(raw.id);
        if (seen.has(id)) continue;
        seen.add(id);
        listings.push(raw);
      }

      const count = typeof searchResult.SearchResultCount === 'number' ? searchResult.SearchResultCount : items.length;
      if (items.length === 0 || count < USAJOBS_PAGE_SIZE) break;
      if (listings.length >= maxRecords) {
        if (total !== null && listings.length < total) {
          partial = true;
          reason = `USAJOBS record limit reached (${maxRecords}); ${listings.length} of ${total} results retrieved`;
        }
        break;
      }
      page += 1;
    }

    return { listings, partial, reason, pages, total, skipped };
  };

  return {
    id: 'usajobs',
    kind: 'official_api',
    accessMethod: 'USAJOBS Search API (data.usajobs.gov, API key + contact email)',
    requiresAuthorization: true,
    async fetch(ctx) {
      return (await fetchDetailed(ctx)).listings;
    },
    fetchDetailed,
  };
}

export const usajobsAdapter = createUsajobsAdapter();

/** Type guard helper for tests/observability. */
export function isProviderHttpError(error: unknown): error is ProviderHttpError {
  return error instanceof ProviderHttpError;
}
