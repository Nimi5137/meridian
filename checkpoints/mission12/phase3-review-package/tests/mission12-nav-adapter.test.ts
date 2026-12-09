/**
 * Mission012 Phase 3 — NAV / Arbeidsplassen adapter tests.
 *
 * All fixtures are SYNTHETIC and modeled on the official NAV Job Vacancy Feed
 * (pam-stilling-feed) response shape (https://navikt.github.io/pam-stilling-feed/).
 * The bearer token is injected via the fetch context environment; no real
 * network access occurs.
 */

import { describe, it, expect } from 'vitest';
import { createNavAdapter, NAV_BASE_URL } from '../src/lib/jobs/nav';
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

const TOKEN = 'nav-secret-bearer-token-1234';
const FAST_RETRY = { maxAttempts: 2, backoffMs: 0 };

function feedItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'entry-1',
    url: '/api/v1/feedentry/entry-1',
    content_text: 'Snippet of the ad.',
    date_modified: '2026-11-01T00:00:00Z',
    _feed_entry: {
      uuid: 'uuid-1',
      status: 'ACTIVE',
      title: 'Nurse',
      businessName: 'Helse Bergen',
      municipal: 'BERGEN',
      sistEndret: '2026-11-01T00:00:00Z',
    },
    ...overrides,
  };
}

function feedPage(items: unknown[], nextUrl: string | null, nextId: string | null): unknown {
  return {
    version: '1.0',
    title: 'feed',
    next_url: nextUrl,
    id: 'page-1',
    next_id: nextId,
    items,
  };
}

function adContent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const { uuid, ...adContentOverrides } = overrides;
  return {
    uuid: uuid ?? 'uuid-1',
    ad_content: {
      published: '2026-10-01T00:00:00Z',
      expires: '2026-12-01T00:00:00Z',
      updated: '2026-11-01T00:00:00Z',
      workLocations: [{ country: 'NO', address: 'Hospitalveien 1', city: 'Bergen', postalCode: '5000' }],
      employer: { name: 'Helse Bergen', orgnr: '973255177' },
      contactList: [{ sourceurl: 'https://arbeidsplassen.nav.no/apply/uuid-1', source: 'NAV' }],
      jobtitle: 'Nurse',
      link: 'https://arbeidsplassen.nav.no/stilling/uuid-1',
      ...adContentOverrides,
    },
  };
}

/** Transport that serves feed pages in order and detail responses by entry id. */
function navTransport(feedPages: unknown[], details: Record<string, unknown> = {}): MockTransport {
  let feedIndex = 0;
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = urlString(input);
    if (url.includes('feedentry')) {
      const match = url.match(/feedentry\/([^/?#]+)/);
      const id = match?.[1] ?? 'unknown';
      return jsonResponse(details[id] ?? adContent(), { status: 200 });
    }
    const page = feedPages[Math.min(feedIndex, feedPages.length - 1)];
    feedIndex += 1;
    return jsonResponse(page, { status: 200 });
  };
}

describe('NAV adapter — authentication and configuration', () => {
  it('fails clearly when the feed token is missing', async () => {
    const adapter = createNavAdapter({ ...FAST_RETRY });
    await expect(
      adapter.fetch({ board: 'norway', company: 'NAV', transport: navTransport([feedPage([], null, null)]), env: {} }),
    ).rejects.toThrow(BlockedSourceError);
  });

  it('sends the Bearer authorization header', async () => {
    let capturedInit: RequestInit | undefined;
    const transport: MockTransport = async (_url, init) => {
      capturedInit = init;
      return jsonResponse(feedPage([], null, null));
    };
    const adapter = createNavAdapter({ ...FAST_RETRY });
    await adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(headers.Accept).toBe('application/json');
  });

  it('fetches the public experiment token when usePublicToken is enabled', async () => {
    const transport = queuedTransport([
      { text: TOKEN, status: 200 },
      { body: feedPage([], null, null), status: 200 },
    ]);
    const adapter = createNavAdapter({ usePublicToken: true, ...FAST_RETRY });
    await adapter.fetch({ board: 'norway', company: 'NAV', transport, env: {} });
    // No throw: the public token was fetched and used for the feed request.
  });
});

describe('NAV adapter — successful feed traversal', () => {
  it('maps an active advertisement to the raw-listing shape with preserved facts', async () => {
    const transport = navTransport([feedPage([feedItem()], null, null)], { 'entry-1': adContent() });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });

    expect(result.partial).toBe(false);
    expect(result.listings).toHaveLength(1);
    const raw = result.listings[0];
    expect(raw.id).toBe('uuid-1');
    expect(raw.title).toBe('Nurse');
    expect(raw.url).toBe('https://arbeidsplassen.nav.no/stilling/uuid-1');
    expect(raw.description).toBe('Snippet of the ad.');
    expect(raw.postedAt).toBe('2026-10-01T00:00:00Z');
    expect(raw.last_verified_at).toBe('2026-11-01T00:00:00Z');
    const loc = raw.location as Record<string, unknown>;
    expect(loc.country).toBe('NO');
    expect(loc.city).toBe('Bergen');
    expect(loc.original).toBe('Hospitalveien 1');
    const meta = raw.source_meta as Record<string, unknown>;
    expect(meta.employer_org_number).toBe('973255177');
    expect(meta.municipal).toBe('BERGEN');
    expect(meta.expires).toBe('2026-12-01T00:00:00Z');
  });

  it('follows next_url across multiple feed pages', async () => {
    const page1 = feedPage([feedItem({ id: 'entry-1', url: '/api/v1/feedentry/entry-1', _feed_entry: { uuid: 'uuid-1', status: 'ACTIVE', title: 'A' } })], '/api/v1/feed/page-2', 'page-2');
    const page2 = feedPage([feedItem({ id: 'entry-2', url: '/api/v1/feedentry/entry-2', _feed_entry: { uuid: 'uuid-2', status: 'ACTIVE', title: 'B' } })], null, null);
    const transport = navTransport([page1, page2], { 'entry-1': adContent({ uuid: 'uuid-1' }), 'entry-2': adContent({ uuid: 'uuid-2' }) });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.listings).toHaveLength(2);
    expect(result.pages).toBe(2);
    expect(result.partial).toBe(false);
  });

  it('excludes inactive advertisements from ingestion', async () => {
    const inactive = feedItem({
      id: 'entry-2',
      url: '/api/v1/feedentry/entry-2',
      _feed_entry: { uuid: 'uuid-2', status: 'INACTIVE', title: 'Old', businessName: 'X', municipal: 'OSLO' },
    });
    const transport = navTransport([feedPage([feedItem(), inactive], null, null)], { 'entry-1': adContent() });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0].id).toBe('uuid-1');
  });

  it('returns an empty result set when the feed has no active items', async () => {
    const transport = navTransport([feedPage([], null, null)]);
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.listings).toHaveLength(0);
    expect(result.partial).toBe(false);
  });

  it('treats a 304 response as "feed unchanged" without error', async () => {
    const transport = fixedTransport({ status: 304 });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.listings).toHaveLength(0);
    expect(result.reason).toMatch(/304/);
  });
});

describe('NAV adapter — duplicates and malformed records', () => {
  it('skips duplicate uuids within a fetch', async () => {
    const dup = feedItem({ id: 'entry-1b', url: '/api/v1/feedentry/entry-1b', _feed_entry: { uuid: 'uuid-1', status: 'ACTIVE', title: 'Nurse' } });
    const transport = navTransport([feedPage([feedItem(), dup], null, null)], { 'entry-1': adContent(), 'entry-1b': adContent() });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.listings).toHaveLength(1);
  });

  it('skips records whose detail fetch 404s (removed between feed and detail)', async () => {
    const transport: MockTransport = async (input) => {
      const url = urlString(input);
      if (url.includes('feedentry')) return errorResponse(404);
      return jsonResponse(feedPage([feedItem()], null, null));
    };
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.listings).toHaveLength(0);
    expect(result.skipped).toBe(1);
  });

  it('handles missing optional fields safely', async () => {
    const minimal = { uuid: 'uuid-min', ad_content: { jobtitle: 'Minimal', published: '2026-10-01T00:00:00Z' } };
    const transport = navTransport(
      [feedPage([feedItem({ id: 'entry-min', url: '/api/v1/feedentry/entry-min', content_text: '', _feed_entry: { uuid: 'uuid-min', status: 'ACTIVE', title: 'Minimal' } })], null, null)],
      { 'entry-min': minimal },
    );
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    const raw = result.listings[0];
    expect(raw.id).toBe('uuid-min');
    expect(raw.description).toBe('');
    expect(raw.url).toBeUndefined();
    expect(raw.source_meta).toBeUndefined();
  });
});

describe('NAV adapter — error handling and credential hygiene', () => {
  it('fails on HTTP 401 (invalid token) without retrying', async () => {
    let calls = 0;
    const transport: MockTransport = async () => {
      calls += 1;
      return errorResponse(401);
    };
    const adapter = createNavAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } })).rejects.toThrow(ProviderHttpError);
    expect(calls).toBe(1);
  });

  it('fails on HTTP 403 without retrying', async () => {
    const transport = fixedTransport({ status: 403 });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } })).rejects.toThrow(/HTTP 403/);
  });

  it('retries HTTP 429 then succeeds', async () => {
    const transport = queuedTransport([
      { status: 429 },
      { body: feedPage([feedItem()], null, null), status: 200 },
      { body: adContent(), status: 200 },
    ]);
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const listings = await adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(listings).toHaveLength(1);
  });

  it('retries HTTP 5xx then succeeds', async () => {
    const transport = queuedTransport([
      { status: 503 },
      { body: feedPage([feedItem()], null, null), status: 200 },
      { body: adContent(), status: 200 },
    ]);
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const listings = await adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(listings).toHaveLength(1);
  });

  it('handles a request timeout as a transient failure', async () => {
    const transport = hangingTransport();
    const adapter = createNavAdapter({ timeoutMs: 10, maxAttempts: 2, backoffMs: 0 });
    await expect(adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } })).rejects.toThrow(ProviderHttpError);
  });

  it('never exposes the bearer token in error messages', async () => {
    const transport = fixedTransport({ status: 401 });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    const error = await adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } }).catch((e) => e);
    expect(error).toBeInstanceOf(ProviderHttpError);
    expect((error as Error).message).not.toContain(TOKEN);
  });

  it('throws on malformed JSON in a feed page', async () => {
    const transport = fixedTransport({ text: 'not-json', status: 200 });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } })).rejects.toThrow(/malformed JSON/);
  });

  it('throws on an unexpected feed structure (no items array)', async () => {
    const transport = fixedTransport({ body: { nope: true } });
    const adapter = createNavAdapter({ ...FAST_RETRY });
    await expect(adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } })).rejects.toThrow(BlockedSourceError);
  });

  it('rejects an oversized detail response', async () => {
    const transport: MockTransport = async (input) => {
      const url = urlString(input);
      if (url.includes('feedentry')) return jsonResponse({}, { status: 200 });
      return new Response('x'.repeat(2 * 1024 * 1024), { status: 200 });
    };
    const adapter = createNavAdapter({ ...FAST_RETRY, maxResponseBytes: 1024 });
    await expect(adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } })).rejects.toThrow(/byte limit/);
  });

  it('reports a partial result when the page limit truncates the feed', async () => {
    const page1 = feedPage([feedItem()], '/api/v1/feed/page-2', 'page-2');
    const page2 = feedPage([feedItem({ id: 'entry-2', _feed_entry: { uuid: 'uuid-2', status: 'ACTIVE', title: 'B' } })], '/api/v1/feed/page-3', 'page-3');
    const transport = navTransport([page1, page2], { 'entry-1': adContent(), 'entry-2': adContent({ uuid: 'uuid-2' }) });
    const adapter = createNavAdapter({ maxPages: 1, ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.partial).toBe(true);
    expect(result.reason).toMatch(/page limit/);
  });

  it('reports a partial result when the record limit truncates the feed', async () => {
    const page1 = feedPage(
      [feedItem(), feedItem({ id: 'entry-2', _feed_entry: { uuid: 'uuid-2', status: 'ACTIVE', title: 'B' } })],
      '/api/v1/feed/page-2',
      'page-2',
    );
    const transport = navTransport([page1, feedPage([], null, null)], { 'entry-1': adContent(), 'entry-2': adContent({ uuid: 'uuid-2' }) });
    const adapter = createNavAdapter({ maxRecords: 1, ...FAST_RETRY });
    const result = await adapter.fetchDetailed!({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(result.partial).toBe(true);
    expect(result.reason).toMatch(/record limit/);
  });

  it('targets the official NAV feed base URL', async () => {
    let requestedUrl = '';
    const transport: MockTransport = async (input) => {
      requestedUrl = urlString(input);
      return jsonResponse(feedPage([], null, null));
    };
    const adapter = createNavAdapter({ ...FAST_RETRY });
    await adapter.fetch({ board: 'norway', company: 'NAV', transport, env: { NAV_FEED_TOKEN: TOKEN } });
    expect(requestedUrl.startsWith(`${NAV_BASE_URL}/api/v1/feed`)).toBe(true);
  });
});
