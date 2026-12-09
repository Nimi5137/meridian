import { describe, it, expect } from 'vitest';
import {
  normalizeText,
  normalizeDate,
  normalizeRequirement,
  normalizeRequirements,
  normalizeForMission15,
} from '../src/lib/jobs/mission15/normalize-pipeline';
import type { NormalizeMeta } from '../src/lib/jobs/normalize';

const meta: NormalizeMeta = {
  source: 'test',
  board: 'test-board',
  company: 'Test Co',
  now: '2026-11-21T00:00:00.000Z',
};

describe('normalize — adversarial text safety', () => {
  it('strips null bytes', () => {
    expect(normalizeText('hello\x00world')).toBe('helloworld');
  });

  it('strips control characters', () => {
    expect(normalizeText('hello\x0B\x0Cworld')).toBe('hello world');
  });

  it('collapses whitespace', () => {
    expect(normalizeText('hello   \n\t  world')).toBe('hello world');
  });

  it('NFC-normalizes unicode', () => {
    // Composed vs decomposed forms should normalize to the same output.
    const composed = 'café';
    const decomposed = 'café';
    expect(normalizeText(decomposed)).toBe(normalizeText(composed));
  });

  it('handles empty input', () => {
    expect(normalizeText('')).toBe('');
    expect(normalizeText('   ')).toBe('');
  });
});

describe('normalize — date normalization', () => {
  it('parses ISO 8601 strings', () => {
    expect(normalizeDate('2026-11-21T00:00:00.000Z')).toBe('2026-11-21T00:00:00.000Z');
  });

  it('parses epoch milliseconds (number)', () => {
    const result = normalizeDate(1700000000000);
    expect(result).toBe(new Date(1700000000000).toISOString());
  });

  it('parses epoch milliseconds (string)', () => {
    const result = normalizeDate('1700000000000');
    expect(result).toBe(new Date(1700000000000).toISOString());
  });

  it('parses date-only ISO', () => {
    const result = normalizeDate('2026-11-21');
    expect(result).toBe('2026-11-21T00:00:00.000Z');
  });

  it('returns null for unparseable dates (unknown, not wrong)', () => {
    expect(normalizeDate('not-a-date')).toBeNull();
    expect(normalizeDate('')).toBeNull();
    expect(normalizeDate(null)).toBeNull();
    expect(normalizeDate(undefined)).toBeNull();
  });

  it('does NOT guess ambiguous slash dates', () => {
    // 01/02/2026 could be Jan 2 or Feb 1; we return null (unknown).
    expect(normalizeDate('01/02/2026')).toBeNull();
  });

  it('is deterministic', () => {
    expect(normalizeDate('2026-11-21')).toBe(normalizeDate('2026-11-21'));
  });
});

describe('normalize — requirements', () => {
  it('classifies a required skill', () => {
    const r = normalizeRequirement('5 years of TypeScript experience');
    expect(r.kind).toBe('required');
    expect(r.category).toBe('experience');
  });

  it('classifies a preferred qualification', () => {
    const r = normalizeRequirement('Bachelor degree preferred');
    expect(r.kind).toBe('preferred');
    expect(r.category).toBe('education');
  });

  it('classifies certifications and licenses', () => {
    expect(normalizeRequirement('AWS certification required').category).toBe('certification');
    expect(normalizeRequirement('Driver license required').category).toBe('license');
  });

  it('normalizeRequirements preserves order and handles null', () => {
    expect(normalizeRequirements(null)).toEqual([]);
    const reqs = normalizeRequirements(['Bachelor degree', '5 years experience']);
    expect(reqs).toHaveLength(2);
    expect(reqs[0].text).toBe('Bachelor degree');
  });
});

describe('normalize — full pipeline', () => {
  it('normalizeForMission15 produces a NormalizedListing', () => {
    const raw = {
      id: '1',
      title: 'Senior Engineer',
      url: 'https://example.com/job/1',
      location: 'Berlin, DE',
      description: 'Build pipelines.',
      employmentType: 'full_time',
      posted_at: '2026-11-21T00:00:00.000Z',
    };
    const result = normalizeForMission15(raw, meta);
    expect(result.source_job_id).toBe('test-board:1');
    expect(result.title_normalized).toBe('senior engineer');
    expect(result.employment_type).toBe('full_time');
    expect(result.posted_at).toBe('2026-11-21T00:00:00.000Z');
  });

  it('applies adversarial text safety on the pipeline output', () => {
    const raw = {
      id: '1',
      title: 'Engineer\x00 Title',
      url: 'https://example.com/job/1',
      location: 'Berlin',
      description: 'Desc\x00ription',
    };
    const result = normalizeForMission15(raw, meta);
    expect(result.title_normalized).not.toContain('\x00');
    expect(result.description_clean).not.toContain('\x00');
  });

  it('handles multilingual input (NFC normalization)', () => {
    const raw = {
      id: '1',
      title: 'café',
      url: 'https://example.com/job/1',
      location: 'Budapest',
      description: 'Multilingual description',
    };
    const result = normalizeForMission15(raw, meta);
    expect(result.title_normalized).toBe('café');
  });
});
