import { describe, expect, it } from 'vitest';
import { careerEntrySchema } from '../src/lib/cv/career-entry';

const base = {
  title: 'Regional award',
  organization: 'Professional Association',
  description: 'Recognized for a project.',
};

describe('career entry date rules', () => {
  it('does not allow date ranges for awards', () => {
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'award',
      start_date: '',
      end_date: '',
    }).success).toBe(true);
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'award',
      start_date: '2025-01-01',
      end_date: '2025-01-02',
    }).success).toBe(false);
  });

  it('does not allow date ranges for publications', () => {
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'publication',
      start_date: '',
      end_date: '',
    }).success).toBe(true);
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'publication',
      start_date: '2025-01-01',
      end_date: '',
    }).success).toBe(false);
  });

  it('continues to accept valid date ranges for experience', () => {
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'experience',
      start_date: '2024-01-01',
      end_date: '2025-01-01',
    }).success).toBe(true);
  });
});
