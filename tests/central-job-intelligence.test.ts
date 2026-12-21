import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { buildDeterministicCentralJobIntelligence, normalizeCentralCategory } from '../src/lib/jobs/central-job-intelligence';

describe('central job requirement category normalization', () => {
  it('preserves canonical categories', () => {
    expect(normalizeCentralCategory('skill')).toBe('skill');
    expect(normalizeCentralCategory('employment_type')).toBe('employment_type');
    expect(normalizeCentralCategory('work_preference')).toBe('work_preference');
  });

  it('maps common model synonyms into the controlled taxonomy', () => {
    expect(normalizeCentralCategory('technical skills')).toBe('skill');
    expect(normalizeCentralCategory('certification')).toBe('license');
    expect(normalizeCentralCategory('responsibilities')).toBe('responsibility');
    expect(normalizeCentralCategory('salary')).toBe('compensation');
  });

  it('maps unrecognized model labels to other instead of failing the entire listing', () => {
    expect(normalizeCentralCategory('miscellaneous qualification')).toBe('other');
    expect(normalizeCentralCategory('')).toBe('other');
  });
});


describe('deterministic central job intelligence fallback', () => {
  it('extracts only explicit, unambiguous requirements and stays below definitive confidence', () => {
    const value = buildDeterministicCentralJobIntelligence(
      'Must have 5 years of AWS experience. AWS certification is mandatory. Python experience is preferred.',
    );

    expect(value.extraction_method).toBe('deterministic');
    expect(value.requirements.length).toBeGreaterThanOrEqual(2);
    expect(value.requirements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        text: 'AWS experience',
        category: 'experience',
        mandatory: true,
        quote: 'Must have 5 years of AWS experience.',
        context: '5 years',
      }),
      expect.objectContaining({
        text: 'AWS certification',
        category: 'license',
        mandatory: true,
        quote: 'AWS certification is mandatory.',
      }),
    ]));
    expect(value.jobCoverageConfidence).toBeGreaterThan(0);
    expect(value.jobCoverageConfidence).toBeLessThan(0.85);
    expect(value.seniority).toBe('unknown');
    expect(value.workplace_arrangement).toBe('unknown');
    expect(value.job_family).toBe('');
    expect(value.industry_tags).toEqual([]);
  });

  it('does not turn a negated or ambiguous requirement into a mandatory qualification', () => {
    const value = buildDeterministicCentralJobIntelligence(
      'No prior AWS experience required. We build useful products for customers.',
    );

    expect(value.extraction_method).toBe('deterministic');
    expect(value.requirements).toHaveLength(0);
    expect(value.jobCoverageConfidence).toBe(0);
  });

  it('leaves short or low-signal descriptions without a scoreable requirement set', () => {
    const value = buildDeterministicCentralJobIntelligence('Join our growing team. Apply now.');

    expect(value.requirements).toHaveLength(0);
    expect(value.jobCoverageConfidence).toBe(0);
    expect(value.extraction_method).toBe('deterministic');
  });
});
