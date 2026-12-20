import { describe, expect, it } from 'vitest';
import { careerEntrySchema } from '../src/lib/cv/career-entry';

const base = {
  title: 'Regional award',
  organization: 'Professional Association',
  description: 'Recognized for a project.',
};

describe('career entry date rules', () => {
  it('uses one received date instead of a date range for awards', () => {
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'award',
      start_date: '2025-01-01',
      start_date_precision: 'day',
      end_date: '',
      end_date_precision: 'unknown',
    }).success).toBe(true);
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'award',
      start_date: '2025-01-01',
      start_date_precision: 'day',
      end_date: '2025-01-02',
      end_date_precision: 'day',
    }).success).toBe(false);
  });

  it('uses one publication date instead of a date range', () => {
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'publication',
      start_date: '2025-01-01',
      start_date_precision: 'day',
      end_date: '',
      end_date_precision: 'unknown',
    }).success).toBe(true);
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'publication',
      start_date: '2025-01-01',
      start_date_precision: 'day',
      end_date: '2025-02-01',
      end_date_precision: 'day',
    }).success).toBe(false);
  });

  it('continues to accept valid date ranges for experience', () => {
    expect(careerEntrySchema.safeParse({
      ...base,
      kind: 'experience',
      start_date: '2024-01-01',
      start_date_precision: 'day',
      end_date: '2025-01-01',
      end_date_precision: 'day',
    }).success).toBe(true);
  });
});
