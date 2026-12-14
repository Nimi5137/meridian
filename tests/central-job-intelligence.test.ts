import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { normalizeCentralCategory, normalizeStoredCategories } from '../src/lib/jobs/central-job-intelligence';
import { centralJobIntelligenceSchema } from '../src/lib/jobs/central-job-intelligence-schema';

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


  it('normalizes and clamps permissive provider fields before they are stored', () => {
    const raw = centralJobIntelligenceSchema.parse({
      summary: 'A'.repeat(500),
      job_family: 'B'.repeat(140),
      seniority: 'junior',
      workplace_arrangement: 'onsite',
      employment_type: 'permanent',
      skills: ['C'.repeat(140)],
      requirements: [{
        text: 'Requirement with valid source evidence',
        category: 'certifications',
        mandatory: true,
        importance: 9,
        quote: 'A'.repeat(240),
        context: 'D'.repeat(180),
      }],
      jobCoverageConfidence: 1.4,
    });
    const normalized = normalizeStoredCategories(raw);
    expect(normalized.seniority).toBe('entry_level');
    expect(normalized.workplace_arrangement).toBe('on_site');
    expect(normalized.employment_type).toBe('full_time');
    expect(normalized.requirements[0].category).toBe('license');
    expect(normalized.requirements[0].importance).toBe(5);
    expect(normalized.summary).toHaveLength(400);
    expect(normalized.job_family).toHaveLength(120);
    expect(normalized.skills[0]).toHaveLength(120);
    expect(normalized.requirements[0].quote).toHaveLength(200);
    expect(normalized.requirements[0].context).toHaveLength(150);
    expect(normalized.jobCoverageConfidence).toBe(1);
  });
  it('maps unrecognized model labels to other instead of failing the entire listing', () => {
    expect(normalizeCentralCategory('miscellaneous qualification')).toBe('other');
    expect(normalizeCentralCategory('')).toBe('other');
  });
});
