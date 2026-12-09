/**
 * Mission012 Phase 3 — USAJOBS adapter tests.
 *
 * All fixtures are SYNTHETIC and modeled on the official USAJOBS Search API
 * response shape (https://developer.usajobs.gov/). Credentials are injected
 * via the fetch context environment; no real network access occurs.
 */

import { describe, it, expect } from 'vitest';
import { createUsajobsAdapter, USAJOBS_BASE_URL } from '../src/lib/jobs/usajobs';
import { ProviderHttpError } from '../src/lib/jobs/provider-http';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';
import {
  errorResponse,
  fixedTransport,
  hangingTransport,
  jsonResponse,
  queuedTransport,
  urlString,
  type MockTransport,
} from './helpers/provider-mocks';

const CREDS = { USAJOBS_API_KEY: 'super-secret-key-1234', USAJOBS_USER_AGENT: 'dev@example.com' };
const FAST_RETRY = { maxAttempts: 2, backoffMs: 0 };

function item(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const { MatchedObjectId, ...descriptorOverrides } = overrides;
  return {
    MatchedObjectId: MatchedObjectId ?? '123456700',
    MatchedObjectDescriptor: {
      PositionTitle: 'IT Specialist',
      OrganizationName: 'Department of Commerce',
      PositionLocationDisplay: 'Washington, DC',
      PositionURI: 'https://www.usajobs.gov/job/123456700',
      PublicationStartDate: '2026-11-01T00:00:00',
      JobSummary: 'Summary of the role.',
      MajorDuties: 'Perform duties.',
      PositionRemuneration: [{ MinimumSalary: '70000', MaximumSalary: '90000', RateIntervalCode: 'Year' }],
      JobCategory: [{ Code: '2210' }],
      ...descriptorOverrides,
    },
  };
}

function envelope(items: unknown[], countAll: number, count?: number): unknown {
  return {
    LanguageCode: 'EN',
    SearchResult: {
      SearchResultCount: count ?? items.length,
      SearchResultCountAll: countAll,
      SearchResultItems: items,
      UserArea: { NumberOfPages: '1' },
    },
  };
}

describe('USAJOBS adapter — authentication and configuration', () => {
  it('fails clearly when the API key is missing', async () => {
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await expect(
      adapter.fetch({ board: 'united-states', company: 'OPM', transport: fixedTransport({ body: envelope([], 0) }), env: {} }),
    ).rejects.toThrow(BlockedSourceError);
  });

  it('fails clearly when the contact email (User-Agent) is missing', async () => {
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await expect(
      adapter.fetch({
        board: 'united-states',
        company: 'OPM',
        transport: fixedTransport({ body: envelope([], 0) }),
        env: { USAJOBS_API_KEY: 'key-1234' },
      }),
    ).rejects.toThrow(/User-Agent|contact email/);
  });

  it('sends the required Host, User-Agent and Authorization-Key headers', async () => {
    let capturedInit: RequestInit | undefined;
    const transport: MockTransport = async (_url, init) => {
      capturedInit = init;
      return jsonResponse(envelope([], 0));
    };
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.Host).toBe('data.usajobs.gov');
    expect(headers['User-Agent']).toBe('dev@example.com');
    expect(headers['Authorization-Key']).toBe('super-secret-key-1234');
  });
});

describe('USAJOBS adapter — successful retrieval', () => {
  it('maps a listing to the raw-listing shape with preserved source facts', async () => {
    const transport = fixedTransport({ body: envelope([item()], 1) });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });

    expect(result.partial).toBe(false);
    const raw = result.listings[0];
    expect(raw.id).toBe('123456700');
    expect(raw.title).toBe('IT Specialist');
    expect(raw.url).toBe('https://www.usajobs.gov/job/123456700');
    expect(raw.location).toBe('Washington, DC');
    expect(raw.description).toContain('Summary of the role.');
    expect(raw.description).toContain('Perform duties.');
    expect(raw.postedAt).toBe('2026-11-01T00:00:00');
    const comp = raw.compensation as Record<string, unknown>;
    expect(comp.min).toBe('70000');
    expect(comp.max).toBe('90000');
    expect(comp.period).toBe('Year');
    const meta = raw.source_meta as Record<string, unknown>;
    expect(meta.agency).toBe('Department of Commerce');
    expect(meta.occupational_series).toBe('2210');
  });

  it('sends Keyword, ResultsPerPage, Page and Fields=Full to the official endpoint', async () => {
    let requestedUrl = '';
    const transport: MockTransport = async (input) => {
      requestedUrl = urlString(input);
      return jsonResponse(envelope([], 0));
    };
    const adapter = createUsajobsAdapter({ keyword: 'engineer', ...FAST_RETRY });
    await adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(requestedUrl.startsWith(`${USAJOBS_BASE_URL}/api/search`)).toBe(true);
    const params = new URL(requestedUrl).searchParams;
    expect(params.get('Keyword')).toBe('engineer');
    expect(params.get('ResultsPerPage')).toBe('100');
    expect(params.get('Page')).toBe('1');
    expect(params.get('Fields')).toBe('Full');
  });
});

describe('USAJOBS adapter — pagination and completeness', () => {
  it('reads multiple pages until a short page ends the sequence', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => item({ MatchedObjectId: `id-${i}` }));
    const page2 = Array.from({ length: 50 }, (_, i) => item({ MatchedObjectId: `id2-${i}` }));
    const transport = queuedTransport([
      { body: envelope(page1, 150, 100) },
      { body: envelope(page2, 150, 50) },
    ]);
    const adapter = createUsajobsAdapter({ maxRecords: 1000, ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(result.listings).toHaveLength(150);
    expect(result.pages).toBe(2);
    expect(result.partial).toBe(false);
  });

  it('reports a partial result when the 10,000 result cap truncates a query', async () => {
    const page = Array.from({ length: 100 }, (_, i) => item({ MatchedObjectId: `id-${i}` }));
    const transport = fixedTransport({ body: envelope(page, 10000, 100) });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(result.partial).toBe(true);
    expect(result.reason).toMatch(/10,000 result cap/);
  });

  it('returns an empty result set without error', async () => {
    const transport = fixedTransport({ body: envelope([], 0) });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(result.listings).toHaveLength(0);
    expect(result.partial).toBe(false);
  });
});

describe('USAJOBS adapter — duplicates and malformed records', () => {
  it('skips duplicate MatchedObjectIds within a fetch', async () => {
    const transport = fixedTransport({
      body: envelope([item({ MatchedObjectId: 'dup' }), item({ MatchedObjectId: 'dup' }), item({ MatchedObjectId: 'other' })], 3),
    });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(result.listings).toHaveLength(2);
  });

  it('skips malformed records and reports the skipped count', async () => {
    const transport = fixedTransport({
      body: envelope([item(), { MatchedObjectDescriptor: { PositionTitle: 'no id' } }, null], 3),
    });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(result.listings).toHaveLength(1);
    expect(result.skipped).toBe(2);
  });

  it('handles missing optional fields safely', async () => {
    const minimal = {
      MatchedObjectId: 'min-1',
      MatchedObjectDescriptor: { PositionTitle: 'Minimal Role', PositionURI: 'https://www.usajobs.gov/job/min-1' },
    };
    const transport = fixedTransport({ body: envelope([minimal], 1) });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    const raw = result.listings[0];
    expect(raw.id).toBe('min-1');
    expect(raw.description).toBe('');
    expect(raw.postedAt).toBeUndefined();
    expect(raw.compensation).toBeUndefined();
  });
});

describe('USAJOBS adapter — error handling and credential hygiene', () => {
  it('fails on HTTP 401 (invalid credentials) without retrying', async () => {
    let calls = 0;
    const transport: MockTransport = async () => {
      calls += 1;
      return errorResponse(401);
    };
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS })).rejects.toThrow(ProviderHttpError);
    expect(calls).toBe(1);
  });

  it('fails on HTTP 403 without retrying', async () => {
    const transport = fixedTransport({ status: 403 });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS })).rejects.toThrow(/HTTP 403/);
  });

  it('fails on HTTP 404', async () => {
    const transport = fixedTransport({ status: 404 });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS })).rejects.toThrow(/HTTP 404/);
  });

  it('retries HTTP 429 then succeeds', async () => {
    const transport = queuedTransport([{ status: 429 }, { body: envelope([item()], 1) }]);
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const listings = await adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(listings).toHaveLength(1);
  });

  it('retries HTTP 5xx then succeeds', async () => {
    const transport = queuedTransport([{ status: 502 }, { body: envelope([item()], 1) }]);
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const listings = await adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(listings).toHaveLength(1);
  });

  it('handles a request timeout as a transient failure', async () => {
    const transport = hangingTransport();
    const adapter = createUsajobsAdapter({ timeoutMs: 10, maxAttempts: 2, backoffMs: 0 });
    await expect(adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS })).rejects.toThrow(ProviderHttpError);
  });

  it('never exposes the API key or contact email in error messages', async () => {
    const transport = fixedTransport({ status: 401 });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const error = await adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS }).catch((e) => e);
    expect(error).toBeInstanceOf(ProviderHttpError);
    const message = (error as Error).message;
    expect(message).not.toContain('super-secret-key-1234');
    expect(message).not.toContain('dev@example.com');
  });

  it('throws on malformed JSON', async () => {
    const transport = fixedTransport({ text: 'not-json', status: 200 });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS })).rejects.toThrow(/malformed JSON/);
  });

  it('throws on an unexpected response structure', async () => {
    const transport = fixedTransport({ body: { nope: true } });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS })).rejects.toThrow(BlockedSourceError);
  });

  it('rejects an oversized response', async () => {
    const transport = fixedTransport({ text: 'x'.repeat(2 * 1024 * 1024), status: 200 });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY, maxResponseBytes: 1024 });
    await expect(adapter.fetch({ board: 'united-states', company: 'OPM', transport, env: CREDS })).rejects.toThrow(/byte limit/);
  });

  it('preserves an invalid timestamp verbatim without crashing', async () => {
    const bad = item({ PublicationStartDate: 'not-a-date' });
    const transport = fixedTransport({ body: envelope([bad], 1) });
    const adapter = createUsajobsAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'united-states', company: 'OPM', transport, env: CREDS });
    expect(result.listings[0].postedAt).toBe('not-a-date');
  });
});
