import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAdzunaAdapter,
  createArbeitnowAdapter,
  createJoobleAdapter,
  createRemoteOkAdapter,
} from '../src/lib/jobs/global-provider-adapters';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';
import { createTheirStackAdapter } from '../src/lib/jobs/theirstack-adapter';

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
          created_at: 1796923854,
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
    expect(result.listings[0].postedAt).toBe(new Date(1796923854 * 1000).toISOString());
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

 
describe('TheirStack global jobs adapter', () => {
  it('fails closed without written commercial approval and never makes a request', async () => {
    const transport = vi.fn();
    const adapter = createTheirStackAdapter();

    await expect(adapter.fetch({
      board: 'hu__all',
      company: 'TheirStack',
      env: { THEIRSTACK_API_KEY: 'test-secret' },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('maps global job fields, uses open-job and country filters, and records credit headers', async () => {
    const response = new Response(JSON.stringify({
      data: [{
        id: 987654,
        job_title: 'Senior Product Engineer',
        company: 'Example Systems',
        company_domain: 'example.com',
        company_object: { industry: 'Software', employee_count: 120 },
        country_code: 'HU',
        location: 'Budapest',
        date_posted: '2026-12-11',
        description: 'Build reliable product systems.',
        final_url: 'https://careers.example.com/jobs/987654',
        url: 'https://jobs.example.com/987654',
        source_url: 'https://www.linkedin.com/jobs/view/987654',
        scraper_name: 'Example Careers',
        remote: true,
        hybrid: false,
        employment_statuses: ['full_time'],
        min_annual_salary: 60000,
        max_annual_salary: 80000,
        salary_currency: 'EUR',
        salary_string: '€60,000-€80,000',
        technology_slugs: ['typescript', 'postgresql'],
      }],
      metadata: { total_results: 1, truncated_results: 0 },
    }), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'x-credits-charged': '1',
        'x-credits-remaining': '349',
      },
    });
    const transport = vi.fn().mockResolvedValue(response);
    const adapter = createTheirStackAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'hu__all',
      company: 'TheirStack',
      env: {
        THEIRSTACK_API_KEY: 'their-stack-test-key',
        THEIRSTACK_COMMERCIAL_LICENSE_APPROVED: 'true',
      },
      transport,
    });

    expect(result).toMatchObject({ partial: false, total: 1, pages: 1, skipped: 0 });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      id: '987654',
      source_id: 'theirstack',
      title: 'Senior Product Engineer',
      company: 'Example Systems',
      url: 'https://careers.example.com/jobs/987654',
      employmentType: 'full_time',
      compensation: { min: 60000, max: 80000, currency: 'EUR', period: 'year' },
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'TheirStack',
      source_url: 'https://www.linkedin.com/jobs/view/987654',
      company_domain: 'example.com',
      source_publisher: 'Example Careers',
      api_credits_charged_header: '1',
      api_credits_remaining_header: '349',
      technology_slugs: ['typescript', 'postgresql'],
    });
    const [url, init] = transport.mock.calls[0];
    expect(url).toBe('https://api.theirstack.com/v1/jobs/search');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer their-stack-test-key');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      job_country_code_or: ['HU'],
      posted_at_max_age_days: 1,
      discovered_at_max_age_days: 1,
      is_closed: false,
      limit: 50,
      page: 0,
    });
  });

  it('caps retrieval at two pages and marks a full final page as partial', async () => {
    const page = (offset: number) => ({
      data: Array.from({ length: 50 }, (_, index) => ({
        id: offset + index + 1,
        job_title: 'Engineer',
        company: 'Example',
        url: `https://example.com/jobs/${offset + index + 1}`,
        date_posted: '2026-12-12',
      })),
      metadata: { total_results: null, truncated_results: 0 },
    });
    const transport = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(page(0)), { headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify(page(50)), { headers: { 'content-type': 'application/json' } }));
    const result = await createTheirStackAdapter().fetchDetailed!({
      board: 'us__all',
      company: 'TheirStack',
      env: {
        THEIRSTACK_API_KEY: 'their-stack-test-key',
        THEIRSTACK_COMMERCIAL_LICENSE_APPROVED: 'true',
      },
      transport,
    });

    expect(result.listings).toHaveLength(100);
    expect(result.pages).toBe(2);
    expect(result.partial).toBe(true);
    expect(result.reason).toContain('ceiling');
    expect(transport).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(transport.mock.calls[1][1]?.body)).page).toBe(1);
  });
});
