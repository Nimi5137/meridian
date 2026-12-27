import { describe, expect, it, vi } from 'vitest';
import { createCoresignalAdapter } from '../src/lib/jobs/coresignal-adapter';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';

function jsonResponse(
  data: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const approvedEnv = {
  CORESIGNAL_API_KEY: 'coresignal-test-secret',
  CORESIGNAL_COMMERCIAL_REUSE_APPROVED: 'true',
  CORESIGNAL_TERMS_ACCEPTED: 'true',
};

const activeJob = {
  job_id: 12345,
  job_id_expired: 0,
  status: 1,
  updated_at: '2026-12-27T09:00:00Z',
  date_posted: '2026-12-26T08:00:00Z',
  valid_through: '2035-01-01T00:00:00Z',
  title: 'Senior Software Engineer',
  company_name: 'Example Systems',
  company_domain: 'example.com',
  location: 'Budapest, Hungary',
  description: 'Build and maintain reliable software services for international customers.',
  external_url: 'https://careers.example.com/jobs/12345',
  job_sources: [{
    source: 'company careers',
    source_id: 'external-12345',
    status: 'active',
    url: 'https://careers.example.com/jobs/12345',
    updated_at: '2026-12-27T09:00:00Z',
  }],
  employment_type: ['Full-time'],
  seniority: 'Senior',
  accepts_remote: false,
};

describe('Coresignal Multi-source Jobs adapter', () => {
  it('fails closed without credentials or both explicit online reuse approvals', async () => {
    const transport = vi.fn();
    const adapter = createCoresignalAdapter();

    await expect(adapter.fetch({
      board: 'all',
      company: 'Coresignal',
      env: { CORESIGNAL_API_KEY: 'key-only' },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    await expect(adapter.fetch({
      board: 'all',
      company: 'Coresignal',
      env: {
        CORESIGNAL_API_KEY: 'key-only',
        CORESIGNAL_TERMS_ACCEPTED: 'true',
      },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    await expect(adapter.fetch({
      board: 'all',
      company: 'Coresignal',
      env: {
        CORESIGNAL_COMMERCIAL_REUSE_APPROVED: 'true',
        CORESIGNAL_TERMS_ACCEPTED: 'true',
      },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);

    expect(transport).not.toHaveBeenCalled();
  });

  it('searches IDs and collects only a bounded page with selected fields and API-key header', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(jsonResponse(['12345'], { 'x-total-results': '1' }))
      .mockResolvedValueOnce(jsonResponse(activeJob));
    const result = await createCoresignalAdapter().fetchDetailed!({
      board: 'all',
      company: 'Coresignal',
      env: approvedEnv,
      transport,
    });

    expect(result).toMatchObject({
      partial: true,
      total: 1,
      pages: 1,
      skipped: 0,
      removedSourceJobIds: [],
    });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      id: '12345',
      source_id: 'coresignal',
      title: 'Senior Software Engineer',
      company: 'Example Systems',
      location: 'Budapest, Hungary',
      url: 'https://careers.example.com/jobs/12345',
      last_verified_at: '2026-12-27T09:00:00.000Z',
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'Coresignal Multi-source Jobs API',
      provider_job_id: '12345',
      original_source_url: 'https://careers.example.com/jobs/12345',
    });

    const [searchUrl, searchInit] = transport.mock.calls[0];
    expect(String(searchUrl)).toBe('https://api.coresignal.com/cdapi/v2/job_multi_source/search/es_dsl?items_per_page=50');
    expect(searchInit?.method).toBe('POST');
    expect(new Headers(searchInit?.headers).get('apikey')).toBe('coresignal-test-secret');
    const searchBody = JSON.parse(String(searchInit?.body));
    expect(searchBody.sort).toBeUndefined();
    expect(searchBody.query.range.updated_at.gte).toBe('now-24h');

    const [collectUrl, collectInit] = transport.mock.calls[1];
    const collect = new URL(String(collectUrl));
    expect(collect.pathname).toBe('/cdapi/v2/job_multi_source/collect/12345');
    expect(collect.searchParams.getAll('fields')).toContain('job_sources');
    expect(collect.searchParams.getAll('fields')).not.toContain('recruiter');
    expect(new Headers(collectInit?.headers).get('apikey')).toBe('coresignal-test-secret');
    expect(collectInit?.method).toBe('GET');
  });

  it('uses documented items_per_page pagination and flags overflow without pretending the slice is complete', async () => {
    const transport = vi.fn().mockResolvedValueOnce(jsonResponse(
      ['12345', '12346'],
      { 'x-total-results': '70', 'x-total-pages': '2', 'x-next-page-after': '2026-12-27,12346' },
    )).mockResolvedValueOnce(jsonResponse(activeJob))
      .mockResolvedValueOnce(jsonResponse({ ...activeJob, job_id: 12346, id: undefined }));

    const result = await createCoresignalAdapter().fetchDetailed!({
      board: 'all',
      company: 'Coresignal',
      env: approvedEnv,
      transport,
    });

    const [url, init] = transport.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('items_per_page')).toBe('50');
    expect(JSON.parse(String(init?.body)).from).toBeUndefined();
    expect(result.partial).toBe(true);
    expect(result.total).toBe(70);
    expect(result.listings).toHaveLength(2);
  });

  it('never collects more than 50 records during a scheduled pass', async () => {
    const ids = Array.from({ length: 60 }, (_, index) => String(1000 + index));
    const transport = vi.fn().mockResolvedValueOnce(jsonResponse(ids, { 'x-total-results': '60' }));
    for (let index = 0; index < 50; index += 1) {
      transport.mockResolvedValueOnce(jsonResponse({
        ...activeJob,
        job_id: 1000 + index,
        external_url: `https://careers.example.com/jobs/${1000 + index}`,
      }));
    }

    const result = await createCoresignalAdapter().fetchDetailed!({
      board: 'all',
      company: 'Coresignal',
      env: approvedEnv,
      transport,
    });

    expect(transport).toHaveBeenCalledTimes(51);
    expect(result.listings).toHaveLength(50);
    expect(result.partial).toBe(true);
  });
  it('never imports expired, inactive, deleted or past-valid-through postings', async () => {
    const inactive = { ...activeJob, job_id: 200, status: 2 };
    const deleted = { ...activeJob, job_id: 201, status: 3 };
    const expired = { ...activeJob, job_id: 202, job_id_expired: 1 };
    const pastValidThrough = { ...activeJob, job_id: 203, valid_through: '2020-01-01T00:00:00Z' };
    const malformedValidThrough = { ...activeJob, job_id: 204, valid_through: 'not-a-date' };
    const transport = vi.fn()
      .mockResolvedValueOnce(jsonResponse(['200', '201', '202', '203', '204'], { 'x-total-results': '5' }))
      .mockResolvedValueOnce(jsonResponse(inactive))
      .mockResolvedValueOnce(jsonResponse(deleted))
      .mockResolvedValueOnce(jsonResponse(expired))
      .mockResolvedValueOnce(jsonResponse(pastValidThrough))
      .mockResolvedValueOnce(jsonResponse(malformedValidThrough));

    const result = await createCoresignalAdapter().fetchDetailed!({
      board: 'all',
      company: 'Coresignal',
      env: approvedEnv,
      transport,
    });

    expect(result.listings).toEqual([]);
    expect(result.removedSourceJobIds).toEqual(['200', '201', '202', '203', '204']);
  });

  it('does not invent a URL when provider records lack a valid HTTPS original link', async () => {
    const noUrl = {
      ...activeJob,
      external_url: 'javascript:alert(1)',
      job_sources: [],
    };
    const transport = vi.fn()
      .mockResolvedValueOnce(jsonResponse(['12345'], { 'x-total-results': '1' }))
      .mockResolvedValueOnce(jsonResponse(noUrl));

    const result = await createCoresignalAdapter().fetchDetailed!({
      board: 'all',
      company: 'Coresignal',
      env: approvedEnv,
      transport,
    });

    expect(result.listings).toEqual([]);
    expect(result.skipped).toBe(1);
    expect(result.removedSourceJobIds).toEqual([]);
  });

  it('rejects any non-all board before making provider requests', async () => {
    const transport = vi.fn();
    await expect(createCoresignalAdapter().fetch({
      board: 'p0',
      company: 'Coresignal',
      env: approvedEnv,
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);
    expect(transport).not.toHaveBeenCalled();
  });
});
