/**
 * Coresignal Multi-source Jobs API adapter.
 *
 * Strictly dormant until an operator has:
 *  1. configured CORESIGNAL_API_KEY,
 *  2. obtained written commercial permission that explicitly covers displaying
 *     job records in Meridian's user-facing platform, and
 *  3. recorded that approval in CORESIGNAL_COMMERCIAL_REUSE_APPROVED=true and
 *     CORESIGNAL_TERMS_ACCEPTED=true.
 *
 * The public API Swagger documentation warns against commercial reuse /
 * making data available online. Marketing material mentions job-board use
 * cases; this adapter therefore fails closed until an explicit written
 * exception or contract for Meridian's use is in place. Sending collected job
 * descriptions to AI providers has a separate CORESIGNAL_AI_PROCESSING_APPROVED
 * gate in src/lib/jobs/ai-policy.ts.
 *
 * The single enabled board handles one bounded page of at most 50 IDs for the
 * last 24 hours. Search uses the documented items_per_page parameter and
 * provider cursor pagination (x-next-page-after) is intentionally not advanced
 * yet; this is a bounded pilot, not a complete catalogue sync.
 *
 * Search and collect calls are sequential and use maxAttempts=1 so an ambiguous
 * provider outcome is never blindly retried and accidentally charged twice.
 * The provider's own status / expiry fields and original HTTPS URLs are
 * validated again after collection. The adapter never invents a job URL.
 */

import type { RawListing } from './normalize';
import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import { BlockedSourceError } from './blocked-source';
import { requestJson } from './provider-http';

const PROVIDER = 'coresignal';
const API_BASE = 'https://api.coresignal.com/cdapi/v2';
const PAGE_SIZE = 50;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const SEARCH_LOOKBACK = 'now-24h';

const COLLECT_FIELDS = [
  'job_id',
  'job_id_expired',
  'created_at',
  'updated_at',
  'date_posted',
  'valid_through',
  'status',
  'title',
  'description',
  'department',
  'seniority',
  'functions',
  'employment_type',
  'external_url',
  'job_sources',
  'location',
  'country',
  'city',
  'state',
  'company_name',
  'company_url',
  'company_domain',
  'company_logo_url',
  'salary',
  'benefits',
  'accepts_remote',
];

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function cleanText(value: unknown, max = 12_000): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4_096) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function timestamp(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function isExpired(record: JsonObject, now = new Date()): boolean {
  if (Number(record.status) !== 1 || Number(record.job_id_expired) !== 0) return true;
  const rawValidThrough = cleanText(record.valid_through, 100);
  if (!rawValidThrough) return false;
  const validThrough = Date.parse(rawValidThrough);
  // A malformed declared expiry must not be interpreted as "no expiry".
  return !Number.isFinite(validThrough) || validThrough < now.getTime();
}

function sourceRows(record: JsonObject): JsonObject[] {
  return Array.isArray(record.job_sources)
    ? record.job_sources.map(object).filter((value): value is JsonObject => value !== null)
    : [];
}

function activeSourceRows(record: JsonObject): JsonObject[] {
  return sourceRows(record).filter((source) =>
    String(source.status ?? '').trim().toLowerCase() === 'active',
  );
}

function originalJobUrl(record: JsonObject, sources: JsonObject[]): string | null {
  const companyUrl = safeHttpsUrl(record.external_url);
  if (companyUrl) return companyUrl;

  for (const source of sources) {
    const url = safeHttpsUrl(source.url);
    if (url) return url;
  }
  return null;
}

function resultIds(payload: unknown): string[] {
  const root = object(payload);
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.data)
      ? root.data
      : Array.isArray(root?.ids)
        ? root.ids
        : Array.isArray(root?.results)
          ? root.results
          : [];

  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of items) {
    const value = typeof item === 'string' || typeof item === 'number'
      ? String(item)
      : cleanText(object(item)?.job_id ?? object(item)?.id, 100);
    if (!value || !/^\d{1,32}$/.test(value) || seen.has(value)) continue;
    seen.add(value);
    ids.push(value);
  }
  return ids;
}

function mapActiveJob(record: JsonObject, id: string, activeSources: JsonObject[], url: string): RawListing {
  const location = cleanText(record.location, 1_000)
    || [record.city, record.state, record.country].map((part) => cleanText(part, 100)).filter(Boolean).join(', ');
  const verifiedAt = timestamp(record.updated_at);

  return {
    ...record,
    id,
    source_id: PROVIDER,
    title: cleanText(record.title, 500),
    company: cleanText(record.company_name, 500),
    location,
    description: cleanText(record.description, 12_000),
    url,
    postedAt: record.date_posted ?? null,
    last_verified_at: verifiedAt,
    source_meta: {
      provider: 'Coresignal Multi-source Jobs API',
      provider_job_id: id,
      original_source_url: url,
      external_url: safeHttpsUrl(record.external_url),
      contributing_sources: activeSources.map((source) => ({
        source: cleanText(source.source, 120),
        url: safeHttpsUrl(source.url),
        updated_at: timestamp(source.updated_at),
      })).filter((source) => source.url),
      company_domain: cleanText(record.company_domain, 255) || null,
    },
  };
}

function requireCredentials(ctx: FetchContext): { apiKey: string } {
  const env = ctx.env ?? globalThis.process?.env ?? {};
  const apiKey = env.CORESIGNAL_API_KEY?.trim();
  const reuseApproved = env.CORESIGNAL_COMMERCIAL_REUSE_APPROVED?.trim().toLowerCase() === 'true';
  const termsAccepted = env.CORESIGNAL_TERMS_ACCEPTED?.trim().toLowerCase() === 'true';

  if (!apiKey) throw new BlockedSourceError(PROVIDER, 'Missing CORESIGNAL_API_KEY');
  if (!reuseApproved || !termsAccepted) {
    throw new BlockedSourceError(
      PROVIDER,
      'Commercial use is disabled until written permission explicitly allows Meridian to display Coresignal job records online and both approval flags are set',
    );
  }
  return { apiKey };
}

function validateBoard(board: string): void {
  if (board !== 'all') {
    throw new BlockedSourceError(PROVIDER, 'Board must be all');
  }
}

export function createCoresignalAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const { apiKey } = requireCredentials(ctx);
    validateBoard(ctx.board);
    const transport = ctx.transport ?? fetch;
    const searchUrl = new URL(`${API_BASE}/job_multi_source/search/es_dsl`);
    // Coresignal paginates Search results with ?after={x-next-page-after}
    // and ?items_per_page={n}. This pilot deliberately consumes only the
    // first bounded page; it does not pretend an offset is a page cursor.
    searchUrl.searchParams.set('items_per_page', String(PAGE_SIZE));
    const searchBody = {
      query: {
        range: {
          updated_at: { gte: SEARCH_LOOKBACK },
        },
      },
      // Omit sort to use Coresignal's documented last_updated-descending
      // default. Any future cursor must preserve that exact ordering.
    };

    const search = await requestJson(PROVIDER, transport, searchUrl.toString(), {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        apikey: apiKey,
      },
      body: JSON.stringify(searchBody),
    }, {
      maxAttempts: 1,
      maxResponseBytes: 512 * 1024,
      secrets: [apiKey],
    });

    const ids = resultIds(search.data).slice(0, PAGE_SIZE);
    const totalHeader = search.response.headers.get('x-total-results');
    const parsedTotal = totalHeader && /^\d+$/.test(totalHeader) ? Number(totalHeader) : null;
    const total = parsedTotal !== null && Number.isSafeInteger(parsedTotal) ? parsedTotal : null;

    const listings: RawListing[] = [];
    const removedSourceJobIds: string[] = [];
    let skipped = 0;

    // One collect per ID is deliberate. Do not retry an ambiguous outcome:
    // successful collect responses consume credits, and a blind retry might
    // charge a second time if the first response was lost after processing.
    for (const id of ids) {
      const collectUrl = new URL(`${API_BASE}/job_multi_source/collect/${encodeURIComponent(id)}`);
      for (const field of COLLECT_FIELDS) collectUrl.searchParams.append('fields', field);

      const collected = await requestJson(PROVIDER, transport, collectUrl.toString(), {
        method: 'GET',
        headers: {
          accept: 'application/json',
          apikey: apiKey,
        },
      }, {
        maxAttempts: 1,
        maxResponseBytes: MAX_RESPONSE_BYTES,
        secrets: [apiKey],
      });

      const record = object(collected.data);
      if (!record) {
        skipped += 1;
        continue;
      }

      const recordId = cleanText(record.job_id ?? record.id, 100) || id;
      if (isExpired(record)) {
        removedSourceJobIds.push(recordId);
        continue;
      }

      const allSources = sourceRows(record);
      const activeSources = activeSourceRows(record);
      // A known source list with no active representations is explicit
      // closure evidence, even if an old external_url is still present.
      if (allSources.length > 0 && activeSources.length === 0) {
        removedSourceJobIds.push(recordId);
        continue;
      }
      const url = originalJobUrl(record, activeSources);
      const title = cleanText(record.title, 500);
      const company = cleanText(record.company_name, 500);
      const description = cleanText(record.description, 12_000);

      // Every imported posting must be traceable to an actual HTTPS employer
      // or originating job-source URL. Never synthesize a replacement link.
      if (!url || !title || !company || description.length < 40) {
        skipped += 1;
        continue;
      }

      listings.push(mapActiveJob(record, recordId, activeSources, url));
    }

    const pageHasMore = total !== null
      ? total > PAGE_SIZE
      : ids.length === PAGE_SIZE;

    return {
      listings,
      removedSourceJobIds,
      // This is a one-day incremental update slice limited to one 50-ID page,
      // not a complete snapshot of the provider's catalogue. Never use absence
      // from this slice to infer closure; only explicit status/expiry signals
      // close previously ingested source links.
      partial: true,
      reason: pageHasMore || skipped > 0
        ? 'Coresignal daily update slice exceeded the 50-record cap or skipped invalid records; a cursor-based follow-up is required.'
        : 'Coresignal returned a bounded 24-hour incremental slice, not a full catalogue snapshot.',
      pages: 1,
      total,
      skipped,
    };
  };

  return {
    id: PROVIDER,
    kind: 'aggregator_api',
    accessMethod: 'Coresignal Multi-source Jobs API (API key; explicit written online-display permission required; capped 10 records per page)',
    requiresAuthorization: true,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}
