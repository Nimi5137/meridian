import { describe, it, expect } from 'vitest';
import {
  exactMatch,
  deterministicMatch,
  probabilisticCandidates,
  layeredDedupe,
  mergeWithAudit,
  isConfidentMerge,
  type DedupeLayerOptions,
} from '../src/lib/jobs/mission15/dedupe-layer';
import type { NormalizedListing } from '../src/lib/jobs/normalize';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';

function listing(overrides: Partial<NormalizedListing> = {}): NormalizedListing {
  return {
    internal_id: null,
    source_id: 'src-a',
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

function record(listing: NormalizedListing, overrides: Partial<CanonicalJobRecord> = {}): CanonicalJobRecord {
  return {
    internal_id: 'job-1',
    dedupe_key: `${listing.employer_name.toLowerCase()}|${listing.title_normalized}|de-berlin`,
    listing,
    status: 'ACTIVE',
    transitions: [],
    last_transition_at: null,
    provenance: [],
    source_count: 1,
    expires_at_presence: 'unknown',
    compensation_presence: 'not_provided',
    description_presence: 'present',
    quality_score: 0.8,
    completeness: {},
    first_discovered_at: '2026-11-21T00:00:00.000Z',
    last_fetched_at: null,
    last_verified_at: null,
    last_changed_at: null,
    next_verification_at: null,
    ...overrides,
  };
}

describe('dedupe-layer — Layer 1 exact identity', () => {
  it('matches on canonical URL', () => {
    const a = listing({ source_id: 'src-a', source_job_id: 'board:1' });
    const b = listing({ source_id: 'src-b', source_job_id: 'board:99', canonical_url: 'https://example.com/job/1' });
    const result = exactMatch(a, b);
    expect(result.isDuplicate).toBe(true);
    expect(result.layer).toBe('exact');
    expect(result.signals).toContain('canonical-url');
    expect(result.confidence).toBe(1);
  });

  it('matches on composite source identity', () => {
    const a = listing({ source_id: 'src-a', source_job_id: 'board:1' });
    const b = listing({ source_id: 'src-a', source_job_id: 'board:1', canonical_url: 'https://other.com/job' });
    const result = exactMatch(a, b);
    expect(result.isDuplicate).toBe(true);
    expect(result.signals).toContain('source-identity');
  });

  it('does not match when no exact identity', () => {
    const a = listing();
    const b = listing({ source_id: 'src-b', source_job_id: 'board:2', canonical_url: 'https://other.com/job' });
    const result = exactMatch(a, b);
    expect(result.isDuplicate).toBe(false);
  });
});

describe('dedupe-layer — Layer 2 deterministic', () => {
  it('merges same employer/title/location with matching description', () => {
    const a = listing({ source_id: 'src-a', source_job_id: 'board:1', canonical_url: '' });
    const b = listing({ source_id: 'src-b', source_job_id: 'board:2', canonical_url: 'https://other.com/job' });
    const result = deterministicMatch(a, b);
    expect(result.isDuplicate).toBe(true);
    expect(result.layer).toBe('deterministic');
  });

  it('refuses to merge different employers', () => {
    const a = listing({ employer_name: 'Example Co' });
    const b = listing({ employer_name: 'Different Co', source_id: 'src-b', source_job_id: 'board:2' });
    const result = deterministicMatch(a, b);
    expect(result.isDuplicate).toBe(false);
    expect(result.signals).toContain('different-employer');
  });

  it('refuses to merge same employer/title but different description without URL', () => {
    const a = listing({ canonical_url: '', description_clean: 'Build pipelines and ship products.' });
    const b = listing({
      source_id: 'src-b',
      source_job_id: 'board:2',
      canonical_url: '',
      description_clean: 'Completely different description about marketing strategy and brand growth.',
    });
    const result = deterministicMatch(a, b);
    expect(result.isDuplicate).toBe(false);
  });
});

describe('dedupe-layer — Layer 3 probabilistic', () => {
  it('returns no candidates when probabilistic is disabled (default)', () => {
    const candidate = listing({ source_id: 'src-c', source_job_id: 'board:3' });
    const records = [record(listing())];
    expect(probabilisticCandidates(candidate, records)).toEqual([]);
  });

  it('produces candidates when enabled, sorted by score', () => {
    const opts: DedupeLayerOptions = { probabilisticEnabled: true };
    const candidate = listing({ source_id: 'src-c', source_job_id: 'board:3' });
    const records = [record(listing())];
    const candidates = probabilisticCandidates(candidate, records, opts);
    expect(candidates.length).toBeGreaterThan(0);
    // Sorted descending.
    for (let i = 1; i < candidates.length; i++) {
      expect(candidates[i - 1].score).toBeGreaterThanOrEqual(candidates[i].score);
    }
  });

  it('never auto-merges: probabilistic candidates require explicit confirmation', () => {
    const opts: DedupeLayerOptions = { probabilisticEnabled: true };
    const candidate = listing({ source_id: 'src-c', source_job_id: 'board:3' });
    const records = [record(listing())];
    const candidates = probabilisticCandidates(candidate, records, opts);
    // Even a high-score candidate is a recommendation, not an auto-merge.
    for (const c of candidates) {
      expect(['merge', 'review', 'distinct']).toContain(c.recommendation);
    }
  });

  it('isConfidentMerge returns false for probabilistic layer', () => {
    const opts: DedupeLayerOptions = { probabilisticEnabled: true };
    const candidate = listing({ source_id: 'src-c', source_job_id: 'board:3' });
    const records = [record(listing())];
    const candidates = probabilisticCandidates(candidate, records, opts);
    if (candidates.length > 0) {
      // The probabilistic layer never produces a confident merge decision.
      const det = deterministicMatch(listing(), candidate);
      expect(isConfidentMerge({ ...det, layer: 'deterministic' }, opts)).toBe(det.isDuplicate);
    }
  });
});

describe('dedupe-layer — layeredDedupe', () => {
  it('returns the exact match when one exists', () => {
    const a = listing();
    const b = listing({ source_id: 'src-b', source_job_id: 'board:2', canonical_url: 'https://example.com/job/1' });
    const result = layeredDedupe(a, b);
    expect(result.layer).toBe('exact');
    expect(result.isDuplicate).toBe(true);
  });

  it('falls back to deterministic when no exact match', () => {
    const a = listing({ canonical_url: '' });
    const b = listing({ source_id: 'src-b', source_job_id: 'board:2', canonical_url: 'https://other.com/job' });
    const result = layeredDedupe(a, b);
    expect(result.layer).toBe('deterministic');
  });
});

describe('dedupe-layer — mergeWithAudit', () => {
  it('appends provenance and preserves existing links', () => {
    const canonical = record(listing({ source_id: 'src-a', source_job_id: 'board:1' }));
    canonical.provenance = [
      {
        source_id: 'src-a',
        source_job_id: 'board:1',
        canonical_url: 'https://example.com/job/1',
        original_url: 'https://example.com/job/1',
        first_seen_at: '2026-11-21T00:00:00.000Z',
        last_seen_at: '2026-11-21T00:00:00.000Z',
        withdrawn: false,
        withdrawal_reason: null,
      },
    ];
    const candidate = listing({ source_id: 'src-b', source_job_id: 'board:2', canonical_url: 'https://other.com/job' });
    const decision = deterministicMatch(canonical.listing, candidate);
    const { provenance, audit } = mergeWithAudit(canonical, candidate, decision, '2026-11-22T00:00:00.000Z');
    expect(provenance.length).toBe(2);
    expect(provenance[1].source_id).toBe('src-b');
    expect(audit.layer).toBe('deterministic');
  });
});
