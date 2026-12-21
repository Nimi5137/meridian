import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  careerEntryDurationYears,
  EMPTY_CLAIMS,
  loadProfileEvidence,
  parseDocumentClaims,
  validateClaimsAgainstEvidence,
} from '../src/lib/applications/documents';
import type { SupabaseClient } from '@supabase/supabase-js';

describe('document claim payload validation', () => {
  it('defaults only an absent payload to the explicit empty claim set', () => {
    expect(parseDocumentClaims(undefined)).toEqual(parseDocumentClaims(EMPTY_CLAIMS));
  });

  it('rejects malformed or oversized claim payloads rather than erasing their evidence', () => {
    expect(() => parseDocumentClaims(null)).toThrow(/claim metadata is invalid/i);
    expect(() => parseDocumentClaims({ skills: [123] })).toThrow(/claim metadata is invalid/i);
    expect(() => parseDocumentClaims({
      skills: Array.from({ length: 101 }, (_, index) => `Skill ${index}`),
    })).toThrow(/claim metadata is invalid/i);
  });
});

describe('claim evidence normalization', () => {
  it('does not collapse meaningfully different punctuated skills', () => {
    const claims = parseDocumentClaims({ skills: ['C#'] });
    const violations = validateClaimsAgainstEvidence(claims, {
      skills: ['C++'],
      licenses: [],
      languages: [],
      workAuthorizations: [],
    });

    expect(violations).toContain('Skill not in profile evidence: C#');
  });

  it('matches case and accent variants without discarding punctuation', () => {
    const claims = parseDocumentClaims({ skills: ['CAFE', 'Node.js'] });
    const violations = validateClaimsAgainstEvidence(claims, {
      skills: ['Café', 'node.js'],
      licenses: [],
      languages: [],
      workAuthorizations: [],
    });

    expect(violations).toEqual([]);
  });

  it('rejects an experience duration claim that exceeds confirmed dated evidence', () => {
    const claims = parseDocumentClaims({
      experience: [{ title: 'Software Engineer', company: 'Acme', years: 5 }],
    });
    const violations = validateClaimsAgainstEvidence(claims, {
      skills: [],
      licenses: [],
      languages: [],
      workAuthorizations: [],
      experience: [{ title: 'Software Engineer', company: 'Acme', years: 2 }],
    });

    expect(violations).toContain('Experience not in profile evidence: Software Engineer at Acme (5 years claimed)');
  });

  it('fails closed on incomplete or malformed language evidence without throwing', () => {
    const claims = parseDocumentClaims({
      languages: [{ code: 'en', level: 'C1' }],
    });
    const violations = validateClaimsAgainstEvidence(claims, {
      skills: [],
      licenses: [],
      languages: [{ code: '', level: 'unknown' }, { code: 'de', level: undefined as unknown as string }],
      workAuthorizations: [],
    });

    expect(violations).toContain('Language not in profile evidence: en');
  });

  it('rejects duration claims when confirmed dates are unavailable', () => {
    const claims = parseDocumentClaims({
      experience: [{ title: 'Software Engineer', company: 'Acme', years: 2 }],
    });
    const violations = validateClaimsAgainstEvidence(claims, {
      skills: [],
      licenses: [],
      languages: [],
      workAuthorizations: [],
      experience: [{ title: 'Software Engineer', company: 'Acme' }],
    });

    expect(violations).toHaveLength(1);
  });

  it('allows a title/company claim when no duration is asserted', () => {
    const claims = parseDocumentClaims({
      experience: [{ title: 'Software Engineer', company: 'Acme' }],
    });
    const violations = validateClaimsAgainstEvidence(claims, {
      skills: [],
      licenses: [],
      languages: [],
      workAuthorizations: [],
      experience: [{ title: 'Software Engineer', company: 'Acme' }],
    });

    expect(violations).toEqual([]);
  });
});

describe('confirmed career-entry duration', () => {
  it('computes a date-backed duration using calendar elapsed time', () => {
    const years = careerEntryDurationYears('2022-01-01', '2024-01-01');
    expect(years).toBeCloseTo(2, 2);
  });

  it('uses the supplied clock for current roles', () => {
    const years = careerEntryDurationYears('2024-01-01', null, new Date('2025-01-01T00:00:00.000Z'));
    expect(years).toBeCloseTo(1, 2);
  });

  it('does not accept normalized invalid calendar dates or timestamp-shaped values', () => {
    expect(careerEntryDurationYears('2024-02-31', '2025-02-28')).toBeUndefined();
    expect(careerEntryDurationYears('2023-02-29', '2024-02-29')).toBeUndefined();
    expect(careerEntryDurationYears('2024-01-01T12:00:00Z', '2025-01-01')).toBeUndefined();
    expect(careerEntryDurationYears('2024-02-29', '2025-02-28')).toBeCloseTo(1, 2);
  });

  it('does not manufacture a duration from invalid or reversed dates', () => {
    expect(careerEntryDurationYears(undefined, '2024-01-01')).toBeUndefined();
    expect(careerEntryDurationYears('not-a-date', '2024-01-01')).toBeUndefined();
    expect(careerEntryDurationYears('2025-01-01', '2024-01-01')).toBeUndefined();
  });
});

describe('profile evidence loading for dated career entries', () => {
  it('loads start/end dates and attaches computed duration to confirmed experience', async () => {
    const dataByTable: Record<string, unknown[]> = {
      profile_skills: [],
      profile_licenses: [],
      profile_languages: [],
      profile_work_authorizations: [],
      career_entries: [{
        kind: 'experience',
        title: 'Software Engineer',
        organization: 'Acme',
        start_date: '2022-01-01',
        end_date: '2024-01-01',
        review_state: 'accepted',
        verification_level: 'user_confirmed',
      }],
      profile_field_sources: [],
    };

    const from = vi.fn((table: string) => {
      const result = { data: dataByTable[table] ?? [], error: null };
      const builder = {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        then: (resolve: (value: typeof result) => unknown) => Promise.resolve(resolve(result)),
      };
      return builder;
    });
    const db = { from } as unknown as SupabaseClient;
    const evidence = await loadProfileEvidence(db, 'user-1');

    expect(from).toHaveBeenCalledWith('career_entries');
    expect(evidence.experience?.[0]).toMatchObject({
      title: 'Software Engineer',
      company: 'Acme',
    });
    expect(evidence.experience?.[0].years).toBeCloseTo(2, 2);
  });
});
