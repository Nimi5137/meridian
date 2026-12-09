/**
 * Mission012 correction-round integration test — generic feed hardening.
 *
 * Verifies the JSON feed adapter actually enforces its byte limit while
 * streaming (before parsing), rejects private/internal destinations, follows
 * redirects only to validated public URLs, enforces record limits, handles
 * malformed JSON, and preserves source errors. Injected transport mocks only.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';

import { createJsonFeedAdapter, isPrivateOrInternalUrl, BlockedSourceError } from '../src/lib/jobs/sources';

afterEach(() => {
  vi.unstubAllGlobals();
});

function transport(body: string | Response) {
  return vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    void init;
    if (body instanceof Response) return body;
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}

describe('isPrivateOrInternalUrl (SSRF guard)', () => {
  it('allows public HTTPS URLs', () => {
    expect(isPrivateOrInternalUrl('https://feed.example.com/jobs.json')).toBe(false);
  });
  it('blocks non-HTTPS', () => {
    expect(isPrivateOrInternalUrl('http://example.com/jobs.json')).toBe(true);
  });
  it('blocks private/internal destinations', () => {
    expect(isPrivateOrInternalUrl('https://localhost/jobs.json')).toBe(true);
    expect(isPrivateOrInternalUrl('https://127.0.0.1/jobs.json')).toBe(true);
    expect(isPrivateOrInternalUrl('https://10.0.0.1/jobs.json')).toBe(true);
    expect(isPrivateOrInternalUrl('https://192.168.1.1/jobs.json')).toBe(true);
    expect(isPrivateOrInternalUrl('https://172.16.0.1/jobs.json')).toBe(true);
    expect(isPrivateOrInternalUrl('https://169.254.1.1/jobs.json')).toBe(true);
    expect(isPrivateOrInternalUrl('https://metadata.internal/jobs.json')).toBe(true);
  });
  it('blocks malformed URLs', () => {
    expect(isPrivateOrInternalUrl('not a url')).toBe(true);
  });
});

describe('createJsonFeedAdapter hardening', () => {
  const mapping = { itemsPath: 'items', fieldMap: { id: 'id', title: 'name', url: 'link' } };

  it('enforces the byte limit before parsing (streaming cancellation)', async () => {
    const oversized = '{"items":[' + '{"id":"1","name":"x","link":"https://e.com/1"},'.repeat(20_000) + ']}';
    const adapter = createJsonFeedAdapter('feed', { url: 'https://feed.example.com/jobs.json', mapping, maxBytes: 512 });
    await expect(adapter.fetch({ board: 'feed', company: 'C', transport: transport(oversized) })).rejects.toThrow(/byte limit/);
  });

  it('rejects a private/internal feed URL before any request', async () => {
    const adapter = createJsonFeedAdapter('feed', { url: 'https://127.0.0.1/jobs.json', mapping });
    const t = vi.fn().mockResolvedValue(new Response('{}'));
    await expect(adapter.fetch({ board: 'feed', company: 'C', transport: t })).rejects.toBeInstanceOf(BlockedSourceError);
    expect(t).not.toHaveBeenCalled();
  });

  it('rejects a redirect to a private/internal destination', async () => {
    const redirected = new Response('{}', { status: 200 });
    Object.defineProperty(redirected, 'url', { value: 'https://192.168.1.1/internal' });
    const adapter = createJsonFeedAdapter('feed', { url: 'https://feed.example.com/jobs.json', mapping });
    await expect(adapter.fetch({ board: 'feed', company: 'C', transport: () => Promise.resolve(redirected) })).rejects.toBeInstanceOf(BlockedSourceError);
  });

  it('accepts a redirect to a validated public destination', async () => {
    const redirected = new Response(JSON.stringify({ items: [{ id: '1', name: 'Engineer', link: 'https://e.com/1' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    Object.defineProperty(redirected, 'url', { value: 'https://cdn.example.com/jobs.json' });
    const adapter = createJsonFeedAdapter('feed', { url: 'https://feed.example.com/jobs.json', mapping });
    const raw = await adapter.fetch({ board: 'feed', company: 'C', transport: () => Promise.resolve(redirected) });
    expect(raw).toEqual([{ id: '1', title: 'Engineer', url: 'https://e.com/1' }]);
  });

  it('returns a preserved source error for non-OK responses', async () => {
    const adapter = createJsonFeedAdapter('feed', { url: 'https://feed.example.com/jobs.json', mapping });
    const t = vi.fn().mockResolvedValue(new Response('nope', { status: 503 }));
    await expect(adapter.fetch({ board: 'feed', company: 'C', transport: t })).rejects.toThrow(/503/);
  });

  it('rejects malformed JSON', async () => {
    const adapter = createJsonFeedAdapter('feed', { url: 'https://feed.example.com/jobs.json', mapping });
    await expect(adapter.fetch({ board: 'feed', company: 'C', transport: transport('{ not json') })).rejects.toThrow(/malformed JSON/);
  });

  it('enforces the record limit', async () => {
    const items = Array.from({ length: 15 }, (_, i) => ({ id: String(i), name: 'x', link: `https://e.com/${i}` }));
    const adapter = createJsonFeedAdapter('feed', { url: 'https://feed.example.com/jobs.json', mapping, maxRecords: 10 });
    await expect(adapter.fetch({ board: 'feed', company: 'C', transport: transport(JSON.stringify({ items })) })).rejects.toThrow(/record limit/);
  });

  it('parses a bounded, valid feed', async () => {
    const adapter = createJsonFeedAdapter('feed', { url: 'https://feed.example.com/jobs.json', mapping });
    const raw = await adapter.fetch({ board: 'feed', company: 'C', transport: transport(JSON.stringify({ items: [{ id: '7', name: 'Engineer', link: 'https://e.com/7' }] })) });
    expect(raw).toEqual([{ id: '7', title: 'Engineer', url: 'https://e.com/7' }]);
  });
});
