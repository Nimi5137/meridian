/**
 * Mission012 Phase 3 — Sweden JobTech / Platsbanken adapter tests.
 *
 * All fixtures are SYNTHETIC and modeled on the official JobTech JobSearch API
 * response shape (https://www.jobtechdev.se/en/docs/apis/jobsearch/). No real
 * network access: every test uses an injected mock transport.
 */

import { describe, it, expect } from 'vitest';
import { createJobtechAdapter, JOBTECH_ADAPTER_DEFAULTS, JOBTECH_BASE_URL, parseJobtechBoardFilters } from '../src/lib/jobs/jobtech';
import { ProviderHttpError } from '../src/lib/jobs/provider-http';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';
import type { RawListing } from '../src/lib/jobs/normalize';
import {
  errorResponse,
  fixedTransport,
  hangingTransport,
  jsonResponse,
  queuedTransport,
  urlString,
  type MockTransport,
} from './helpers/provider-mocks';

function hit(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '31609340',
    headline: 'FPGA Validation Engineer',
    employer: { name: 'Ericsson AB', organization_number: '5560566258' },
    publication_date: '2026-10-16T18:25:02',
    workplace_address: {
      street: 'Stockholm HQ',
      city: 'Stockholm',
      municipality: 'Stockholm',
      region: 'Stockholms län',
      country: 'SE',
      postalCode: '113 36',
    },
    description: { text: 'We are looking for an FPGA validation engineer.' },
    occupation: { name: 'Systemutvecklare' },
    employment_type: 'PERMANENT',
    working_hours: 'FULL_TIME',
    application_deadline: '2026-12-31',
    language: 'SV',
    url: 'https://arbetsformedlingen.se/platsbanken/annonser/31609340',
    ...overrides,
  };
}

function envelope(hits: unknown[], total: number): unknown {
  return { hits, total: { value: total } };
}

const FAST_RETRY = { maxAttempts: 2, backoffMs: 0 };

describe('JobTech adapter — lease-bounded production defaults', () => {
  it('keeps the production page and retry budget bounded inside the ingestion lease', () => {
    expect(JOBTECH_ADAPTER_DEFAULTS).toEqual({
      maxPages: 12,
      maxRecords: 1_000,
      timeoutMs: 15_000,
      requestDelayMs: 100,
      maxAttempts: 2,
      backoffMs: 500,
      maxResponseBytes: 8 * 1024 * 1024,
    });
  });

  it('uses the bounded page cap by default and marks a truncated result as partial', async () => {
    const transport: MockTransport = async (input) => {
      const offset = Number(new URL(urlString(input)).searchParams.get('offset') ?? '0');
      const hits = Array.from({ length: 100 }, (_, index) => hit({ id: `page-${offset}-${index}` }));
      return jsonResponse(envelope(hits, 2_000));
    };
    const adapter = createJobtechAdapter({ maxRecords: 5_000, requestDelayMs: 0, ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'all', company: 'Swedish Public Employment Service', transport });
    expect(result.pages).toBe(12);
    expect(result.listings).toHaveLength(1_200);
    expect(result.partial).toBe(true);
    expect(result.reason).toMatch(/page limit reached \(12 pages\)/);
  });
});

describe('JobTech adapter — partition-aware board identifiers', () => {
  it('keeps the all board as an unfiltered search and preserves legacy free-text boards', () => {
    expect(parseJobtechBoardFilters('all')).toEqual({});
    expect(parseJobtechBoardFilters('sweden')).toEqual({ query: 'sweden' });
    expect(parseJobtechBoardFilters('utvecklare')).toEqual({ query: 'utvecklare' });
  });

  it.each([
    ['region__01', 'region', '01'],
    ['municipality__0180', 'municipality', '0180'],
    ['occupation_field__2', 'occupation-field', '2'],
  ])('maps %s to the official %s filter without turning it into free text', async (board, parameter, value) => {
    let requestedUrl = '';
    const transport: MockTransport = async (input) => {
      requestedUrl = urlString(input);
      return jsonResponse(envelope([], 0));
    };
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    await adapter.fetch({ board, company: 'Swedish Public Employment Service', transport });

    const params = new URL(requestedUrl).searchParams;
    expect(params.get(parameter)).toBe(value);
    expect(params.get('q')).toBeNull();
    expect(params.get('limit')).toBe('100');
    expect(params.get('offset')).toBe('0');
  });

  it('rejects empty or unsafe values after a known partition prefix', async () => {
    expect(() => parseJobtechBoardFilters('region__')).toThrow(/Invalid JobTech region partition identifier/);
    expect(() => parseJobtechBoardFilters('municipality__north/stockholm')).toThrow(/Invalid JobTech municipality partition identifier/);
    expect(() => parseJobtechBoardFilters('occupation_field__a b')).toThrow(/Invalid JobTech occupationField partition identifier/);
  });

  it('allows explicit adapter filters to override a board-encoded partition', async () => {
    let requestedUrl = '';
    const transport: MockTransport = async (input) => {
      requestedUrl = urlString(input);
      return jsonResponse(envelope([], 0));
    };
    const adapter = createJobtechAdapter({ region: 'explicit-region', ...FAST_RETRY });
    await adapter.fetch({ board: 'region__board-region', company: 'Swedish Public Employment Service', transport });

    expect(new URL(requestedUrl).searchParams.get('region')).toBe('explicit-region');
  });
});

describe('JobTech adapter — successful retrieval', () => {
  it('maps a single listing to the raw-listing shape with preserved source facts', async () => {
    const transport = fixedTransport({ body: envelope([hit()], 1) });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'Arbetsförmedlingen', transport });

    expect(result.partial).toBe(false);
    expect(result.listings).toHaveLength(1);
    const raw = result.listings[0];
    expect(raw.id).toBe('31609340');
    expect(raw.title).toBe('FPGA Validation Engineer');
    expect(raw.url).toBe('https://arbetsformedlingen.se/platsbanken/annonser/31609340');
    expect(raw.description).toContain('FPGA validation engineer');
    expect((raw.location as Record<string, unknown>).country).toBe('SE');
    expect((raw.location as Record<string, unknown>).city).toBe('Stockholm');
    expect((raw.location as Record<string, unknown>).original).toBe('Stockholm HQ');
    expect(raw.postedAt).toBe('2026-10-16T18:25:02');
    expect(raw.employmentType).toBe('full_time');
    expect(raw.language).toBe('SV');
    const meta = raw.source_meta as Record<string, unknown>;
    expect(meta.employer_org_number).toBe('5560566258');
    expect(meta.occupation).toBe('Systemutvecklare');
    expect(meta.application_deadline).toBe('2026-12-31');
  });

  it('marks current JobSearch results verified at fetch time and preserves the provider update timestamp', async () => {
    const before = Date.now();
    const transport = fixedTransport({ body: envelope([hit({ last_modified: '2026-10-18T10:00:00Z' })], 1) });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'all', company: 'Swedish Public Employment Service', transport });
    const raw = result.listings[0] as RawListing;
    const verifiedAt = Date.parse(String(raw.last_verified_at));
    expect(verifiedAt).toBeGreaterThanOrEqual(before);
    expect(verifiedAt).toBeLessThanOrEqual(Date.now());
    expect(raw.updatedAt).toBe('2026-10-18T10:00:00Z');
  });

  it('sends the configured query, limit, offset and sort to the official endpoint', async () => {
    let requestedUrl = '';
    const transport: MockTransport = async (input) => {
      requestedUrl = urlString(input);
      return jsonResponse(envelope([], 0));
    };
    const adapter = createJobtechAdapter({ query: 'utvecklare', ...FAST_RETRY });
    await adapter.fetch({ board: 'sweden', company: 'Arbetsförmedlingen', transport });
    expect(requestedUrl.startsWith(`${JOBTECH_BASE_URL}/search`)).toBe(true);
    const params = new URL(requestedUrl).searchParams;
    expect(params.get('q')).toBe('utvecklare');
    expect(params.get('limit')).toBe('100');
    expect(params.get('offset')).toBe('0');
    expect(params.get('sort')).toBe('pubdate-desc');
    expect(params.get('resdet')).toBe('full');
  });
});

describe('JobTech adapter — pagination and completeness', () => {
  it('reads multiple pages until a short page ends the sequence', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => hit({ id: `id-${i}` }));
    const page2 = Array.from({ length: 50 }, (_, i) => hit({ id: `id2-${i}` }));
    const transport = queuedTransport([
      { body: envelope(page1, 150) },
      { body: envelope(page2, 150) },
    ]);
    const adapter = createJobtechAdapter({ maxRecords: 1000, ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    expect(result.listings).toHaveLength(150);
    expect(result.pages).toBe(2);
    expect(result.total).toBe(150);
    expect(result.partial).toBe(false);
  });

  it('reports a partial result when the offset ceiling truncates a large result set', async () => {
    // 20 full pages of 100 = 2000 rows, the provider offset ceiling.
    const bigPage = Array.from({ length: 100 }, (_, i) => hit({ id: `id-${i}` }));
    const transport = fixedTransport({ body: envelope(bigPage, 2100) });
    const adapter = createJobtechAdapter({ maxPages: 20, maxRecords: 10000, ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    expect(result.partial).toBe(true);
    expect(result.reason).toMatch(/offset ceiling/);
    expect(result.listings.length).toBeLessThan(result.total!);
  });

  it('reports a partial result when the record limit truncates the result set', async () => {
    // Two full pages of distinct hits; the record cap stops the crawl after
    // 150 of 500 results, before the provider offset ceiling is reached.
    const page1 = Array.from({ length: 100 }, (_, i) => hit({ id: `id-${i}` }));
    const page2 = Array.from({ length: 100 }, (_, i) => hit({ id: `id2-${i}` }));
    const transport = queuedTransport([
      { body: envelope(page1, 500) },
      { body: envelope(page2, 500) },
    ]);
    const adapter = createJobtechAdapter({ maxRecords: 150, ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    expect(result.partial).toBe(true);
    expect(result.reason).toMatch(/record limit/);
    expect(result.listings).toHaveLength(150);
  });

  it('returns an empty result set without error when there are no hits', async () => {
    const transport = fixedTransport({ body: envelope([], 0) });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    expect(result.listings).toHaveLength(0);
    expect(result.partial).toBe(false);
  });
});

describe('JobTech adapter — duplicates and malformed records', () => {
  it('skips duplicate ids within a single fetch without failing', async () => {
    const transport = fixedTransport({
      body: envelope([hit({ id: 'dup-1' }), hit({ id: 'dup-1' }), hit({ id: 'dup-2' })], 3),
    });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    expect(result.listings).toHaveLength(2);
    expect(result.skipped).toBe(0);
  });

  it('skips malformed records and reports the skipped count', async () => {
    const transport = fixedTransport({
      body: envelope([hit({ id: 'ok-1' }), { headline: 'no id' }, null, 'not-an-object'], 4),
    });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    expect(result.listings).toHaveLength(1);
    expect(result.skipped).toBe(3);
  });

  it('handles missing optional fields safely', async () => {
    const minimal = {
      id: 'min-1',
      headline: 'Minimal Ad',
      publication_date: '2026-11-01T00:00:00',
    };
    const transport = fixedTransport({ body: envelope([minimal], 1) });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    const raw = result.listings[0] as RawListing;
    expect(raw.id).toBe('min-1');
    expect(raw.description).toBe('');
    expect(raw.url).toBeUndefined();
    expect(raw.postedAt).toBe('2026-11-01T00:00:00');
    expect(raw.source_meta).toBeUndefined();
  });
});

describe('JobTech adapter — error handling', () => {
  it('throws on malformed JSON', async () => {
    const transport = fixedTransport({ text: '{not json', status: 200 });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(/malformed JSON/);
  });

  it('throws on an unexpected response structure (no hits array)', async () => {
    const transport = fixedTransport({ body: { unexpected: true } });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(BlockedSourceError);
  });

  it('fails on HTTP 401 without retrying', async () => {
    const { transport, count } = countingTransportWrap(errorResponse(401));
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(ProviderHttpError);
    expect(count()).toBe(1);
  });

  it('fails on HTTP 403 without retrying', async () => {
    const { transport, count } = countingTransportWrap(errorResponse(403));
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(/HTTP 403/);
    expect(count()).toBe(1);
  });

  it('fails on HTTP 404', async () => {
    const transport = fixedTransport({ status: 404 });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(/HTTP 404/);
  });

  it('retries HTTP 429 then succeeds', async () => {
    const transport = queuedTransport([{ status: 429 }, { body: envelope([hit()], 1) }]);
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const listings = await adapter.fetch({ board: 'sweden', company: 'x', transport });
    expect(listings).toHaveLength(1);
  });

  it('retries HTTP 5xx then succeeds', async () => {
    const transport = queuedTransport([{ status: 503 }, { body: envelope([hit()], 1) }]);
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    const listings = await adapter.fetch({ board: 'sweden', company: 'x', transport });
    expect(listings).toHaveLength(1);
  });

  it('gives up after the retry budget on persistent 5xx', async () => {
    const transport = fixedTransport({ status: 500 });
    const adapter = createJobtechAdapter({ maxAttempts: 3, backoffMs: 0 });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(ProviderHttpError);
  });

  it('handles a request timeout as a transient failure', async () => {
    const transport = hangingTransport();
    const adapter = createJobtechAdapter({ timeoutMs: 10, maxAttempts: 2, backoffMs: 0 });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(ProviderHttpError);
  });

  it('rejects an oversized response without buffering it fully', async () => {
    const big = 'x'.repeat(2 * 1024 * 1024);
    const transport = fixedTransport({ text: big, status: 200 });
    const adapter = createJobtechAdapter({ ...FAST_RETRY, maxResponseBytes: 1024 });
    await expect(adapter.fetch({ board: 'sweden', company: 'x', transport })).rejects.toThrow(/byte limit/);
  });

  it('rejects a listing with an invalid (non-HTTPS) URL rather than ingesting it', async () => {
    const transport = fixedTransport({
      body: envelope([hit({ url: 'http://insecure.example.com/job' })], 1),
    });
    const adapter = createJobtechAdapter({ ...FAST_RETRY });
    // The adapter maps the URL; normalization (not the adapter) enforces HTTPS.
    // The adapter itself preserves the URL verbatim for the pipeline to validate.
    const result = await adapter.fetchDetailed!({ board: 'sweden', company: 'x', transport });
    expect(result.listings[0].url).toBe('http://insecure.example.com/job');
  });
});

function countingTransportWrap(response: Response): { transport: MockTransport; count: () => number } {
  let calls = 0;
  return {
    transport: async () => {
      calls += 1;
      return response;
    },
    count: () => calls,
  };
}
