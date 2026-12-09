/**
 * Meridian profile data model tests.
 *
 * Covers CEFR language comparison, date/experience-duration calculation with
 * overlap merging, license expiry, structural normalization of untrusted
 * input, and the no-invention guarantee (malformed input degrades to empty
 * rather than fabricated facts).
 */
import { describe, expect, it } from 'vitest';
import {
  bestLanguageLevel,
  cefrRank,
  emptyProfile,
  isExpired,
  languageMeetsRequirement,
  normalizeCefrLevel,
  normalizeEntries,
  normalizeLanguages,
  normalizeLicenses,
  parseCountryList,
  profileFromRaw,
  uniqueExperienceMonths,
  type CandidateProfile,
} from '../src/lib/jobs/profile-model';

const NOW = new Date('2026-06-01T00:00:00Z');

describe('CEFR language framework', () => {
  it('normalizes level strings case-insensitively', () => {
    expect(normalizeCefrLevel('b2')).toBe('B2');
    expect(normalizeCefrLevel(' C1 ')).toBe('C1');
    expect(normalizeCefrLevel('B3')).toBe(null);
    expect(normalizeCefrLevel('')).toBe(null);
  });

  it('ranks levels for comparison', () => {
    expect(cefrRank('A1')).toBe(0);
    expect(cefrRank('C2')).toBe(5);
    expect(cefrRank('B2')).toBe(3);
    expect(cefrRank('nope')).toBe(null);
  });

  it('meets requirements only at or above the required level', () => {
    expect(languageMeetsRequirement('C1', 'B2')).toBe(true);
    expect(languageMeetsRequirement('B2', 'B2')).toBe(true);
    expect(languageMeetsRequirement('B1', 'B2')).toBe(false);
  });

  it('finds the best matching language level', () => {
    const languages = [
      { language: 'English', level: 'B2' },
      { language: 'English', level: 'C1' },
      { language: 'German', level: 'A2' },
    ];
    expect(bestLanguageLevel(languages, 'English', 'B2')).toBe('C1');
    expect(bestLanguageLevel(languages, 'English', 'C2')).toBe(null);
    expect(bestLanguageLevel(languages, 'French', 'B1')).toBe(null);
  });
});

describe('experience duration from actual dates', () => {
  it('counts whole months between dates', () => {
    const entries = [
      { kind: 'experience' as const, title: 'A', organization: 'X', start_date: '2020-01-01', end_date: '2022-01-01', description: '' },
    ];
    expect(uniqueExperienceMonths(entries, NOW)).toBe(24);
  });

  it('merges overlapping ranges so nothing is double-counted', () => {
    const entries = [
      { kind: 'experience' as const, title: 'A', organization: 'X', start_date: '2020-01-01', end_date: '2024-01-01', description: '' },
      { kind: 'experience' as const, title: 'B', organization: 'Y', start_date: '2023-06-01', end_date: '2025-01-01', description: '' },
    ];
    // Merged: 2020-01 → 2025-01 = 60 months (not 48 + 19).
    expect(uniqueExperienceMonths(entries, NOW)).toBe(60);
  });

  it('ignores entries without dates', () => {
    const entries = [
      { kind: 'experience' as const, title: 'No dates', organization: 'X', start_date: null, end_date: null, description: '' },
    ];
    expect(uniqueExperienceMonths(entries, NOW)).toBe(0);
  });

  it('treats an open-ended entry as ongoing to now', () => {
    const entries = [
      { kind: 'experience' as const, title: 'Ongoing', organization: 'X', start_date: '2025-01-01', end_date: null, description: '' },
    ];
    expect(uniqueExperienceMonths(entries, NOW)).toBe(17);
  });
});

describe('license expiry', () => {
  it('detects expiry against a reference date', () => {
    expect(isExpired('2026-05-31', NOW)).toBe(true);
    expect(isExpired('2026-06-01', NOW)).toBe(false);
    expect(isExpired('2026-06-02', NOW)).toBe(false);
    expect(isExpired(null, NOW)).toBe(false);
  });
});

describe('structural normalization', () => {
  it('normalizes languages and drops invalid entries', () => {
    const languages = normalizeLanguages([
      { language: 'English', level: 'C1' },
      { language: '', level: 'B2' },
      { language: 'German', level: 'B9' },
      'not-an-object',
      { language: 'French', level: 'b2', verified: true },
    ]);
    expect(languages).toHaveLength(2);
    expect(languages[0]).toEqual({ language: 'English', level: 'C1', verified: false });
    expect(languages[1]).toEqual({ language: 'French', level: 'B2', verified: true });
  });

  it('normalizes licenses and rejects invalid dates', () => {
    const licenses = normalizeLicenses([
      { name: 'PMP', expires_at: '2027-01-01' },
      { name: '', expires_at: null },
      { name: 'AWS', expires_at: 'not-a-date' },
      { name: 'CFA' },
    ]);
    expect(licenses).toHaveLength(2);
    expect(licenses[1].expires_at).toBeNull();
  });

  it('normalizes career entries with valid kinds only', () => {
    const entries = normalizeEntries([
      { kind: 'experience', title: 'Engineer', organization: 'X', start_date: '2020-01-01', end_date: null },
      { kind: 'nonsense', title: 'Bad', organization: '' },
      { kind: 'education', title: 'MSc', organization: 'University' },
      'bad',
    ]);
    expect(entries).toHaveLength(2);
    expect(entries[0].kind).toBe('experience');
    expect(entries[1].kind).toBe('education');
  });

  it('parses country lists from comma/semicolon separators', () => {
    expect(parseCountryList('DE, NL; PT')).toEqual(['DE', 'NL', 'PT']);
    expect(parseCountryList('')).toEqual([]);
    expect(parseCountryList('  ')).toEqual([]);
  });
});

describe('profileFromRaw', () => {
  it('builds a profile from a raw record with structured sections', () => {
    const profile = profileFromRaw({
      full_name: 'Ada',
      headline: 'Engineer',
      skills: 'Python',
      languages: [{ language: 'English', level: 'C1' }],
      licenses: [{ name: 'PMP', expires_at: '2027-01-01' }],
      work_authorization: { text: 'EU citizen', countries: 'DE, NL' },
      employment_preferences: {
        workplace_type: 'remote',
        employment_type: 'full-time',
        preferred_countries: 'DE;NL',
        relocation: true,
      },
      salary_expectations: '60k',
    });
    expect(profile.full_name).toBe('Ada');
    expect(profile.languages).toHaveLength(1);
    expect(profile.licenses).toHaveLength(1);
    expect(profile.work_authorization?.countries).toEqual(['DE', 'NL']);
    expect(profile.employment_preferences.relocation).toBe(true);
    expect(profile.employment_preferences.preferred_countries).toEqual(['DE', 'NL']);
  });

  it('never invents data from malformed input', () => {
    expect(profileFromRaw(null).full_name).toBe('');
    expect(profileFromRaw({ full_name: 123 }).full_name).toBe('');
    expect(profileFromRaw({ languages: 'not-an-array' }).languages).toEqual([]);
    expect(profileFromRaw({ experience: [{ kind: 'bad' }] }).experience).toEqual([]);
  });

  it('keeps unknown structured input out of the profile', () => {
    const profile = profileFromRaw({ unknown_field: 'x', summary: 'hello' });
    expect(profile.summary).toBe('hello');
    expect((profile as unknown as Record<string, unknown>).unknown_field).toBeUndefined();
  });

  it('returns an empty profile for empty input', () => {
    const empty: CandidateProfile = emptyProfile();
    expect(empty.languages).toEqual([]);
    expect(empty.work_authorization).toBeNull();
    expect(empty.employment_preferences.relocation).toBe(false);
  });
});
