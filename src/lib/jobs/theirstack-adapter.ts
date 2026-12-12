/**
 * TheirStack global jobs API adapter for Meridian's Mission012 worker.
 *
 * One country per board keeps ingestion/cost accounting explicit. The adapter
 * retrieves at most 100 jobs per country per daily run (2 pages x 50). TheirStack
 * charges one credit per returned job. Commercial use remains fail-closed until
 * a written licence covering Meridian's product use has been reviewed.
 */
import type { RawListing } from './normalize';
import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import { BlockedSourceError } from './blocked-source';
import { requestJson } from './provider-http';

const ENDPOINT = 'https://api.theirstack.com/v1/jobs/search';
const PAGE_SIZE = 50;
const MAX_PAGES = 2;
const MAX_RECORDS = PAGE_SIZE * MAX_PAGES;
const TIMEOUT_MS = 30_000;

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function stringValue(value: unknown, max = 8_000): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const result = String(value).replace(/\s+/g, ' ').trim();
  return result ? result.slice(0, max) : undefined;
}

function envOf(ctx: FetchContext): Record<string, string | undefined> {
  return ctx.env ?? globalThis.process?.env ?? {};
}

function countryFromBoard(board: string): string {
  const match = board.match(/^([a-z]{2})__all$/i);
  if (!match) {
    throw new BlockedSourceError('theirstack', 'Board must be a country code followed by __all (for example us__all)');
  }
  return match[1].toUpperCase();
}

function mapJob(value: unknown, creditInfo: { charged: string | null; remaining: string | null }): RawListing | null {
  const job = object(value);
  if (!job) return null;
  const id = stringValue(job.id);
  const title = stringValue(job.job_title, 500);
  const url = stringValue(job.final_url ?? job.url ?? job.source_url, 4_096);
  if (!id || !title || !url) return null;

  const companyObject = object(job.company_object);
  const sourceMeta: Record<string, unknown> = {
    provider: 'TheirStack',
    provider_job_id: id,
    source_url: stringValue(job.source_url, 4_096) ?? null,
    provider_url: stringValue(job.url, 4_096) ?? null,
    company_domain: stringValue(job.company_domain ?? companyObject?.domain, 300) ?? null,
    company_industry: stringValue(companyObject?.industry, 300) ?? null,
    company_employee_count: typeof companyObject?.employee_count === 'number' ? companyObject.employee_count : null,
    source_publisher: stringValue(job.scraper_name ?? job.source, 300) ?? null,
    remote: job.remote === true,
    hybrid: job.hybrid === true,
    salary_string: stringValue(job.salary_string, 300) ?? null,
    avg_annual_salary_usd: typeof job.avg_annual_salary_usd === 'number' ? job.avg_annual_salary_usd : null,
    api_credits_charged_header: creditInfo.charged,
    api_credits_remaining_header: creditInfo.remaining,
  };

  const tags = Array.isArray(job.technology_slugs)
    ? job.technology_slugs.filter((tag): tag is string => typeof tag === 'string').slice(0, 60)
    : [];
  if (tags.length) sourceMeta.technology_slugs = tags;
  const keywords = Array.isArray(job.keyword_slugs)
    ? job.keyword_slugs.filter((tag): tag is string => typeof tag === 'string').slice(0, 60)
    : [];
  if (keywords.length) sourceMeta.keyword_slugs = keywords;

  const minSalary = typeof job.min_annual_salary === 'number'
    ? job.min_annual_salary
    : typeof job.min_annual_salary_usd === 'number' ? job.min_annual_salary_usd : undefined;
  const maxSalary = typeof job.max_annual_salary === 'number'
    ? job.max_annual_salary
    : typeof job.max_annual_salary_usd === 'number' ? job.max_annual_salary_usd : undefined;

  const statuses = Array.isArray(job.employment_statuses)
    ? job.employment_statuses.filter((status): status is string => typeof status === 'string')
    : [];

  return {
    id,
    source_id: 'theirstack',
    title,
    company: stringValue(job.company ?? companyObject?.name, 500) ?? '',
    location: {
      countryCode: stringValue(job.country_code, 8),
      city: stringValue(job.location ?? job.short_location, 1_000),
      region: stringValue(job.state_code, 100),
      postalCode: stringValue(job.postal_code, 30),
    },
    description: stringValue(job.description, 24_000) ?? '',
    url,
    postedAt: stringValue(job.date_posted ?? job.date_reposted),
    last_verified_at: new Date().toISOString(),
    remote: job.remote === true,
    workplaceType: job.hybrid === true ? 'hybrid' : job.remote === true ? 'remote' : undefined,
    employmentType: statuses[0],
    compensation: minSalary !== undefined || maxSalary !== undefined
      ? {
          min: minSalary,
          max: maxSalary,
          currency: stringValue(job.salary_currency, 16) ?? 'USD',
          period: 'year',
        }
      : undefined,
    source_meta: sourceMeta,
  };
}

export function createTheirStackAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = envOf(ctx);
    const apiKey = env.THEIRSTACK_API_KEY?.trim();
    if (!apiKey) {
      throw new BlockedSourceError('theirstack', 'Missing THEIRSTACK_API_KEY');
    }
    if (env.THEIRSTACK_COMMERCIAL_LICENSE_APPROVED?.trim().toLowerCase() !== 'true') {
      throw new BlockedSourceError(
        'theirstack',
        'Commercial use is disabled until THEIRSTACK_COMMERCIAL_LICENSE_APPROVED=true after written permission is confirmed',
      );
    }

    const country = countryFromBoard(ctx.board);
    const transport = ctx.transport ?? fetch;
    const listings: RawListing[] = [];
    let pages = 0;
    let skipped = 0;
    let total: number | null = null;
    let partial = false;
    let reason: string | null = null;
    let creditsCharged: string | null = null;
    let creditsRemaining: string | null = null;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      pages += 1;
      const { data, response } = await requestJson('theirstack', transport, ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          job_country_code_or: [country],
          posted_at_max_age_days: 1,
          discovered_at_max_age_days: 1,
          is_closed: false,
          limit: PAGE_SIZE,
          page,
        }),
      }, { timeoutMs: TIMEOUT_MS, secrets: [apiKey], maxResponseBytes: 12 * 1024 * 1024 });

      creditsCharged = response.headers.get('x-credits-charged') ?? creditsCharged;
      creditsRemaining = response.headers.get('x-credits-remaining') ?? creditsRemaining;

      const envelope = object(data);
      const results = envelope?.data;
      if (!Array.isArray(results)) {
        throw new BlockedSourceError('theirstack', 'TheirStack response did not contain a data array');
      }
      const metadata = object(envelope?.metadata);
      if (typeof metadata?.total_results === 'number') total = metadata.total_results;
      const creditInfo = { charged: creditsCharged, remaining: creditsRemaining };

      for (const item of results) {
        if (listings.length >= MAX_RECORDS) break;
        const mapped = mapJob(item, creditInfo);
        if (!mapped) {
          skipped += 1;
          continue;
        }
        listings.push(mapped);
      }

      const truncated = typeof metadata?.truncated_results === 'number' && metadata.truncated_results > 0;
      if (truncated) {
        partial = true;
        reason = 'TheirStack reports additional truncated results';
      }
      if (results.length < PAGE_SIZE) break;
      if (page === MAX_PAGES - 1) {
        partial = true;
        reason = reason ?? `TheirStack daily retrieval ceiling reached (${MAX_RECORDS} records)`;
      }
    }

    return { listings, partial, reason, pages, total, skipped };
  };

  return {
    id: 'theirstack',
    kind: 'aggregator_api',
    accessMethod: 'TheirStack Jobs Search API (Bearer key; 1 credit per returned job; written commercial licence required)',
    requiresAuthorization: true,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}
