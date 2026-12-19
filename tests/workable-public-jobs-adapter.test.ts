import { describe, expect, it, vi } from 'vitest';
import { createWorkableAdapter } from '../src/lib/jobs/global-provider-adapters';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';
import { getAdapter } from '../src/lib/jobs/sources';
import { requestJson } from '../src/lib/jobs/provider-http';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const APPROVED = { WORKABLE_COMMERCIAL_USE_APPROVED: 'true' };

describe('Workable public careers adapter', () => {
  it('is registered in the ingestion source-adapter registry', () => {
    expect(getAdapter('workable').id).toBe('workable');
    expect(getAdapter('workable').kind).toBe('aggregator_api');
  });

  it('blocks commercial collection before any request without explicit approval', async () => {
    const transport = vi.fn();
    const adapter = createWorkableAdapter();

    await expect(adapter.fetch({
      board: 'acme',
      company: 'Acme Ltd',
      env: {},
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('validates the account subdomain before making a request', async () => {
    const transport = vi.fn();
    await expect(createWorkableAdapter().fetch({
      board: 'acme.example.com/path',
      company: 'Acme Ltd',
      env: APPROVED,
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('maps public jobs and preserves source attribution and structured metadata', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      name: 'Acme Ltd',
      description: 'Build tools for better work.',
      jobs: [
        {
          title: 'Senior Product Engineer',
          code: 'ENG-42',
          shortcode: 'AE84C38EE2',
          country: 'United Kingdom',
          state: 'England',
          city: 'London',
          department: 'Engineering',
          telecommuting: false,
          workplace_type: 'hybrid',
          published_on: '2026-12-10T09:00:00Z',
          created_at: '2026-12-09T12:00:00Z',
          shortlink: 'https://apply.workable.com/j/AE84C38EE2',
          url: 'https://acme.workable.com/jobs/3949357',
          application_url: 'https://acme.workable.com/jobs/3949357/candidates/new',
          description: '<p>Build reliable product systems.</p>',
          employment_type: 'Full-time',
          industry: 'Software',
          function: 'Engineering',
          experience: 'Senior',
          education: 'Bachelor degree',
          salary: {
            salary_from: 70000,
            salary_to: 90000,
            salary_currency: 'GBP',
          },
        },
        {
          title: 'Malformed job without a stable id or URL',
        },
        {
          title: 'Unsafe URL is not accepted',
          shortcode: 'NO-HTTP',
          url: 'http://example.org/jobs/1',
        },
      ],
    }));
    const result = await createWorkableAdapter().fetchDetailed!({
      board: 'acme',
      company: 'Registered employer name',
      env: APPROVED,
      transport,
    });

    expect(result).toMatchObject({
      partial: false,
      reason: null,
      pages: 1,
      total: 3,
      skipped: 2,
    });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      id: 'AE84C38EE2',
      source_id: 'workable',
      title: 'Senior Product Engineer',
      company: 'Acme Ltd',
      location: 'London, England, United Kingdom',
      description: '<p>Build reliable product systems.</p>',
      url: 'https://apply.workable.com/j/AE84C38EE2',
      postedAt: '2026-12-10T09:00:00Z',
      employmentType: 'Full-time',
    });
    expect(result.listings[0].last_verified_at).toBeTruthy();
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'Workable',
      attribution_required: true,
      original_source_url: 'https://apply.workable.com/j/AE84C38EE2',
      job_code: 'ENG-42',
      department: 'Engineering',
      workplace_type: 'hybrid',
      telecommuting: false,
      industry: 'Software',
      function: 'Engineering',
      experience: 'Senior',
      education: 'Bachelor degree',
      salary_min: 70000,
      salary_max: 90000,
      salary_currency: 'GBP',
    });

    const [url, init] = transport.mock.calls[0];
    const requested = new URL(String(url));
    expect(requested.origin).toBe('https://www.workable.com');
    expect(requested.pathname).toBe('/api/accounts/acme');
    expect(requested.searchParams.get('details')).toBe('true');
    expect(init?.method).toBeUndefined();
    expect(new Headers(init?.headers).get('accept')).toBe('application/json');
  });

  it('follows Workable public-endpoint redirects only to approved Workable hosts', async () => {
    const target = 'https://apply.workable.com/api/v1/widget/accounts/acme?details=true';
    const transport = vi.fn()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: target },
      }))
      .mockResolvedValueOnce(jsonResponse({
        name: 'Acme',
        jobs: [{
          title: 'Engineer',
          shortcode: 'REDIRECT-1',
          shortlink: 'https://apply.workable.com/j/REDIRECT-1',
        }],
      }));

    const result = await createWorkableAdapter().fetchDetailed!({
      board: 'acme',
      company: 'Acme',
      env: APPROVED,
      transport,
    });

    expect(result.listings).toHaveLength(1);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[0][1]?.redirect).toBe('manual');
    expect(String(transport.mock.calls[1][0])).toBe(target);
  });

  it('strips standard credentials when an allowlisted redirect changes origin', async () => {
    const target = 'https://apply.workable.com/api/v1/widget/accounts/acme?details=true';
    const transport = vi.fn()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: target },
      }))
      .mockResolvedValueOnce(jsonResponse({ jobs: [] }));
    await requestJson('workable', transport, 'https://www.workable.com/api/accounts/acme?details=true', {
      headers: {
        Authorization: 'Bearer sensitive-token',
        Cookie: 'session=sensitive-cookie',
        Accept: 'application/json',
      },
    }, {
      allowedRedirectHosts: ['www.workable.com', 'apply.workable.com'],
      maxAttempts: 1,
    });

    const redirectedHeaders = new Headers(transport.mock.calls[1][1]?.headers);
    expect(redirectedHeaders.get('authorization')).toBeNull();
    expect(redirectedHeaders.get('cookie')).toBeNull();
    expect(redirectedHeaders.get('accept')).toBe('application/json');
  });

  it('rejects Workable redirects to hosts outside the explicit allowlist', async () => {
    const transport = vi.fn().mockResolvedValue(new Response(null, {
      status: 302,
      headers: { location: 'https://attacker.example.org/collect' },
    }));

    await expect(createWorkableAdapter().fetch({
      board: 'acme',
      company: 'Acme',
      env: APPROVED,
      transport,
    })).rejects.toThrow('redirect destination is not allowlisted');

    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('falls back from a blank shortcode to the provider job code', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      name: 'Acme',
      jobs: [{
        title: 'Engineer',
        shortcode: '   ',
        code: 'ENG-100',
        url: 'https://acme.workable.com/jobs/ENG-100',
      }],
    }));
    const result = await createWorkableAdapter().fetchDetailed!({
      board: 'acme',
      company: 'Acme',
      env: APPROVED,
      transport,
    });

    expect(result.listings).toHaveLength(1);
    expect(result.listings[0].id).toBe('ENG-100');
  });

  it('returns an explicitly partial result when the record safety cap is reached', async () => {
    const jobs = Array.from({ length: 251 }, (_, index) => ({
      title: `Engineer ${index + 1}`,
      shortcode: `JOB-${index + 1}`,
      shortlink: `https://apply.workable.com/j/JOB-${index + 1}`,
      country: 'United Kingdom',
    }));
    const transport = vi.fn().mockResolvedValue(jsonResponse({ name: 'Acme', jobs }));
    const result = await createWorkableAdapter().fetchDetailed!({
      board: 'acme',
      company: 'Acme',
      env: APPROVED,
      transport,
    });

    expect(result.listings).toHaveLength(250);
    expect(result.partial).toBe(true);
    expect(result.reason).toContain('250');
    expect(result.total).toBe(251);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the provider response is not a public jobs collection', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({ error: 'not found' }));
    await expect(createWorkableAdapter().fetch({
      board: 'acme',
      company: 'Acme',
      env: APPROVED,
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);
  });

  it('does not retry a not-found account endpoint', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({ error: 'not found' }, 404));
    await expect(createWorkableAdapter().fetch({
      board: 'unknown-account',
      company: 'Unknown',
      env: APPROVED,
      transport,
    })).rejects.toThrow('HTTP 404');

    expect(transport).toHaveBeenCalledTimes(1);
  });
});
