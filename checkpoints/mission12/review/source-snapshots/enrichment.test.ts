import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  enrichListing,
  enrichBatch,
  shouldEnrich,
  contentHash,
  jobEnrichmentSchema,
  type EnrichmentState,
} from '../src/lib/jobs/enrichment';
import type { Adapter, GenerateResult } from '../src/lib/ai/service';
import type { NormalizedListing } from '../src/lib/jobs/normalize';

function listing(overrides: Partial<NormalizedListing> = {}): NormalizedListing {
  const description =
    'We require 5 years of Python and AWS experience. Salary: 90k-120k USD per year.';
  return {
    internal_id: null,
    source_id: 'greenhouse',
    source_job_id: 'board:1',
    canonical_url: 'https://example.com/job/1',
    original_url: 'https://example.com/job/1',
    employer_name: 'Example Co',
    employer_id: null,
    first_discovered_at: '2026-11-21T00:00:00.000Z',
    title_original: 'Engineer',
    title_normalized: 'engineer',
    occupation: null,
    seniority: 'experienced',
    department: null,
    location: { country: 'US', region: null, city: 'NYC', postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'on_site', original: 'NYC' },
    employment_type: 'full_time',
    contract_duration: null,
    working_hours: null,
    compensation: { min: null, max: null, currency: null, period: 'unknown', frequency: null },
    benefits: null,
    skills: [],
    required_experience: null,
    education: null,
    certifications: [],
    licenses: [],
    languages: [],
    other_requirements: null,
    preferred_qualifications: null,
    description_original: description,
    description_clean: description,
    posted_at: '2026-11-01T00:00:00.000Z',
    discovered_at: '2026-11-21T00:00:00.000Z',
    last_fetched_at: '2026-11-21T00:00:00.000Z',
    last_verified_at: null,
    last_changed_at: null,
    next_verification_at: null,
    source_confidence: 1,
    source_updated_at: null,
    ...overrides,
  };
}

function mockAdapter(payload: unknown, provider = 'groq', model = 'mock-model'): Adapter {
  return {
    capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
    generate: vi.fn(async (): Promise<GenerateResult> => ({
      text: JSON.stringify(payload),
      provider: provider as GenerateResult['provider'],
      model,
    })),
  };
}

function failingAdapter(): Adapter {
  return {
    capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
    generate: vi.fn(async () => {
      throw new Error('provider unreachable');
    }),
  };
}

const validPayload = {
  skills: ['Python', 'AWS'],
  required_experience: '5 years',
  compensation: { min: 90000, max: 120000, currency: 'USD', period: 'year' },
  workplace_arrangement: 'on_site',
  employment_type: 'full_time',
  seniority: 'experienced',
  evidence: { skills: 'Python and AWS mentioned' },
};

describe('content hash and change detection', () => {
  it('hashes descriptions deterministically', () => {
    expect(contentHash('abc')).toBe(contentHash('abc'));
    expect(contentHash('abc')).not.toBe(contentHash('abd'));
  });

  it('enriches when there is no prior enrichment', () => {
    expect(shouldEnrich(listing(), null).needed).toBe(true);
  });

  it('skips re-enrichment when the description is unchanged', () => {
    const state: EnrichmentState = {
      description_hash: contentHash(listing().description_clean),
      enriched_at: '2026-11-21T00:00:00.000Z',
      provider: 'groq',
      model: 'm',
      degraded: false,
    };
    expect(shouldEnrich(listing(), state).needed).toBe(false);
  });

  it('re-enriches when the description changed', () => {
    const state: EnrichmentState = {
      description_hash: contentHash('old description'),
      enriched_at: '2026-11-21T00:00:00.000Z',
      provider: 'groq',
      model: 'm',
      degraded: false,
    };
    expect(shouldEnrich(listing(), state).needed).toBe(true);
  });
});

describe('enrichListing', () => {
  it('returns evidence-supported structured fields on success', async () => {
    const outcome = await enrichListing(mockAdapter(validPayload), listing());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.value.skills).toEqual(['Python', 'AWS']);
      expect(outcome.value.compensation).toMatchObject({ min: 90000, currency: 'USD' });
      expect(outcome.degraded).toBe(false);
    }
  });

  it('never fabricates: a provider failure yields a degraded, null result', async () => {
    const outcome = await enrichListing(failingAdapter(), listing());
    expect(outcome.ok).toBe(false);
    expect(outcome.degraded).toBe(true);
    expect(outcome.value.skills).toBeUndefined();
    expect(outcome.value.compensation).toBeUndefined();
    expect(outcome.value.seniority).toBe('unknown');
  });

  it('rejects an invalid structured response as a failure', async () => {
    const outcome = await enrichListing(mockAdapter({ skills: 'not-an-array' }), listing());
    expect(outcome.ok).toBe(false);
    expect(outcome.degraded).toBe(true);
  });

  it('accepts only schema-valid enrichment', () => {
    expect(jobEnrichmentSchema.safeParse(validPayload).success).toBe(true);
    expect(jobEnrichmentSchema.safeParse({ compensation: { min: -5 } }).success).toBe(false);
  });
});

describe('enrichBatch', () => {
  it('enriches new listings and reuses unchanged ones', async () => {
    const adapter = mockAdapter(validPayload);
    const states = new Map<string, EnrichmentState>([
      [
        'board:1',
        { description_hash: contentHash(listing().description_clean), enriched_at: 'x', provider: 'groq', model: 'm', degraded: false },
      ],
    ]);
    const result = await enrichBatch(adapter, [listing(), listing({ source_job_id: 'board:2' })], states);
    expect(result.summary.reused).toBe(1);
    expect(result.summary.enriched).toBe(1);
    expect(result.summary.failed).toBe(0);
  });

  it('records per-listing failures without aborting the batch', async () => {
    const adapter = failingAdapter();
    const result = await enrichBatch(adapter, [listing(), listing({ source_job_id: 'board:2' })], new Map());
    expect(result.summary.failed).toBe(2);
    expect(result.summary.enriched).toBe(0);
  });
});
