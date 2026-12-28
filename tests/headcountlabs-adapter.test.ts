import { describe, expect, it, vi } from 'vitest';
import { createHeadcountLabsAdapter } from '../src/lib/jobs/headcountlabs-adapter';
import { BlockedSourceError } from '../src/lib/jobs/blocked-source';

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const env = {
  HEADCOUNTLABS_API_KEY: 'headcount-secret-test',
  HEADCOUNTLABS_ODBL_ACCEPTED: 'true',
  HEADCOUNTLABS_EMPLOYER_NAME_RIGHTS_APPROVED: 'true',
};

const sampleJob = {
  job_id: 'a1234567-1234-4234-8234-123456789abc',
  currentness: 'current',
  stale: false,
  employer_name: { state: 'known', value: 'Example Systems' },
  title: { state: 'known', value: 'Senior Software Engineer' },
  description: { state: 'known', value: 'Build reliable software systems for customers around the world.' },
  work_arrangement: { state: 'known', value: 'hybrid' },
  locations: [{ state: 'known', value: { city: 'Budapest', country: 'HU', region: 'Budapest' } }],
  job_updated_at: '2026-12-27T09:00:00Z',
  postings: [{
    posting_id: 'posting-1',
    source: 'greenhouse',
    source_posting_id: 'job-123',
    posting_status: 'listed',
    posting_url: { state: 'known', value: 'https://careers.example.com/jobs/123' },
    application_url: { state: 'known', value: 'https://careers.example.com/jobs/123/apply' },
    source_posted_at: '2026-12-26T08:00:00Z',
    last_completed_fetch_at: '2026-12-27T08:00:00Z',
    attribution: { required: true, text: 'Listed by Example Board', link: 'https://jobs.example.com' },
    location: { state: 'known', value: { city: 'Budapest', country: 'HU' } },
    pay: { state: 'known', value: { minimum: 50000, maximum: 70000, currency: 'EUR', period: 'year' } },
  }],
};

describe('Headcount Labs adapter', () => {
  it('fails closed without credentials or explicit ODbL acceptance', async () => {
    const transport = vi.fn();
    const adapter = createHeadcountLabsAdapter();
    await expect(adapter.fetch({ board: 'global', company: 'Headcount Labs', env: {}, transport }))
      .rejects.toBeInstanceOf(BlockedSourceError);
    await expect(adapter.fetch({
      board: 'global',
      company: 'Headcount Labs',
      env: { HEADCOUNTLABS_API_KEY: 'key-only' },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);
    await expect(adapter.fetch({
      board: 'global',
      company: 'Headcount Labs',
      env: { HEADCOUNTLABS_API_KEY: 'key-only', HEADCOUNTLABS_ODBL_ACCEPTED: 'true' },
      transport,
    })).rejects.toBeInstanceOf(BlockedSourceError);
    expect(transport).not.toHaveBeenCalled();
  });

  it('maps current jobs, preserves original links and attribution, and uses the bearer key', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      data: [{ event_id: 'evt-1', job_id: sampleJob.job_id, type: 'created', occurred_at: '2026-12-27T09:00:00Z', job: sampleJob }],
      resume_cursor: 'resume-1',
      has_more: false,
      snapshot_watermark: '2026-12-27T09:01:00Z',
    }));
    const result = await createHeadcountLabsAdapter().fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env,
      transport,
    });
    expect(result).toMatchObject({
      partial: false,
      pages: 1,
      skipped: 0,
      checkpoint: { cursor: null, since: '2026-12-27T09:01:00.000Z' },
    });
    expect(result.listings).toHaveLength(1);
    expect(result.listings[0]).toMatchObject({
      id: sampleJob.job_id,
      source_id: 'headcountlabs',
      title: 'Senior Software Engineer',
      company: 'Example Systems',
      url: 'https://careers.example.com/jobs/123',
      location: { city: 'Budapest', country: 'HU' },
      last_verified_at: '2026-12-27T08:00:00.000Z',
    });
    expect(result.listings[0].source_meta).toMatchObject({
      provider: 'Headcount Labs Jobs API',
      database_license: 'ODbL-1.0',
      required_public_attribution: "Job data: Headcount Labs (https://headcountlabs.com), ODbL 1.0. Job descriptions belong to their employers. Job locations: GeoNames (CC BY 4.0). Company details © OpenStreetMap contributors and Overture Maps.",
      attribution_required: true,
      attribution_text: 'Listed by Example Board',
      application_url: 'https://careers.example.com/jobs/123/apply',
    });
    const [url, init] = transport.mock.calls[0];
    expect(String(url)).toContain('/v1/jobs/changes?limit=40&since=');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer headcount-secret-test');
  });

  it('does not persist employer-owned descriptions without separate rights approval', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      data: [{ event_id: 'evt-2', job_id: sampleJob.job_id, type: 'created', job: sampleJob }],
      resume_cursor: 'resume-2',
      has_more: false,
      snapshot_watermark: '2026-12-27T09:01:00Z',
    }));
    const result = await createHeadcountLabsAdapter().fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env,
      transport,
    });
    expect(result.listings[0].description).toBe('');
    const [url] = transport.mock.calls[0];
    expect(String(url)).not.toContain('description');
    expect(result.listings[0].source_meta).toMatchObject({ description_rights_approved: false });
  });

  it('keeps approved employer descriptions in the transient field, never the ordinary description field', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      data: [{ event_id: 'evt-3', job_id: sampleJob.job_id, type: 'updated', job: sampleJob }],
      resume_cursor: 'resume-3',
      has_more: false,
      snapshot_watermark: '2026-12-27T09:01:00Z',
    }));
    const result = await createHeadcountLabsAdapter().fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env: {
        ...env,
        HEADCOUNTLABS_DESCRIPTION_RIGHTS_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_TDM_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_AI_PROCESSING_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_ALLOWED_SOURCES: 'greenhouse',
      },
      transport,
    });
    expect(result.listings[0].description).toBe('');
    expect(result.listings[0].description_for_intelligence).toContain('Build reliable software');
    expect(result.listings[0].source_meta).toMatchObject({
      description_source_id: 'greenhouse',
      description_source_rights_approved: true,
    });
  });

  it('records expiry events as source removals, not as invented job records', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      data: [{ event_id: 'evt-4', job_id: sampleJob.job_id, type: 'expired', occurred_at: '2026-12-27T09:00:00Z' }],
      resume_cursor: 'resume-4',
      has_more: false,
      snapshot_watermark: '2026-12-27T09:01:00Z',
    }));
    const result = await createHeadcountLabsAdapter().fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env,
      transport,
    });
    expect(result.listings).toEqual([]);
    expect(result.removedSourceJobIds).toEqual([sampleJob.job_id]);
  });

  it('persists the opaque cursor when a bounded page has more events', async () => {
    const transport = vi.fn().mockResolvedValue(jsonResponse({
      data: [{ event_id: 'evt-partial', job_id: sampleJob.job_id, type: 'created', occurred_at: '2026-12-27T09:01:00Z', job: sampleJob }],
      resume_cursor: 'opaque-cursor-next',
      has_more: true,
      snapshot_watermark: '2026-12-27T09:01:00Z',
    }));
    const result = await createHeadcountLabsAdapter().fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env,
      checkpoint: { cursor: null, since: '2026-12-26T09:00:00Z' },
      transport,
    });
    expect(result.partial).toBe(true);
    expect(result.checkpoint).toEqual({
      cursor: 'opaque-cursor-next',
      since: '2026-12-26T09:00:00.000Z',
    });
    expect(String(transport.mock.calls[0][0])).toContain('limit=40');
  });

  it('resumes with after cursor and falls back to since if a published catalogue invalidates the cursor', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ error: { code: 'invalid_request' } }, 400))
      .mockResolvedValueOnce(jsonResponse({
        data: [],
        resume_cursor: 'fresh-cursor',
        has_more: false,
        snapshot_watermark: '2026-12-27T10:00:00Z',
      }));
    const result = await createHeadcountLabsAdapter().fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env,
      checkpoint: { cursor: 'old-cursor', since: '2026-12-26T10:00:00Z' },
      transport,
    });
    expect(result.partial).toBe(false);
    expect(result.checkpoint).toEqual({ cursor: null, since: '2026-12-27T10:00:00.000Z' });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(String(transport.mock.calls[0][0])).toContain('after=old-cursor');
    expect(String(transport.mock.calls[1][0])).toContain('since=2026-12-26T10%3A00%3A00.000Z');
  });
});
