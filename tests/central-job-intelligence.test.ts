import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { normalizeCentralCategory } from '../src/lib/jobs/central-job-intelligence';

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
