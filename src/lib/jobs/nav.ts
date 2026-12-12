/**
 * Mission012 Phase 3 — NAV / Arbeidsplassen (Norway) adapter.
 *
 * Implements the official NAV Job Vacancy Feed (pam-stilling-feed), the
 * Norwegian Labour and Welfare Administration's continuous feed of publicly
 * advertised job vacancies.
 *
 * Official contract (verified 2026-12-06, https://navikt.github.io/pam-stilling-feed/):
 *   - Base:  https://pam-stilling-feed.nav.no
 *   - Endpoints:
 *       GET /api/v1/feed                 first feed page (?last=true for newest)
 *       GET /api/v1/feed/{feedPageId}    a specific feed page
 *       GET /api/v1/feedentry/{entryId}  full advertisement details
 *       GET /api/publicToken             rotating public experiment token
 *   - Authentication: HTTP Bearer token (signed JWT). A private token requires
 *     consumer registration and written acceptance of the terms. The adapter
 *     requires an explicit token via NAV_FEED_TOKEN; it never invents or
 *     auto-obtains credentials. (The rotating public experiment token can be
 *     used explicitly via `usePublicToken`, for experiments only.)
 *   - Pagination: follow `next_url` until `next_id` is null. ETag /
 *     Last-Modified / If-Modified-Since / If-None-Match are honored; a 304
 *     means the page is unchanged.
 *   - Feed item: { id, url, content_text, date_modified, _feed_entry:
 *     { uuid, status (ACTIVE|INACTIVE), title, businessName, municipal,
 *     sistEndret } }.
 *   - Advertisement detail: { uuid, ad_content: { published, expires, updated,
 *     workLocations, employer, contactList, occupationCategories, jobtitle,
 *     link, ... } }.
 *
 * Compliance: NAV's terms require immediate removal of inactive/deleted ads
 * and immediate update of changed ads. Inactive feed items are therefore NOT
 * ingested as active listings; removal of previously stored inactive ads is
 * handled by the existing reconciliation flow. NAV listings are never sent to
 * AI enrichment (enforced by the ai-policy module).
 */

import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import { BlockedSourceError } from './blocked-source';
import { ProviderHttpError, buildUrl, requestJson } from './provider-http';
import type { RawListing } from './normalize';

export const NAV_BASE_URL = 'https://pam-stilling-feed.nav.no';

export interface NavAdapterOptions {
  /** Start from the newest page instead of the first page. */
  last?: boolean;
  /** If-Modified-Since header value (RFC 1123) for incremental polls. */
  ifModifiedSince?: string;
  /** If-None-Match (ETag) header value for incremental polls. */
  ifNoneMatch?: string;
  /** Max feed pages to read. Default 20. */
  maxPages?: number;
  /** Max advertisements to collect. Default 500. */
  maxRecords?: number;
  /** Request timeout in ms. Default 30s. */
  timeoutMs?: number;
  /** Polite delay between requests in ms. Default 0 (tests stay fast). */
  requestDelayMs?: number;
  /**
   * Use NAV's rotating public experiment token (fetched from /api/publicToken)
   * when NAV_FEED_TOKEN is not set. Experiments only; production requires a
   * registered private token. Default false.
   */
  usePublicToken?: boolean;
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

function resolveUrl(base: string, relative: string): string {
  if (/^https?:\/\//i.test(relative)) return relative;
  return new URL(relative, base).toString();
}

/** Read the bearer token from the environment (defaults to process.env). */
async function resolveToken(
  ctx: FetchContext,
  options: NavAdapterOptions,
  transport: typeof fetch,
): Promise<string> {
  const env = ctx.env ?? (globalThis.process?.env ?? {});
  const token = env.NAV_FEED_TOKEN;
  if (token && token.trim()) return token.trim();
  if (options.usePublicToken) {
    const { data } = await requestJson('nav', transport, `${NAV_BASE_URL}/api/publicToken`, {}, {
      timeoutMs: options.timeoutMs ?? 30_000,
      maxAttempts: options.maxAttempts,
      backoffMs: options.backoffMs,
      maxResponseBytes: options.maxResponseBytes,
      textBody: true,
    });
    // The endpoint may answer with a plain-text token or a JSON-encoded
    // string; accept both without inventing a token.
    let publicToken = firstString(data as string);
    if (!publicToken) {
      try {
        publicToken = firstString(JSON.parse(String(data)) as string);
      } catch {
        // Not JSON: leave publicToken undefined.
      }
    }
    if (publicToken) return publicToken;
    throw new BlockedSourceError('nav', 'NAV public token endpoint did not return a token');
  }
  throw new BlockedSourceError('nav', 'Missing NAV feed token (set NAV_FEED_TOKEN; a private token requires NAV consumer registration)');
}

function mapAdContent(ad: Record<string, unknown>, feedItem: Record<string, unknown>): RawListing | null {
  const adContent = ad.ad_content as Record<string, unknown> | undefined;
  if (!adContent || typeof adContent !== 'object') return null;
  const uuid = firstString(ad.uuid ?? adContent.uuid ?? (feedItem._feed_entry as Record<string, unknown> | undefined)?.uuid);
  if (!uuid) return null;
  const title = firstString(adContent.jobtitle ?? adContent.title ?? (feedItem._feed_entry as Record<string, unknown> | undefined)?.title);
  if (!title) return null;

  const workLocations = Array.isArray(adContent.workLocations) ? (adContent.workLocations as Record<string, unknown>[]) : [];
  const firstLocation = workLocations[0] ?? {};
  const location: Record<string, unknown> = {
    country: firstString(firstLocation.country),
    city: firstString(firstLocation.city),
    postal_code: firstString(firstLocation.postalCode ?? firstLocation.postal_code),
    original: firstString(firstLocation.address),
  };

  const employer = adContent.employer as Record<string, unknown> | undefined;
  const contactList = Array.isArray(adContent.contactList) ? (adContent.contactList as Record<string, unknown>[]) : [];
  const firstContact = contactList[0] ?? {};

  const link = firstString(adContent.link);
  const sourceUrl = firstString(firstContact.sourceurl);

  const description = firstString(adContent.description) ?? firstString(feedItem.content_text) ?? '';

  const meta: Record<string, unknown> = {};
  if (employer) {
    const orgnr = firstString(employer.orgnr ?? employer.organisationNumber);
    if (orgnr) meta.employer_org_number = orgnr;
    const name = firstString(employer.name);
    if (name) meta.employer_name = name;
  }
  const municipal = firstString((feedItem._feed_entry as Record<string, unknown> | undefined)?.municipal);
  if (municipal) meta.municipal = municipal;
  const expires = firstString(adContent.expires);
  if (expires) meta.expires = expires;

  const raw: RawListing = {
    id: uuid,
    url: link ?? sourceUrl,
    title,
    company: firstString(employer?.name) ?? '',
    location,
    description,
    postedAt: firstString(adContent.published),
    // NAV's own last-change timestamp is the source's record of the ad's
    // current state; it is used as verification evidence (the source
    // verified the ad's state at that time).
    last_verified_at: firstString(adContent.updated ?? feedItem.date_modified),
    source_id: 'nav',
  };
  if (Object.keys(meta).length > 0) raw.source_meta = meta;
  return raw;
}

/**
 * Create a NAV Job Vacancy Feed adapter. The transport and token are
 * injected/resolved per fetch, so the adapter is fully testable with mocked
 * responses and no network access.
 */
export function createNavAdapter(options: NavAdapterOptions = {}): SourceAdapter {
  const maxPages = Math.max(1, Math.min(options.maxPages ?? 20, 100));
  const maxRecords = Math.max(1, Math.min(options.maxRecords ?? 500, 10_000));
  const timeoutMs = options.timeoutMs ?? 30_000;
  const requestDelayMs = options.requestDelayMs ?? 0;

  const sleep = (ms: number): Promise<void> =>
    ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const transport = ctx.transport ?? fetch;
    const token = await resolveToken(ctx, options, transport);
    const secrets = [token];

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    };
    if (options.ifModifiedSince) headers['If-Modified-Since'] = options.ifModifiedSince;
    if (options.ifNoneMatch) headers['If-None-Match'] = options.ifNoneMatch;

    const listings: RawListing[] = [];
    const seen = new Set<string>();
    let skipped = 0;
    let pages = 0;
    let partial = false;
    let reason: string | null = null;

    // Fetch the feed page sequence, following next_url until next_id is null.
    let nextUrl: string | null = buildUrl(`${NAV_BASE_URL}/api/v1/feed`, { last: options.last ? 'true' : undefined });

    while (nextUrl) {
      if (pages >= maxPages) {
        partial = true;
        reason = `NAV feed page limit reached (${maxPages} pages)`;
        break;
      }
      pages += 1;
      let page: Record<string, unknown>;
      try {
        const { data } = await requestJson('nav', transport, nextUrl, { headers }, {
          timeoutMs,
          secrets,
          maxAttempts: options.maxAttempts,
          backoffMs: options.backoffMs,
          maxResponseBytes: options.maxResponseBytes,
        });
        page = data as Record<string, unknown>;
      } catch (error) {
        if (error instanceof ProviderHttpError && error.status === 304) {
          // Page unchanged since the last poll: no new data.
          return { listings, partial: false, reason: 'Feed unchanged (304)', pages, total: null, skipped };
        }
        throw error;
      }
      if (!page || typeof page !== 'object') {
        throw new BlockedSourceError('nav', 'NAV feed page was not a JSON object');
      }
      const items = page.items;
      if (!Array.isArray(items)) {
        throw new BlockedSourceError('nav', 'NAV feed page did not contain an items array');
      }
      const nextId = page.next_id;
      const nextUrlRaw = firstString(page.next_url as string | undefined);
      nextUrl = nextUrlRaw ? resolveUrl(NAV_BASE_URL, nextUrlRaw) : null;
      if (!nextId) nextUrl = null; // end of feed

      for (const item of items) {
        if (listings.length >= maxRecords) {
          if (nextUrl) {
            partial = true;
            reason = `NAV record limit reached (${maxRecords}); feed has more pages`;
          }
          break;
        }
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          skipped += 1;
          continue;
        }
        const entry = item as Record<string, unknown>;
        const feedEntry = entry._feed_entry as Record<string, unknown> | undefined;
        const status = firstString(feedEntry?.status);
        if (status && status.toUpperCase() !== 'ACTIVE') continue; // inactive ads are not ingested
        const entryId = firstString(entry.id);
        if (!entryId) {
          skipped += 1;
          continue;
        }
        // Fetch the full advertisement details for this active entry.
        let ad: Record<string, unknown>;
        try {
          const detailUrl = resolveUrl(NAV_BASE_URL, firstString(entry.url) ?? `/api/v1/feedentry/${entryId}`);
          const { data } = await requestJson('nav', transport, detailUrl, { headers }, {
            timeoutMs,
            secrets,
            maxAttempts: options.maxAttempts,
            backoffMs: options.backoffMs,
            maxResponseBytes: options.maxResponseBytes,
          });
          ad = data as Record<string, unknown>;
        } catch (error) {
          if (error instanceof ProviderHttpError && (error.status === 404 || error.status === 410)) {
            skipped += 1; // advertisement removed between feed and detail fetch
            continue;
          }
          throw error;
        }
        if (!ad || typeof ad !== 'object') {
          skipped += 1;
          continue;
        }
        const raw = mapAdContent(ad, entry);
        if (!raw) {
          skipped += 1;
          continue;
        }
        const id = String(raw.id);
        if (seen.has(id)) continue;
        seen.add(id);
        listings.push(raw);
      }

      if (listings.length >= maxRecords) {
        if (nextUrl) {
          partial = true;
          reason = `NAV record limit reached (${maxRecords}); feed has more pages`;
        }
        break;
      }
      if (nextUrl) await sleep(requestDelayMs);
    }

    return { listings, partial, reason, pages, total: null, skipped };
  };

  return {
    id: 'nav',
    kind: 'official_api',
    accessMethod: 'NAV Job Vacancy Feed (pam-stilling-feed.nav.no, Bearer token; registration required)',
    requiresAuthorization: true,
    async fetch(ctx) {
      return (await fetchDetailed(ctx)).listings;
    },
    fetchDetailed,
  };
}

export const navAdapter = createNavAdapter();

/** Type guard helper for tests/observability. */
export function isProviderHttpError(error: unknown): error is ProviderHttpError {
  return error instanceof ProviderHttpError;
}
