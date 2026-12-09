import { describe, it, expect } from 'vitest';
import {
  computeCompleteness,
  computeQualityScore,
  presenceOf,
  type FieldPresence,
} from '../src/lib/jobs/mission15/job-model';
import type { NormalizedListing } from '../src/lib/jobs/normalize';

function baseListing(overrides: Partial<NormalizedListing> = {}): NormalizedListing {
  return {
    internal_id: null,
    source_id: 'test',
    source_job_id: 'board:1',
    canonical_url: 'https://example.com/job/1',
    original_url: 'https://example.com/job/1',
    employer_name: 'Example Co',
    employer_id: null,
    first_discovered_at: '2026-11-21T00:00:00.000Z',
    title_original: 'Senior Engineer',
    title_normalized: 'senior engineer',
    occupation: null,
    seniority: 'senior',
    department: null,
    location: {
      country: 'DE',
      region: null,
      city: 'Berlin',
      postal_code: null,
      remote_eligible: false,
      remote_geography: null,
      workplace: 'on_site',
      original: 'Berlin',
    },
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
    description_original: 'Build pipelines.',
    description_clean: 'Build pipelines.',
    posted_at: '2026-11-21T00:00:00.000Z',
    discovered_at: '2026-11-21T00:00:00.000Z',
    last_fetched_at: null,
    last_verified_at: null,
    last_changed_at: null,
    next_verification_at: null,
    source_confidence: 1,
    source_updated_at: null,
    source_language: null,
    source_meta: {},
    ...overrides,
  };
}

describe('job-model — completeness', () => {
  it('computeCompleteness tracks all canonical fields', () => {
    const c = computeCompleteness(baseListing());
    expect(c.title).toBe(true);
    expect(c.employer).toBe(true);
    expect(c.location_country).toBe(true);
    expect(c.location_city).toBe(true);
    expect(c.employment_type).toBe(true);
    expect(c.seniority).toBe(true);
    expect(c.description).toBe(true);
    expect(c.posted_at).toBe(true);
    expect(c.canonical_url).toBe(true);
    expect(c.skills).toBe(false);
    expect(c.languages).toBe(false);
  });

  it('computeCompleteness reflects missing fields', () => {
    const c = computeCompleteness(baseListing({ title_normalized: '', employer_name: '' }));
    expect(c.title).toBe(false);
    expect(c.employer).toBe(false);
  });
});

describe('job-model — quality score', () => {
  it('returns 1.0 for a fully complete listing', () => {
    const listing = baseListing({
      skills: ['typescript'],
      languages: [{ name: 'en', proficiency: 'required', original: 'English' }],
      compensation: { min: 50000, max: 80000, currency: 'EUR', period: 'year', frequency: null },
    });
    const score = computeQualityScore(computeCompleteness(listing));
    expect(score).toBe(1);
  });

  it('returns a lower score for incomplete listings', () => {
    const listing = baseListing({
      title_normalized: '',
      employer_name: '',
      location: { ...baseListing().location, country: null, city: null },
      description_clean: '',
    });
    const score = computeQualityScore(computeCompleteness(listing));
    expect(score).toBeLessThan(0.3);
  });

  it('is deterministic', () => {
    const listing = baseListing();
    const s1 = computeQualityScore(computeCompleteness(listing));
    const s2 = computeQualityScore(computeCompleteness(listing));
    expect(s1).toBe(s2);
  });
});

describe('job-model — presence semantics', () => {
  it('presenceOf returns present for non-null values', () => {
    expect(presenceOf('value')).toBe('present');
  });

  it('presenceOf returns unknown for null without explicit signal', () => {
    expect(presenceOf(null)).toBe('unknown');
    expect(presenceOf(undefined)).toBe('unknown');
  });

  it('presenceOf honors explicit signals', () => {
    expect(presenceOf(null, 'not_provided')).toBe('not_provided');
    expect(presenceOf(null, 'not_applicable')).toBe('not_applicable');
    expect(presenceOf(null, 'explicitly_absent')).toBe('explicitly_absent');
    expect(presenceOf('x', 'present')).toBe('present');
  });

  it('all FieldPresence values are representable', () => {
    const values: FieldPresence[] = ['present', 'unknown', 'not_provided', 'not_applicable', 'explicitly_absent'];
    expect(values).toHaveLength(5);
  });
});
