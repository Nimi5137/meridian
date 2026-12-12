import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  listAdapters,
  getAdapter,
  registerAdapter,
  createJsonFeedAdapter,
  BlockedSourceError,
  type SourceAdapter,
} from '../src/lib/jobs/sources';

afterEach(() => {
  vi.unstubAllGlobals();
});

function greenhouseResponse(): Response {
  return new Response(
    JSON.stringify({
      jobs: [
        { id: 1, title: 'Engineer', absolute_url: 'https://example.com/job/1', location: { name: 'London' }, content: 'Desc', updated_at: '2026-11-01' },
      ],
    }),
    { headers: { 'content-type': 'application/json' } },
  );
}

describe('adapter registry', () => {
  it('registers the ATS adapters and the blocked Workday adapter', () => {
    const ids = listAdapters().map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['greenhouse', 'lever', 'lever_eu', 'ashby', 'smartrecruiters', 'workday', 'jobtech', 'usajobs', 'nav', 'adzuna', 'jooble', 'remoteok', 'arbeitnow', 'theirstack']));
    expect(listAdapters().find((a) => a.id === 'workday')?.kind).toBe('not_implemented');
  });

  it('reports a clear blocked status for the unimplemented Workday adapter', async () => {
    const adapter = getAdapter('workday');
    await expect(adapter.fetch({ board: 'acme', company: 'Acme' })).rejects.toBeInstanceOf(BlockedSourceError);
  });

  it('throws a blocked error for an unknown source', () => {
    expect(() => getAdapter('does-not-exist')).toThrow(BlockedSourceError);
  });

  it('maps a Greenhouse response through the ATS adapter to raw listings', async () => {
    const transport = vi.fn().mockResolvedValue(greenhouseResponse());
    const adapter = getAdapter('greenhouse');
    const raw = await adapter.fetch({ board: 'example', company: 'Example', transport });
    expect(raw).toHaveLength(1);
    expect(raw[0]).toMatchObject({ id: '1', title: 'Engineer', url: 'https://example.com/job/1' });
  });

  it('can register a new adapter without touching the pipeline', async () => {
    const custom: SourceAdapter = {
      id: 'custom_ats',
      kind: 'ats',
      accessMethod: 'test',
      requiresAuthorization: false,
      async fetch() {
        return [{ id: '9', title: 'R', url: 'https://example.com/9' }];
      },
    };
    registerAdapter(custom);
    expect(getAdapter('custom_ats').id).toBe('custom_ats');
    const raw = await getAdapter('custom_ats').fetch({ board: 'b', company: 'C' });
    expect(raw[0].id).toBe('9');
  });
});

describe('generic public JSON feed adapter', () => {
  it('maps fields from a permitted public feed', async () => {
    const transport = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ results: { items: [{ externalId: '7', name: 'Engineer', link: 'https://example.com/7' }] } })),
    );
    vi.stubGlobal('fetch', transport);
    const adapter = createJsonFeedAdapter('feed', {
      url: 'https://feed.example.com/jobs.json',
      mapping: { itemsPath: 'results.items', fieldMap: { id: 'externalId', title: 'name', url: 'link' } },
    });
    const raw = await adapter.fetch({ board: 'feed', company: 'Feed Co' });
    expect(raw).toEqual([{ id: '7', title: 'Engineer', url: 'https://example.com/7' }]);
  });

  it('rejects non-HTTPS feed URLs', async () => {
    const adapter = createJsonFeedAdapter('feed', {
      url: 'http://insecure.example.com/jobs.json',
      mapping: { itemsPath: 'items', fieldMap: {} },
    });
    await expect(adapter.fetch({ board: 'feed', company: 'C' })).rejects.toBeInstanceOf(BlockedSourceError);
  });

  it('rejects a feed without a listings array', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ nope: true }), { headers: { 'content-type': 'application/json' } })));
    const adapter = createJsonFeedAdapter('feed', {
      url: 'https://feed.example.com/jobs.json',
      mapping: { itemsPath: 'items', fieldMap: {} },
    });
    await expect(adapter.fetch({ board: 'feed', company: 'C' })).rejects.toThrow(/listings array/);
  });

  it('enforces a record limit rather than downloading unbounded data', async () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ id: String(i) }));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ items }), { headers: { 'content-type': 'application/json' } })));
    const adapter = createJsonFeedAdapter('feed', {
      url: 'https://feed.example.com/jobs.json',
      mapping: { itemsPath: 'items', fieldMap: { id: 'id' } },
      maxRecords: 10,
    });
    await expect(adapter.fetch({ board: 'feed', company: 'C' })).rejects.toThrow(/record limit/);
  });
});
