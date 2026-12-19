/**
 * Global provider adapters for Meridian's existing Mission012 ingestion worker.
 *
 * Every adapter returns the same RawListing / FetchResult shape. Provider
 * credentials are read only at runtime from server environment variables.
 * Commercial providers fail closed until BOTH credentials and an explicit
 * provider-specific commercial-licence approval flag are present.
 *
 * Attribution is preserved in source_meta so the user-facing job card can
 * identify the original publisher and link to the original listing.
 */

import type { RawListing } from './normalize';
import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import { BlockedSourceError } from './blocked-source';
import { buildUrl, requestJson } from './provider-http';

const DEFAULT_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 50;
const MAX_PAGES = 5;
const MAX_RECORDS = 250;

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function text(value: unknown, max = 8_000): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const result = String(value).replace(/\s+/g, ' ').trim();
  return result ? result.slice(0, max) : undefined;
}

function truthyFlag(env: Record<string, string | undefined>, name: string): boolean {
  return env[name]?.trim().toLowerCase() === 'true';
}

function envOf(ctx: FetchContext): Record<string, string | undefined> {
  return ctx.env ?? globalThis.process?.env ?? {};
}

function requireApproval(
  provider: string,
  env: Record<string, string | undefined>,
  flag: string,
): void {
  if (!truthyFlag(env, flag)) {
    throw new BlockedSourceError(provider, `Commercial use is disabled until ${flag}=true after written permission is confirmed`);
  }
}

function countryAndQuery(board: string, provider: string): { country: string; query: string } {
  const match = board.match(/^([a-z]{2})__(all|[a-z0-9-]{1,80})$/i);
  if (!match) {
    throw new BlockedSourceError(provider, 'Board must use the country__query format (for example gb__software-engineer or hu__all)');
  }
  return { country: match[1].toLowerCase(), query: match[2] === 'all' ? '' : match[2].replace(/-/g, ' ') };
}

const COUNTRY_NAMES: Record<string, string> = {
  ar: 'Argentina', at: 'Austria', au: 'Australia', be: 'Belgium', br: 'Brazil',
  ca: 'Canada', ch: 'Switzerland', cl: 'Chile', cz: 'Czechia', de: 'Germany',
  dk: 'Denmark', es: 'Spain', fi: 'Finland', fr: 'France', gb: 'United Kingdom',
  gr: 'Greece', hk: 'Hong Kong', hu: 'Hungary', id: 'Indonesia', ie: 'Ireland',
  il: 'Israel', in: 'India', it: 'Italy', jp: 'Japan', kr: 'South Korea',
  mx: 'Mexico', my: 'Malaysia', ng: 'Nigeria', nl: 'Netherlands', no: 'Norway',
  nz: 'New Zealand', ph: 'Philippines', pl: 'Poland', pt: 'Portugal', ro: 'Romania',
  se: 'Sweden', sg: 'Singapore', th: 'Thailand', tr: 'Turkey', tw: 'Taiwan',
  ua: 'Ukraine', us: 'United States', vn: 'Vietnam', za: 'South Africa',
};

function sourceMeta(provider: string, originalUrl?: string): Record<string, unknown> {
  return {
    provider,
    attribution_required: true,
    original_source_url: originalUrl ?? null,
  };
}

function mapAdzunaJob(item: unknown): RawListing | null {
  const job = object(item);
  if (!job) return null;
  const id = text(job.id);
  const title = text(job.title, 500);
  const url = text(job.redirect_url, 4_096);
  if (!id || !title || !url) return null;
  const company = object(job.company);
  const location = object(job.location);
  const created = text(job.created);
  const salaryMin = typeof job.salary_min === 'number' ? job.salary_min : undefined;
  const salaryMax = typeof job.salary_max === 'number' ? job.salary_max : undefined;
  const meta = sourceMeta('Adzuna', url);
  const category = object(job.category);
  if (salaryMin !== undefined) meta.salary_min = salaryMin;
  if (salaryMax !== undefined) meta.salary_max = salaryMax;
  if (typeof job.salary_is_predicted === 'boolean') meta.salary_is_predicted = job.salary_is_predicted;
  if (text(category?.label)) meta.category = text(category?.label);
  return {
    id,
    source_id: 'adzuna',
    title,
    company: text(company?.display_name, 500) ?? '',
    location: text(location?.display_name, 1_000) ?? '',
    description: text(job.description, 12_000) ?? '',
    url,
    postedAt: created,
    last_verified_at: new Date().toISOString(),
    source_meta: meta,
  };
}

/**
 * Adzuna Search API. One board is one country + keyword, e.g.
 * "gb__software-engineer". Commercial requests are blocked unless the
 * commercial licence flag is explicitly set by an operator.
 */
export function createAdzunaAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = envOf(ctx);
    requireApproval('adzuna', env, 'ADZUNA_COMMERCIAL_LICENSE_APPROVED');
    const appId = env.ADZUNA_APP_ID;
    const appKey = env.ADZUNA_APP_KEY;
    if (!appId || !appKey) {
      throw new BlockedSourceError('adzuna', 'Missing Adzuna credentials (ADZUNA_APP_ID and ADZUNA_APP_KEY)');
    }
    const { country, query } = countryAndQuery(ctx.board, 'adzuna');
    const transport = ctx.transport ?? fetch;
    const secrets = [appId, appKey];
    const listings: RawListing[] = [];
    let pages = 0;
    let total: number | null = null;
    let skipped = 0;
    let partial = false;
    let reason: string | null = null;

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      pages += 1;
      const url = buildUrl(`https://api.adzuna.com/v1/api/jobs/${country}/search/${page}`, {
        app_id: appId,
        app_key: appKey,
        results_per_page: PAGE_SIZE,
        what: query || undefined,
      });
      const { data } = await requestJson('adzuna', transport, url, {
        headers: { Accept: 'application/json' },
      }, { timeoutMs: DEFAULT_TIMEOUT_MS, secrets });
      const envelope = object(data);
      const results = envelope?.results;
      if (!Array.isArray(results)) {
        throw new BlockedSourceError('adzuna', 'Adzuna response did not contain a results array');
      }
      if (typeof envelope?.count === 'number') total = envelope.count;
      if (results.length === 0) break;
      for (const item of results) {
        if (listings.length >= MAX_RECORDS) break;
        const mapped = mapAdzunaJob(item);
        if (!mapped) { skipped += 1; continue; }
        listings.push(mapped);
      }
      if (listings.length >= MAX_RECORDS) {
        partial = total === null || listings.length < total;
        reason = partial ? `Adzuna record limit reached (${MAX_RECORDS})` : null;
        break;
      }
      if (results.length < PAGE_SIZE || (total !== null && listings.length >= total)) break;
      if (page === MAX_PAGES) {
        partial = true;
        reason = `Adzuna page limit reached (${MAX_PAGES})`;
      }
    }
    return { listings, partial, reason, pages, total, skipped };
  };
  return {
    id: 'adzuna',
    kind: 'aggregator_api',
    accessMethod: 'Adzuna Search API (app ID + key; commercial licence required)',
    requiresAuthorization: true,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}

function joobleDomain(country: string, env: Record<string, string | undefined>): string {
  const override = env[`JOOBLE_API_DOMAIN_${country.toUpperCase()}`];
  if (override) {
    const normalized = override.trim().toLowerCase();
    if (!/^(?:[a-z0-9-]+\.)?jooble\.org$/.test(normalized)) {
      throw new BlockedSourceError('jooble', 'Jooble domain override must be a jooble.org host');
    }
    return normalized;
  }
  const domains: Record<string, string> = {
    us: 'jooble.org', gb: 'uk.jooble.org', de: 'de.jooble.org', hu: 'hu.jooble.org',
    fr: 'fr.jooble.org', nl: 'nl.jooble.org', ca: 'ca.jooble.org', au: 'au.jooble.org',
    in: 'in.jooble.org', at: 'at.jooble.org', pl: 'pl.jooble.org', ie: 'ie.jooble.org',
    ch: 'ch.jooble.org', be: 'be.jooble.org', es: 'es.jooble.org', it: 'it.jooble.org',
    se: 'se.jooble.org', no: 'no.jooble.org', fi: 'fi.jooble.org', cz: 'cz.jooble.org',
    ro: 'ro.jooble.org', pt: 'pt.jooble.org', sg: 'sg.jooble.org', za: 'za.jooble.org',
  };
  const domain = domains[country];
  if (!domain) throw new BlockedSourceError('jooble', `No Jooble regional domain is configured for ${country.toUpperCase()}`);
  return domain;
}

function mapJoobleJob(item: unknown): RawListing | null {
  const job = object(item);
  if (!job) return null;
  const id = text(job.id);
  const title = text(job.title, 500);
  const url = text(job.link, 4_096);
  if (!id || !title || !url) return null;
  const meta = sourceMeta('Jooble', url);
  if (text(job.salary)) meta.salary_text = text(job.salary, 300);
  if (text(job.source)) meta.source_board = text(job.source, 200);
  if (text(job.type)) meta.original_employment_type = text(job.type, 100);
  return {
    id,
    source_id: 'jooble',
    title,
    company: text(job.company, 500) ?? '',
    location: text(job.location, 1_000) ?? '',
    description: text(job.snippet, 12_000) ?? '',
    url,
    postedAt: text(job.updated),
    last_verified_at: new Date().toISOString(),
    employmentType: text(job.type),
    source_meta: meta,
  };
}

/**
 * Jooble REST API uses country-specific keys and domains. The board slug is
 * "cc__keyword"; e.g. "hu__software-engineer". Jooble requires keywords.
 */
export function createJoobleAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = envOf(ctx);
    requireApproval('jooble', env, 'JOOBLE_COMMERCIAL_LICENSE_APPROVED');
    const { country, query } = countryAndQuery(ctx.board, 'jooble');
    if (!query) throw new BlockedSourceError('jooble', 'Jooble requires a non-empty search keyword');
    const apiKey = env[`JOOBLE_API_KEY_${country.toUpperCase()}`];
    if (!apiKey) {
      throw new BlockedSourceError('jooble', `Missing regional Jooble key (JOOBLE_API_KEY_${country.toUpperCase()})`);
    }
    const location = COUNTRY_NAMES[country];
    if (!location) throw new BlockedSourceError('jooble', `Unknown country code: ${country}`);
    const host = joobleDomain(country, env);
    const endpoint = `https://${host}/api/${encodeURIComponent(apiKey)}`;
    const transport = ctx.transport ?? fetch;
    const listings: RawListing[] = [];
    let pages = 0;
    let total: number | null = null;
    let skipped = 0;
    let partial = false;
    let reason: string | null = null;

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      pages += 1;
      const body = JSON.stringify({
        keywords: query,
        location,
        page,
        ResultOnPage: PAGE_SIZE,
        companysearch: false,
      });
      const { data } = await requestJson('jooble', transport, endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body,
      }, { timeoutMs: DEFAULT_TIMEOUT_MS, secrets: [apiKey] });
      const envelope = object(data);
      const results = envelope?.jobs;
      if (!Array.isArray(results)) {
        throw new BlockedSourceError('jooble', 'Jooble response did not contain a jobs array');
      }
      if (typeof envelope?.totalCount === 'number') total = envelope.totalCount;
      if (results.length === 0) break;
      for (const item of results) {
        if (listings.length >= MAX_RECORDS) break;
        const mapped = mapJoobleJob(item);
        if (!mapped) { skipped += 1; continue; }
        listings.push(mapped);
      }
      if (listings.length >= MAX_RECORDS) {
        partial = total === null || listings.length < total;
        reason = partial ? `Jooble record limit reached (${MAX_RECORDS})` : null;
        break;
      }
      if (results.length < PAGE_SIZE || (total !== null && listings.length >= total)) break;
      if (page === MAX_PAGES) {
        partial = true;
        reason = `Jooble page limit reached (${MAX_PAGES})`;
      }
    }
    return { listings, partial, reason, pages, total, skipped };
  };
  return {
    id: 'jooble',
    kind: 'aggregator_api',
    accessMethod: 'Jooble REST API (country-specific key; commercial terms must be approved)',
    requiresAuthorization: true,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}

function mapRemoteOkJob(item: unknown): RawListing | null {
  const job = object(item);
  if (!job) return null;
  const id = text(job.id);
  const title = text(job.position, 500);
  const url = text(job.url, 4_096);
  if (!id || !title || !url || !text(job.company)) return null;
  const meta = sourceMeta('Remote OK', url);
  const tags = Array.isArray(job.tags) ? job.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 40) : [];
  if (tags.length) meta.tags = tags;
  if (typeof job.salary_min === 'number') meta.salary_min = job.salary_min;
  if (typeof job.salary_max === 'number') meta.salary_max = job.salary_max;
  return {
    id,
    source_id: 'remoteok',
    title,
    company: text(job.company, 500) ?? '',
    location: text(job.location, 1_000) ?? 'Remote',
    description: text(job.description, 12_000) ?? '',
    url,
    postedAt: text(job.date),
    last_verified_at: new Date().toISOString(),
    source_meta: meta,
  };
}

/**
 * Remote OK's public JSON feed is no-key, but the adapter is still disabled
 * unless Meridian has documented that its intended commercial display model
 * has been approved. The source must be attributed and linked on every listing.
 */
export function createRemoteOkAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = envOf(ctx);
    requireApproval('remoteok', env, 'REMOTEOK_AGGREGATOR_APPROVED');
    const transport = ctx.transport ?? fetch;
    const { data } = await requestJson('remoteok', transport, 'https://remoteok.com/api', {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MeridianJobDiscovery/1.0',
      },
    }, { timeoutMs: DEFAULT_TIMEOUT_MS });
    if (!Array.isArray(data)) {
      throw new BlockedSourceError('remoteok', 'Remote OK response was not a JSON array');
    }
    const listings: RawListing[] = [];
    let skipped = 0;
    for (const item of data) {
      if (listings.length >= MAX_RECORDS) break;
      const mapped = mapRemoteOkJob(item);
      if (!mapped) { skipped += 1; continue; }
      listings.push(mapped);
    }
    return {
      listings,
      partial: data.length > MAX_RECORDS,
      reason: data.length > MAX_RECORDS ? `Remote OK record limit reached (${MAX_RECORDS})` : null,
      pages: 1,
      total: data.length - skipped,
      skipped,
    };
  };
  return {
    id: 'remoteok',
    kind: 'aggregator_api',
    accessMethod: 'Remote OK public JSON feed (attribution and original-post link required)',
    requiresAuthorization: false,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}

function mapArbeitnowJob(item: unknown): RawListing | null {
  const job = object(item);
  if (!job) return null;
  const id = text(job.slug ?? job.id);
  const title = text(job.title, 500);
  const url = text(job.url, 4_096);
  if (!id || !title || !url) return null;
  const meta = sourceMeta('Arbeitnow', url);
  if (Array.isArray(job.tags)) meta.tags = job.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 40);
  if (typeof job.remote === 'boolean') meta.remote = job.remote;
  return {
    id,
    source_id: 'arbeitnow',
    title,
    company: text(job.company_name, 500) ?? '',
    location: text(job.location, 1_000) ?? '',
    description: text(job.description, 12_000) ?? '',
    url,
    postedAt: text(job.created_at),
    last_verified_at: new Date().toISOString(),
    source_meta: meta,
  };
}

/** Arbeitnow API adapter. Kept off until commercial reuse is explicitly approved. */
export function createArbeitnowAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = envOf(ctx);
    requireApproval('arbeitnow', env, 'ARBEITNOW_API_REUSE_APPROVED');
    const transport = ctx.transport ?? fetch;
    const listings: RawListing[] = [];
    let pages = 0;
    let skipped = 0;
    let partial = false;
    let reason: string | null = null;
    const total: number | null = null;

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      pages += 1;
      const url = buildUrl('https://www.arbeitnow.com/api/job-board-api', { page });
      const { data } = await requestJson('arbeitnow', transport, url, {
        headers: { Accept: 'application/json', 'User-Agent': 'MeridianJobDiscovery/1.0' },
      }, { timeoutMs: DEFAULT_TIMEOUT_MS });
      const envelope = object(data);
      const results = envelope?.data;
      if (!Array.isArray(results)) {
        throw new BlockedSourceError('arbeitnow', 'Arbeitnow response did not contain a data array');
      }
      if (results.length === 0) break;
      for (const item of results) {
        if (listings.length >= MAX_RECORDS) break;
        const mapped = mapArbeitnowJob(item);
        if (!mapped) { skipped += 1; continue; }
        listings.push(mapped);
      }
      const links = object(envelope?.links);
      if (listings.length >= MAX_RECORDS) {
        partial = true;
        reason = `Arbeitnow record limit reached (${MAX_RECORDS})`;
        break;
      }
      if (!links?.next) break;
      if (page === MAX_PAGES) {
        partial = true;
        reason = `Arbeitnow page limit reached (${MAX_PAGES})`;
      }
    }
    return { listings, partial, reason, pages, total, skipped };
  };
  return {
    id: 'arbeitnow',
    kind: 'aggregator_api',
    accessMethod: 'Arbeitnow Job Board API (link back required; commercial reuse approval required)',
    requiresAuthorization: false,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}


/**
 * Workable's public careers endpoint returns only the account's published
 * jobs. Each account is registered as an operator-managed source whose board
 * value is the Workable subdomain. Commercial reuse remains blocked until
 * written permission has been confirmed and WORKABLE_COMMERCIAL_USE_APPROVED
 * is explicitly enabled by an operator.
 */
const WORKABLE_MAX_RECORDS = 250;
const WORKABLE_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

function publicHttpsUrl(value: unknown): string | undefined {
  const candidate = text(value, 4_096);
  if (!candidate) return undefined;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function mapWorkableJob(item: unknown, accountName: string): RawListing | null {
  const job = object(item);
  if (!job) return null;

  const id = text(job.shortcode, 200) ?? text(job.code, 200) ?? text(job.id, 200);
  const title = text(job.title, 500);
  // Public Workable payloads expose a shortlink to the hosted listing and
  // separate application/page URLs. Prefer the public shortlink.
  const url = publicHttpsUrl(job.shortlink)
    ?? publicHttpsUrl(job.url)
    ?? publicHttpsUrl(job.application_url);
  if (!id || !title || !url) return null;

  const country = text(job.country, 200);
  const region = text(job.state, 200);
  const city = text(job.city, 200);
  const locationObject = object(job.location);
  const location = [
    city ?? text(locationObject?.city, 200),
    region ?? text(locationObject?.region, 200),
    country ?? text(locationObject?.country, 200),
  ].filter((part): part is string => Boolean(part)).join(', ');

  const workplaceType = text(job.workplace_type, 80)?.toLowerCase();
  const telecommuting = typeof job.telecommuting === 'boolean' ? job.telecommuting : undefined;
  const meta = sourceMeta('Workable', url);
  if (text(job.code, 200)) meta.job_code = text(job.code, 200);
  if (text(job.department, 300)) meta.department = text(job.department, 300);
  if (text(job.industry, 200)) meta.industry = text(job.industry, 200);
  if (text(job.function, 200)) meta.function = text(job.function, 200);
  if (text(job.experience, 200)) meta.experience = text(job.experience, 200);
  if (text(job.education, 200)) meta.education = text(job.education, 200);
  if (workplaceType) meta.workplace_type = workplaceType;
  if (telecommuting !== undefined) meta.telecommuting = telecommuting;

  const salary = object(job.salary);
  if (typeof salary?.salary_from === 'number') meta.salary_min = salary.salary_from;
  if (typeof salary?.salary_to === 'number') meta.salary_max = salary.salary_to;
  if (text(salary?.salary_currency, 12)) meta.salary_currency = text(salary?.salary_currency, 12);

  const description = text(job.description, 12_000) ?? '';
  const publishedAt = text(job.published_on, 100) ?? text(job.created_at, 100);

  return {
    id,
    source_id: 'workable',
    title,
    company: accountName,
    location,
    description,
    url,
    postedAt: publishedAt,
    last_verified_at: new Date().toISOString(),
    employmentType: text(job.employment_type, 100),
    source_meta: meta,
  };
}

/**
 * Workable public careers API.
 *
 * The source board is the account subdomain (for example "acme"). A single
 * bounded request returns public/published jobs and optional descriptions.
 * The adapter never calls the authenticated SPI endpoints and does not
 * retrieve draft, closed, archived or confidential jobs.
 */
export function createWorkableAdapter(): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = envOf(ctx);
    requireApproval('workable', env, 'WORKABLE_COMMERCIAL_USE_APPROVED');

    const subdomain = ctx.board.trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain)) {
      throw new BlockedSourceError('workable', 'Board must be a valid Workable account subdomain');
    }

    const transport = ctx.transport ?? fetch;
    const url = buildUrl(
      `https://www.workable.com/api/accounts/${encodeURIComponent(subdomain)}`,
      { details: 'true' },
    );
    const { data } = await requestJson('workable', transport, url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MeridianJobDiscovery/1.0',
      },
    }, {
      timeoutMs: DEFAULT_TIMEOUT_MS,
      maxResponseBytes: WORKABLE_MAX_RESPONSE_BYTES,
      // Workable documents this public careers endpoint with curl -L. Only
      // its two official public hosts are allowed; all other provider redirects
      // remain rejected by requestJson.
      allowedRedirectHosts: ['www.workable.com', 'apply.workable.com'],
    });

    const account = object(data);
    const jobs = account?.jobs;
    if (!Array.isArray(jobs)) {
      throw new BlockedSourceError('workable', 'Public careers response did not contain a jobs array');
    }

    const accountName = text(account?.name, 500) ?? text(ctx.company, 500) ?? 'Workable employer';
    const listings: RawListing[] = [];
    let skipped = 0;
    for (const item of jobs) {
      if (listings.length >= WORKABLE_MAX_RECORDS) break;
      const mapped = mapWorkableJob(item, accountName);
      if (!mapped) {
        skipped += 1;
        continue;
      }
      listings.push(mapped);
    }

    const partial = jobs.length > WORKABLE_MAX_RECORDS;
    return {
      listings,
      partial,
      reason: partial ? `Workable public job record limit reached (${WORKABLE_MAX_RECORDS})` : null,
      pages: 1,
      total: jobs.length,
      skipped,
    };
  };

  return {
    id: 'workable',
    kind: 'aggregator_api',
    accessMethod: 'Workable public careers API (published jobs only; commercial permission required)',
    requiresAuthorization: false,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}
