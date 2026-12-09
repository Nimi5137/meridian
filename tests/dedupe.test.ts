import { describe, it, expect } from 'vitest';
import {
  findDuplicate,
  type SourceLink,
  mergeProvenance,
  canonicalKey,
  similarity,
} from '../src/lib/jobs/dedupe';
import type { NormalizedListing } from '../src/lib/jobs/normalize';

function listing(overrides: Partial<NormalizedListing> = {}): NormalizedListing {
  return {
    internal_id: null,
    source_id: 'greenhouse',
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
    description_original: 'Build pipelines and ship products.',
    description_clean: 'Build pipelines and ship products.',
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

describe('similarity', () => {
  it('is 1 for identical text and low for disjoint text', () => {
    expect(similarity('build pipelines', 'build pipelines')).toBe(1);
    expect(similarity('react developer', 'senior accountant')).toBeLessThan(0.2);
  });
});

describe('canonicalKey', () => {
  it('is deterministic and normalizes whitespace', () => {
    expect(canonicalKey(listing())).toBe(canonicalKey(listing()));
    const a = listing({ employer_name: 'Example   Co' });
    const b = listing({ employer_name: 'Example Co' });
    expect(canonicalKey(a)).toBe(canonicalKey(b));
  });
});

describe('findDuplicate', () => {
  it('merges the same vacancy from a second source by canonical URL', () => {
    const existing = listing({ source_id: 'greenhouse', source_job_id: 'board:1' });
    const candidate = listing({
      source_id: 'lever',
      source_job_id: 'board:1',
      canonical_url: 'https://example.com/job/1',
    });
    const decision = findDuplicate(existing, candidate);
    expect(decision.isDuplicate).toBe(true);
    expect(decision.canonical_source_job_id).toBe('board:1');
    expect(decision.signals).toContain('canonical-url');
  });

  it('merges by employer+title+location when descriptions match', () => {
    const existing = listing({ description_clean: 'Build pipelines and ship products everywhere.' });
    const candidate = listing({
      source_id: 'ashby',
      source_job_id: 'ashby:1',
      canonical_url: 'https://ashby.example.com/job/1',
      description_clean: 'Build pipelines and ship products everywhere.',
    });
    const decision = findDuplicate(existing, candidate);
    expect(decision.isDuplicate).toBe(true);
    expect(decision.signals).toContain('title');
    expect(decision.signals).toContain('location');
  });

  it('does not merge different vacancies with similar titles', () => {
    const existing = listing({ title_normalized: 'senior engineer' });
    const candidate = listing({
      source_id: 'lever',
      source_job_id: 'board:2',
      title_original: 'Senior Engineer, Platform',
      title_normalized: 'senior engineer platform',
      location: { ...listing().location, city: 'Paris', country: 'FR' },
      canonical_url: 'https://example.com/job/2',
      description_clean: 'Completely different responsibilities.',
    });
    const decision = findDuplicate(existing, candidate);
    expect(decision.isDuplicate).toBe(false);
  });

  it('does not merge the same employer+role in different locations', () => {
    const existing = listing({ location: { ...listing().location, city: 'Berlin', country: 'DE' } });
    const candidate = listing({
      source_id: 'lever',
      source_job_id: 'board:3',
      location: { ...listing().location, city: 'Tokyo', country: 'JP' },
      canonical_url: 'https://example.com/job/3',
      description_clean: 'A distinctly different local role.',
    });
    const decision = findDuplicate(existing, candidate);
    expect(decision.isDuplicate).toBe(false);
    expect(decision.reason).toContain('different locations');
  });

  it('merges different-location postings only with strong description evidence', () => {
    const existing = listing({
      location: { ...listing().location, city: 'Berlin', country: 'DE' },
      description_clean: 'Build pipelines and ship products across the platform.',
    });
    const candidate = listing({
      source_id: 'lever',
      source_job_id: 'board:4',
      location: { ...listing().location, city: 'Tokyo', country: 'JP', remote_eligible: true },
      canonical_url: 'https://example.com/job/4',
      description_clean: 'Build pipelines and ship products across the platform.',
    });
    const decision = findDuplicate(existing, candidate);
    expect(decision.isDuplicate).toBe(true);
  });

  it('never merges different employers', () => {
    const existing = listing({ employer_name: 'Example Co' });
    const candidate = listing({
      employer_name: 'Other Corp',
      source_id: 'lever',
      source_job_id: 'board:5',
      canonical_url: 'https://example.com/job/5',
      description_clean: 'Build pipelines and ship products.',
    });
    const decision = findDuplicate(existing, candidate);
    expect(decision.isDuplicate).toBe(false);
    expect(decision.signals).toContain('different-employer');
  });

  it('matches canonical URLs differing only by trailing slash', () => {
    const existing = listing({ canonical_url: 'https://example.com/job/1' });
    const candidate = listing({
      source_id: 'lever',
      source_job_id: 'board:6',
      canonical_url: 'https://example.com/job/1/',
    });
    expect(findDuplicate(existing, candidate).isDuplicate).toBe(true);
  });
});

describe('mergeProvenance', () => {
  it('appends a new source link without dropping existing representations', () => {
    const canonical = listing({ source_job_id: 'board:1' });
    const candidate = listing({ source_id: 'lever', source_job_id: 'board:1' });
    const canonicalLinks: SourceLink[] = [
      {
        source_id: 'greenhouse',
        source_job_id: 'board:1',
        canonical_url: canonical.canonical_url,
        original_url: canonical.original_url,
        first_seen_at: '2026-11-21T00:00:00.000Z',
        last_seen_at: '2026-11-21T00:00:00.000Z',
      },
    ];
    const merged = mergeProvenance(canonical, candidate, '2026-11-22T00:00:00.000Z', canonicalLinks);
    expect(merged.sources).toHaveLength(2);
    expect(merged.sources.map((s) => s.source_id).sort()).toEqual(['greenhouse', 'lever']);
    expect(merged.canonical_source_job_id).toBe('board:1');
  });

  it('updates last-seen for a known source link', () => {
    const canonical = listing({ source_job_id: 'board:1' });
    const candidate = listing({ source_id: 'greenhouse', source_job_id: 'board:1' });
    const first = mergeProvenance(canonical, candidate, '2026-11-21T00:00:00.000Z');
    const again = mergeProvenance(canonical, candidate, '2026-11-23T00:00:00.000Z', first.sources);
    expect(again.sources).toHaveLength(1);
    expect(again.sources[0].last_seen_at).toBe('2026-11-23T00:00:00.000Z');
  });
});
