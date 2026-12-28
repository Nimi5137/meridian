import { describe, expect, it, vi } from 'vitest';

import { createHeadcountLabsAdapter } from '../src/lib/jobs/headcountlabs-adapter';

const DESCRIPTION = 'Employer-owned job text that should only pass through the dedicated rights-gated intelligence path.';

function mockTransport() {
  const payload = {
    snapshot_watermark: '2026-12-28T12:00:00.000Z',
    has_more: false,
    data: [{
      type: 'created',
      job_id: 'hc-job-123',
      job: {
        job_id: 'hc-job-123',
        title: { value: 'Backend Engineer' },
        employer_name: { value: 'Example Employer' },
        description: { value: DESCRIPTION },
        work_arrangement: { value: 'remote' },
        currentness: 'current',
        stale: false,
        job_updated_at: '2026-12-28T10:00:00.000Z',
        postings: [{
          posting_status: 'listed',
          posting_id: 'posting-123',
          source_posting_id: 'source-posting-123',
          source: 'employer',
          posting_url: { value: 'https://employer.example/jobs/123' },
          application_url: { value: 'https://employer.example/apply/123' },
          source_posted_at: '2026-12-20T10:00:00.000Z',
          attribution: { required: false },
        }],
        locations: [],
      },
    }],
  };
  return vi.fn(async () => new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })) as unknown as typeof fetch;
}

const BASE_ENV = {
  HEADCOUNTLABS_API_KEY: 'test-key-not-real',
  HEADCOUNTLABS_ODBL_ACCEPTED: 'true',
  HEADCOUNTLABS_EMPLOYER_NAME_RIGHTS_APPROVED: 'true',
};

describe('Headcount description rights boundary', () => {
  it('never places employer text in the ordinary description field when approvals are absent', async () => {
    const adapter = createHeadcountLabsAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env: BASE_ENV,
      transport: mockTransport(),
    });

    expect(result.listings).toHaveLength(1);
    expect(result.listings[0].description).toBe('');
    expect(result.listings[0].description_for_intelligence).toBeUndefined();
    expect(result.listings[0].source_meta).toMatchObject({
      description_rights_approved: false,
      description_tdm_eligibility_approved: false,
      description_ai_processing_approved: false,
    });
  });

  it('exposes source text only as a transient field when all three approvals are explicitly true', async () => {
    const adapter = createHeadcountLabsAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env: {
        ...BASE_ENV,
        HEADCOUNTLABS_DESCRIPTION_RIGHTS_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_TDM_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_AI_PROCESSING_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_ALLOWED_SOURCES: 'employer',
      },
      transport: mockTransport(),
    });

    expect(result.listings).toHaveLength(1);
    expect(result.listings[0].description).toBe('');
    expect(result.listings[0].description_for_intelligence).toBe(DESCRIPTION);
    expect(JSON.stringify(result.listings[0].source_meta)).not.toContain(DESCRIPTION);
  });

  it('requires all approval flags independently', async () => {
    const adapter = createHeadcountLabsAdapter();
    const result = await adapter.fetchDetailed!({
      board: 'global',
      company: 'Headcount Labs',
      env: {
        ...BASE_ENV,
        HEADCOUNTLABS_DESCRIPTION_RIGHTS_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_TDM_APPROVED: 'true',
        HEADCOUNTLABS_DESCRIPTION_AI_PROCESSING_APPROVED: 'false',
        HEADCOUNTLABS_DESCRIPTION_ALLOWED_SOURCES: 'employer',
      },
      transport: mockTransport(),
    });
    expect(result.listings[0].description_for_intelligence).toBeUndefined();
    expect(result.listings[0].description).toBe('');
  });
});
