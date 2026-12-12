import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAdzunaAdapter,
  createArbeitnowAdapter,
  createJoobleAdapter,
  createRemoteOkAdapter,
} from '../src/lib/jobs/global-provider-adapters';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('global job provider adapters', () => {
  it('blocks Adzuna before making a request when commercial approval is absent', async () => {
    const transport = vi.fn();
    const adapter = createAdzunaAdapter();

    await expect(adapter.fetch({
      board: 'gb__all',
      company: 'Adzuna',
      env: { ADZUNA_APP_ID: 'app-id', ADZUNA_APP_KEY: 'secret-key' },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('maps Adzuna listings and preserves employer, salary and source attribution', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      count: 1,
      results: [{
        id: 'adzuna-1',
        title: 'Senior Software Engineer',
        redirect_url: 'https://www.adzuna.co.uk/details/adzuna-1',
        created: '2026-12-10T09:00:00Z',
        description: 'Build software systems',
        salary_min: 70000,
        salary_max: 90000,
        salary_is_predicted: false,
        company: { display_name: 'Example Ltd' },
        location: { display_name: 'London, Greater London' },
        category: { label: 'IT Jobs' },
      }],
    }));
    const adapter = createAdzunaAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'gb__software-engineer',
      company: 'Adzuna',
      env: {
        ADZUNA_APP_ID: 'app-id',
        ADZUNA_APP_KEY: 'app-secret',
        ADZUNA_COMMERCIAL_LICENSE_APPROVED: 'true',
      },
      transport,
    });

    expect(result).toMatchObject({ partial: false, total: 1, pages: 1, skipped: 0 });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      id: 'adzuna-1',
      source_id: 'adzuna',
      title: 'Senior Software Engineer',
      company: 'Example Ltd',
      location: 'London, Greater London',
      url: 'https://www.adzuna.co.uk/details/adzuna-1',
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'Adzuna',
      salary_min: 70000,
      salary_max: 90000,
      attribution_required: true,
    });
    const requestedUrl = new URL(String(transport.mock.calls[0][0]));
    expect(requestedUrl.hostname).toBe('api.adzuna.com');
    expect(requestedUrl.searchParams.get('what')).toBe('software engineer');
    expect(requestedUrl.searchParams.get('app_id')).toBe('app-id');
  });

  it('blocks Jooble without explicit commercial approval', async () => {
    const transport = vi.fn();
    const adapter = createJoobleAdapter();

    await expect(adapter.fetch({
      board: 'hu__software-engineer',
      company: 'Jooble',
      env: { JOOBLE_API_KEY_HU: 'jooble-key' },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('maps Jooble listings through the country-specific REST API', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      totalCount: 1,
      jobs: [{
        id: 'jooble-1',
        title: 'Data Analyst',
        link: 'https://example.com/jobs/jooble-1',
        company: 'Example Analytics',
        location: 'Budapest',
        snippet: 'Analyse operational data',
        salary: 'HUF 900k-1.1m monthly',
        source: 'Example Careers',
        type: 'Full-time',
        updated: '2026-12-11',
      }],
    }));
    const adapter = createJoobleAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'hu__data-analyst',
      company: 'Jooble',
      env: {
        JOOBLE_API_KEY_HU: 'regional-key',
        JOOBLE_COMMERCIAL_LICENSE_APPROVED: 'true',
      },
      transport,
    });

    expect(result).toMatchObject({ partial: false, total: 1, pages: 1, skipped: 0 });
    expect(result.listings[0]).toMatchObject({
      id: 'jooble-1',
      source_id: 'jooble',
      title: 'Data Analyst',
      company: 'Example Analytics',
      location: 'Budapest',
      url: 'https://example.com/jobs/jooble-1',
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'Jooble',
      attribution_required: true,
      salary_text: 'HUF 900k-1.1m monthly',
      source_board: 'Example Careers',
    });
    expect(transport.mock.calls[0][1]?.method).toBe('POST');
    const body = JSON.parse(String(transport.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ keywords: 'data analyst', location: 'Hungary', page: 1 });
  });

  it('blocks Remote OK until Meridian approves the commercial feed-use model', async () => {
    const transport = vi.fn();
    const adapter = createRemoteOkAdapter();

    await expect(adapter.fetch({
      board: 'global',
      company: 'Remote OK',
      env: {},
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('maps Remote OK listings and retains original-source attribution', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse([
      { legal: 'attribution item, not a listing' },
      {
        id: 'remote-1',
        position: 'Product Designer',
        company: 'Remote Studio',
        location: 'Worldwide',
        description: 'Design product experiences',
        url: 'https://remoteok.com/remote-jobs/remote-1',
        date: '2026-12-10T12:00:00Z',
        tags: ['design', 'figma'],
        salary_min: 80000,
      },
    ]));
    const adapter = createRemoteOkAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'global',
      company: 'Remote OK',
      env: { REMOTEOK_AGGREGATOR_APPROVED: 'true' },
      transport,
    });

    expect(result).toMatchObject({ partial: false, total: 1, pages: 1, skipped: 1 });
    expect(result.listings[0]).toMatchObject({
      id: 'remote-1',
      source_id: 'remoteok',
      company: 'Remote Studio',
      title: 'Product Designer',
      url: 'https://remoteok.com/remote-jobs/remote-1',
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'Remote OK',
      attribution_required: true,
      original_source_url: 'https://remoteok.com/remote-jobs/remote-1',
      tags: ['design', 'figma'],
    });
    expect(result.listings[0].last_verified_at).toBeTruthy();
  });

  it('blocks Arbeitnow until commercial reuse approval is recorded', async () => {
    const transport = vi.fn();
    const adapter = createArbeitnowAdapter();

    await expect(adapter.fetch({
      board: 'global',
      company: 'Arbeitnow',
      env: {},
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('maps Arbeitnow listings and follows the feed next-link', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        data: [{
          slug: 'arbeitnow-1',
          title: 'Customer Success Manager',
          company_name: 'Customer Co',
          location: 'Berlin',
          description: 'Support customers',
          url: 'https://www.arbeitnow.com/jobs/arbeitnow-1',
          created_at: '2026-12-09T10:00:00Z',
          tags: ['customer-success'],
          remote: false,
        }],
        links: { next: 'https://www.arbeitnow.com/api/job-board-api?page=2' },
      }))
      .mockResolvedValueOnce(jsonResponse({ data: [], links: { next: null } }));
    const adapter = createArbeitnowAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'global',
      company: 'Arbeitnow',
      env: { ARBEITNOW_API_REUSE_APPROVED: 'true' },
      transport,
    });

    expect(result).toMatchObject({ partial: false, pages: 2, skipped: 0 });
    expect(result.listings[0]).toMatchObject({
      id: 'arbeitnow-1',
      source_id: 'arbeitnow',
      title: 'Customer Success Manager',
      company: 'Customer Co',
      url: 'https://www.arbeitnow.com/jobs/arbeitnow-1',
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'Arbeitnow',
      attribution_required: true,
      original_source_url: 'https://www.arbeitnow.com/jobs/arbeitnow-1',
    });
    expect(transport).toHaveBeenCalledTimes(2);
  });
});
