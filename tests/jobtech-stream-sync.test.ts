import { describe, expect, it, vi } from 'vitest';
import {
  createJobtechStreamAdapter,
  createJobtechStreamWindow,
} from '../src/lib/jobs/jobtech-stream';
import {
  InMemoryRecordStore,
  processListing,
  processSourceRemovals,
  recordKey,
  type PipelineContext,
} from '../src/lib/jobs/pipeline';
import { normalizeListing, type RawListing } from '../src/lib/jobs/normalize';

const NOW = '2026-12-22T10:00:00.000Z';

function context(source: string, board: string): PipelineContext {
  return {
    meta: { source, board, company: 'Swedish Public Employment Service', now: NOW },
    now: NOW,
  };
}

function job(id: string, sourceId = 'jobtech_stream'): RawListing {
  return {
    id,
    source_id: sourceId,
    url: 'https://example.com/jobs/123',
    title: 'Senior Data Engineer',
    company: 'Example AB',
    location: { country: 'SE', city: 'Stockholm' },
    description: 'Build and maintain data pipelines with Python and SQL.',
    postedAt: '2026-12-01T09:00:00.000Z',
    last_verified_at: NOW,
  };
}

describe('JobTech JobStream durable time windows', () => {
  it('uses a bounded 24-hour delta window when no success cursor exists', () => {
    const window = createJobtechStreamWindow(null, new Date(NOW));
    expect(window.updatedAfter).toBe('2026-12-21T10:00:00.000Z');
    expect(window.updatedBefore).toBe(NOW);
  });

  it('replays a two-minute overlap from the last fully committed event', () => {
    const window = createJobtechStreamWindow('2026-12-22T09:59:00.000Z', new Date(NOW), 120);
    expect(window.updatedAfter).toBe('2026-12-22T09:57:00.000Z');
    expect(window.updatedBefore).toBe(NOW);
  });

  it('requires a new snapshot when a cursor exceeds JobStream removal retention', () => {
    expect(() => createJobtechStreamWindow('2026-09-20T09:00:00.000Z', new Date(NOW)))
      .toThrow(/90-day removal retention/);
  });

  it('rejects future cursors and invalid overlap settings', () => {
    expect(() => createJobtechStreamWindow('2026-12-23T00:00:00.000Z', new Date(NOW)))
      .toThrow(/invalid or in the future/);
    expect(() => createJobtechStreamWindow(null, new Date(NOW), 301))
      .toThrow(/overlap must be between/);
  });
});

describe('JobTech JobStream v2 change parsing', () => {
  it('returns active ads and explicit removal IDs from JSON Lines', async () => {
    let requested = new URL('https://example.invalid');
    let accept = '';
    const body = [
      JSON.stringify({ id: 123, removed: true, removed_date: '2026-12-22T09:55:00' }),
      JSON.stringify({
        id: '456',
        headline: 'Senior Data Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Build data pipelines with Python and SQL.' },
        webpage_url: 'https://example.com/jobs/456',
        publication_date: '2026-12-01T09:00:00',
      }),
    ].join('\n');
    const transport = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requested = new URL(String(input));
      accept = new Headers(init?.headers).get('accept') ?? '';
      return new Response(body, { status: 200, headers: { 'content-type': 'application/jsonl' } });
    });
    const adapter = createJobtechStreamAdapter({ maxRecords: 10, maxAttempts: 1, backoffMs: 0 });
    const result = await adapter.fetchDetailed!({
      board: 'all',
      company: 'Swedish Public Employment Service',
      transport,
      env: {
        JOBTECH_STREAM_UPDATED_AFTER: '2026-12-22T09:00:00.000Z',
        JOBTECH_STREAM_UPDATED_BEFORE: NOW,
      },
    });

    expect(accept).toBe('application/jsonl');
    expect(requested.pathname).toBe('/v2/stream');
    expect(requested.searchParams.get('updated-after')).toBe('2026-12-22T09:00:00');
    expect(requested.searchParams.get('updated-before')).toBe('2026-12-22T10:00:00');
    expect(result.partial).toBe(false);
    expect(result.removedSourceJobIds).toEqual(['123']);
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0].id).toBe('456');
    expect(result.listings[0].last_verified_at).toBe(NOW);
  });

  it('does not withdraw an ID that is also present as an active ad in the same window', async () => {
    const body = [
      JSON.stringify({ id: 123, removed: true, removed_date: '2026-12-22T09:55:00' }),
      JSON.stringify({
        id: '123',
        headline: 'Senior Data Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Build data pipelines with Python and SQL.' },
        webpage_url: 'https://example.com/jobs/123',
      }),
    ].join('\n');
    const adapter = createJobtechStreamAdapter({ maxRecords: 10, maxAttempts: 1, backoffMs: 0 });
    const result = await adapter.fetchDetailed!({
      board: 'all', company: 'Swedish Public Employment Service',
      transport: async () => new Response(body, { status: 200 }),
      env: { JOBTECH_STREAM_UPDATED_AFTER: '2026-12-22T09:00:00.000Z', JOBTECH_STREAM_UPDATED_BEFORE: NOW },
    });
    expect(result.listings).toHaveLength(1);
    expect(result.removedSourceJobIds).toEqual([]);
  });

  it('counts removal events against the same hard event limit as active ads', async () => {
    const body = [
      JSON.stringify({ id: 1, removed: true }),
      JSON.stringify({ id: 2, removed: true }),
      JSON.stringify({ id: 3, removed: true }),
    ].join('\n');
    const adapter = createJobtechStreamAdapter({ maxRecords: 2, maxAttempts: 1, backoffMs: 0 });
    const result = await adapter.fetchDetailed!({
      board: 'all', company: 'Swedish Public Employment Service',
      transport: async () => new Response(body, { status: 200 }),
      env: { JOBTECH_STREAM_UPDATED_AFTER: '2026-12-22T09:00:00.000Z', JOBTECH_STREAM_UPDATED_BEFORE: NOW },
    });
    expect(result.partial).toBe(true);
    expect(result.removedSourceJobIds).toEqual(['1', '2']);
  });

  it('adds an optional API key header only when an operator configures one', async () => {
    let keyHeader: string | null = null;
    const adapter = createJobtechStreamAdapter({ maxRecords: 10, maxAttempts: 1, backoffMs: 0 });
    await adapter.fetchDetailed!({
      board: 'all', company: 'Swedish Public Employment Service',
      transport: async (_input, init) => {
        keyHeader = new Headers(init?.headers).get('api-key');
        return new Response('', { status: 200 });
      },
      env: {
        JOBTECH_STREAM_API_KEY: 'test-only-fake-key',
        JOBTECH_STREAM_UPDATED_AFTER: '2026-12-22T09:00:00.000Z',
        JOBTECH_STREAM_UPDATED_BEFORE: NOW,
      },
    });
    expect(keyHeader).toBe('test-only-fake-key');
  });
});

describe('JobTech JobStream source removals', () => {
  it('closes a canonical job when its only source explicitly removes it, then reopens on republication', async () => {
    const store = new InMemoryRecordStore();
    const ctx = context('jobtech_stream', 'all');
    const normalized = normalizeListing(job('123'), ctx.meta);
    await processListing(normalized, store, ctx);

    const first = await processSourceRemovals('jobtech_stream', 'all', ['123'], store, ctx);
    expect(first).toMatchObject({ processed: 1, closed: 1, missing: 0, duplicate: 0 });
    let record = await store.getBySourceJobId(recordKey({ source_id: 'jobtech_stream', source_job_id: 'all:123' }));
    expect(record?.status).toBe('CLOSED');
    expect(record?.source_meta?.meridian_removed_source_links).toContain('jobtech_stream::all:123');

    const retry = await processSourceRemovals('jobtech_stream', 'all', ['123'], store, ctx);
    expect(retry.duplicate).toBe(1);

    await processListing(normalizeListing(job('123'), ctx.meta), store, ctx);
    record = await store.getBySourceJobId(recordKey({ source_id: 'jobtech_stream', source_job_id: 'all:123' }));
    expect(record?.status).toBe('ACTIVE_VERIFIED');
    expect(record?.source_meta?.meridian_removed_source_links).toBeUndefined();
  });

  it('does not close a canonical job while another source still has an active provenance link', async () => {
    const store = new InMemoryRecordStore();
    const jobtechContext = context('jobtech_stream', 'all');
    await processListing(normalizeListing(job('123'), jobtechContext.meta), store, jobtechContext);
    const existing = await store.getBySourceJobId(
      recordKey({ source_id: 'jobtech_stream', source_job_id: 'all:123' }),
    );
    expect(existing).not.toBeNull();
    // Model a second already-known source representation directly. This test
    // isolates removal handling from the separate multi-signal dedupe rules.
    await store.upsert({
      ...existing!,
      provenance: [
        ...existing!.provenance,
        {
          source_id: 'greenhouse',
          source_job_id: 'acme:external-123',
          canonical_url: existing!.canonical_url,
          original_url: existing!.original_url,
          first_seen_at: NOW,
          last_seen_at: NOW,
        },
      ],
    });

    const result = await processSourceRemovals('jobtech_stream', 'all', ['123'], store, jobtechContext);
    expect(result).toMatchObject({ processed: 1, closed: 0 });
    const record = await store.getBySourceJobId(recordKey({ source_id: 'jobtech_stream', source_job_id: 'all:123' }));
    expect(record?.status).toBe('ACTIVE_VERIFIED');
    expect(record?.provenance.some((link) => link.source_id === 'greenhouse')).toBe(true);
    expect(record?.source_meta?.meridian_removed_source_links).toContain('jobtech_stream::all:123');
  });
});
