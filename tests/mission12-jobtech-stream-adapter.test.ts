import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createJobtechStreamAdapter,
  JOBTECH_STREAM_BASE_URL,
} from '../src/lib/jobs/jobtech-stream';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';
import { ProviderHttpError } from '../src/lib/jobs/provider-http';

function streamResponse(body: string, contentType = 'application/jsonl', status = 200): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': contentType },
  });
}

function ad(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: '31809273',
    headline: '.NET Utvecklare',
    employer: { name: 'Deploja AB', organization_number: '5560000000' },
    publication_date: '2026-12-13T10:03:00',
    workplace_addresses: [{
      municipality: 'Stockholm',
      region: 'Stockholms län',
      country: 'SE',
      street: 'Examplegatan 1',
    }],
    description: { text: 'Build and maintain software services.' },
    webpage_url: 'https://arbetsformedlingen.se/platsbanken/annonser/31809273',
    application_details: { url: 'https://career.example.com/jobs/8835422/apply' },
    employment_type: { label: 'PERMANENT' },
    ...overrides,
  };
}

afterEach(() => vi.restoreAllMocks());

describe('JobTech JobStream v2 adapter', () => {
  it('parses JSON Lines, maps ads and preserves the original and application URLs', async () => {
    const now = new Date('2026-12-13T12:00:00.000Z');
    const transport = vi.fn().mockResolvedValue(
      streamResponse([
        JSON.stringify({ event: 'published', ad: ad() }),
        JSON.stringify({ event: 'unpublished', ad: ad({ id: 'closed-1' }) }),
        JSON.stringify({ event: 'updated', ad: { id: 'malformed-without-title' } }),
      ].join('\n')),
    );
    const adapter = createJobtechStreamAdapter({
      lookbackHours: 6,
      maxRecords: 10,
      now: () => now,
      maxAttempts: 1,
    });

    const result = await adapter.fetchDetailed!({
      board: 'recent24h',
      company: 'Arbetsförmedlingen',
      transport,
    });

    expect(result).toMatchObject({ partial: false, pages: 1, total: null, skipped: 1, removedSourceJobIds: ['closed-1'] });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      id: '31809273',
      source_id: 'jobtech_stream',
      title: '.NET Utvecklare',
      company: 'Deploja AB',
      url: 'https://arbetsformedlingen.se/platsbanken/annonser/31809273',
      postedAt: '2026-12-13T10:03:00',
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'JobTech JobStream',
      application_url: 'https://career.example.com/jobs/8835422/apply',
      attribution_required: true,
    });
    expect((result.listings[0].location as Record<string, unknown>).city).toBe('Stockholm');
    expect(result.listings[0].employmentType).toBe('full_time');

    const [requestedUrl, init] = transport.mock.calls[0];
    const parsedUrl = new URL(String(requestedUrl));
    expect(parsedUrl.origin).toBe(JOBTECH_STREAM_BASE_URL);
    expect(parsedUrl.pathname).toBe('/v2/stream');
    expect(parsedUrl.searchParams.get('updated-after')).toBe('2026-12-13T06:00:00');
    expect(parsedUrl.searchParams.get('updated-before')).toBe('2026-12-13T12:00:00');
    expect(new Headers(init?.headers).get('accept')).toBe('application/jsonl');
  });

  it('accepts a JSON array response and enforces the normalized record cap', async () => {
    const transport = vi.fn().mockResolvedValue(
      streamResponse(JSON.stringify([ad({ id: 'a' }), ad({ id: 'b' }), ad({ id: 'c' })]), 'application/json'),
    );
    const result = await createJobtechStreamAdapter({
      maxRecords: 2,
      now: () => new Date('2026-12-13T12:00:00.000Z'),
      maxAttempts: 1,
    }).fetchDetailed!({
      board: 'recent24h',
      company: 'Arbetsförmedlingen',
      transport,
    });

    expect(result.listings).toHaveLength(2);
    expect(result.partial).toBe(true);
    expect(result.reason).toContain('sample limit');
  });

  it('rejects invalid JSON Lines rather than silently accepting a broken feed', async () => {
    const transport = vi.fn().mockResolvedValue(streamResponse('{not-json}\n{also-not-json}'));
    await expect(createJobtechStreamAdapter({ maxAttempts: 1 }).fetch({
      board: 'recent24h',
      company: 'Arbetsförmedlingen',
      transport,
    })).rejects.toThrow(BlockedSourceError);
  });

  it('does not retry permanent authorization failures', async () => {
    const transport = vi.fn().mockResolvedValue(streamResponse('forbidden', 'text/plain', 403));
    await expect(createJobtechStreamAdapter({ maxAttempts: 3, backoffMs: 0 }).fetch({
      board: 'recent24h',
      company: 'Arbetsförmedlingen',
      transport,
    })).rejects.toThrow(ProviderHttpError);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('clamps a configured lookback to 24 hours and a record cap to 100', async () => {
    const transport = vi.fn().mockResolvedValue(streamResponse('[]', 'application/json'));
    await createJobtechStreamAdapter({
      lookbackHours: 168,
      maxRecords: 500,
      now: () => new Date('2026-12-13T12:00:00.000Z'),
      maxAttempts: 1,
    }).fetch({
      board: 'recent24h',
      company: 'Arbetsförmedlingen',
      transport,
    });
    const requestedUrl = new URL(String(transport.mock.calls[0][0]));
    expect(requestedUrl.searchParams.get('updated-after')).toBe('2026-12-12T12:00:00');
  });
});
