import { describe, it, expect } from 'vitest';
import {
  normalizeListing,
  normalizeCountry,
  normalizeEmploymentType,
  normalizeSeniority,
  normalizeWorkplace,
  normalizeCurrency,
  normalizeAmount,
  normalizeSkillList,
  normalizeTitle,
  cleanDescription,
  fromFlatJob,
} from '../src/lib/jobs/normalize';

const meta = { source: 'greenhouse', board: 'example', company: 'Example Co', now: '2026-11-21T00:00:00.000Z' };

describe('country normalization (no fixed catalogue)', () => {
  it('standardizes ISO codes without enumerating countries', () => {
    expect(normalizeCountry('us')).toBe('US');
    expect(normalizeCountry('GB')).toBe('GB');
    expect(normalizeCountry('deu')).toBe('DEU');
    expect(normalizeCountry('  jp ')).toBe('JP');
    // An arbitrary country code passes through — coverage is not capped.
    expect(normalizeCountry('zz')).toBe('ZZ');
  });
  it('keeps free-text names in a consistent shape', () => {
    expect(normalizeCountry('United States')).toBe('United States');
    expect(normalizeCountry('')).toBeNull();
  });
});

describe('enum normalization', () => {
  it('normalizes employment types', () => {
    expect(normalizeEmploymentType('full-time')).toBe('full_time');
    expect(normalizeEmploymentType('Contract')).toBe('contract');
    expect(normalizeEmploymentType('internship')).toBe('internship');
    expect(normalizeEmploymentType('something-else')).toBe('unknown');
  });
  it('normalizes seniority', () => {
    expect(normalizeSeniority('Senior')).toBe('senior');
    expect(normalizeSeniority('entry-level')).toBe('entry_level');
    expect(normalizeSeniority('executive')).toBe('executive');
    expect(normalizeSeniority('?')).toBe('unknown');
  });
  it('normalizes workplace and honors remote hints', () => {
    expect(normalizeWorkplace('remote')).toBe('remote');
    expect(normalizeWorkplace('hybrid')).toBe('hybrid');
    expect(normalizeWorkplace('on-site')).toBe('on_site');
    expect(normalizeWorkplace(undefined, true)).toBe('remote');
    expect(normalizeWorkplace(undefined, false)).toBe('unknown');
  });
});

describe('compensation normalization', () => {
  it('normalizes currency codes and rejects malformed ones', () => {
    expect(normalizeCurrency('usd')).toBe('USD');
    expect(normalizeCurrency('EUR')).toBe('EUR');
    expect(normalizeCurrency('dollars')).toBeNull();
  });
  it('parses amounts including k-suffix and stays missing on garbage', () => {
    expect(normalizeAmount(50000)).toBe(50000);
    expect(normalizeAmount('50,000')).toBe(50000);
    expect(normalizeAmount('50k')).toBe(50000);
    expect(normalizeAmount('n/a')).toBeNull();
    expect(normalizeAmount(null)).toBeNull();
  });
});

describe('skill list normalization', () => {
  it('trims, dedupes case-insensitively and preserves original wording', () => {
    expect(normalizeSkillList(['React', 'react', ' TypeScript ', ''])).toEqual(['React', 'TypeScript']);
    expect(normalizeSkillList('Go, Rust; Go')).toEqual(['Go', 'Rust']);
    expect(normalizeSkillList(null)).toEqual([]);
  });
});

describe('title and description', () => {
  it('normalizes titles for comparison while preserving original', () => {
    expect(normalizeTitle('Senior Backend Engineer!')).toBe('senior backend engineer');
  });
  it('strips HTML and collapses whitespace in descriptions', () => {
    expect(cleanDescription('<p>Hello   <b>world</b></p>')).toBe('Hello world');
  });
});

describe('normalizeListing', () => {
  it('builds a full normalized model and preserves original facts', () => {
    const listing = normalizeListing(
      {
        id: '42',
        url: 'https://example.com/job/42',
        title: 'Senior Data Engineer',
        location: { country: 'DE', city: 'Berlin', region: 'Berlin' },
        description: '<p>Build pipelines</p>',
        employmentType: 'full-time',
        seniority: 'senior',
        skills: ['Python', 'python', 'Spark'],
        languages: [{ name: 'English', proficiency: 'required' }, 'German'],
        compensation: { min: 70000, max: 90000, currency: 'EUR', period: 'year' },
        postedAt: '2026-11-01T00:00:00.000Z',
      },
      meta,
    );
    expect(listing.source_job_id).toBe('example:42');
    expect(listing.canonical_url).toBe('https://example.com/job/42');
    expect(listing.title_original).toBe('Senior Data Engineer');
    expect(listing.title_normalized).toBe('senior data engineer');
    expect(listing.location.country).toBe('DE');
    expect(listing.location.city).toBe('Berlin');
    expect(listing.employment_type).toBe('full_time');
    expect(listing.seniority).toBe('senior');
    expect(listing.skills).toEqual(['Python', 'Spark']);
    expect(listing.languages).toHaveLength(2);
    expect(listing.languages[0]).toMatchObject({ name: 'English', proficiency: 'required' });
    expect(listing.compensation).toMatchObject({ min: 70000, max: 90000, currency: 'EUR', period: 'year' });
    expect(listing.posted_at).toBe('2026-11-01T00:00:00.000Z');
    expect(listing.description_clean).toBe('Build pipelines');
    // New listing is unverified, not automatically verified.
    expect(listing.last_verified_at).toBeNull();
  });

  it('keeps missing values missing rather than inventing them', () => {
    const listing = normalizeListing({ id: '1', title: 'Role', url: 'https://example.com/1' }, meta);
    expect(listing.location.country).toBeNull();
    expect(listing.compensation.min).toBeNull();
    expect(listing.compensation.currency).toBeNull();
    expect(listing.seniority).toBe('unknown');
    expect(listing.skills).toEqual([]);
  });

  it('rejects listings missing required identity', () => {
    expect(() => normalizeListing({ title: 'No id' }, meta)).toThrow('source job identifier');
    expect(() => normalizeListing({ id: '1' }, meta)).toThrow('missing a title');
    expect(() => normalizeListing(null as never, meta)).toThrow('Invalid raw listing');
  });

  it('rejects insecure or credential-bearing URLs', () => {
    expect(() =>
      normalizeListing({ id: '1', title: 'R', url: 'http://example.com/1' }, meta),
    ).toThrow();
  });

  it('derives remote workplace from a remote hint', () => {
    const listing = normalizeListing(
      { id: '1', title: 'R', url: 'https://example.com/1', workplaceType: 'remote' },
      meta,
    );
    expect(listing.location.workplace).toBe('remote');
    expect(listing.location.remote_eligible).toBe(true);
  });
});

describe('fromFlatJob', () => {
  it('adapts the existing flat job shape into the rich model', () => {
    const listing = fromFlatJob(
      {
        source: 'lever',
        source_id: 'board:9',
        title: 'Engineer',
        company: 'Example Co',
        location: 'London',
        description: 'Desc',
        listing_url: 'https://example.com/9',
        published_at: '2026-11-02T00:00:00.000Z',
        last_verified_at: '2026-11-03T00:00:00.000Z',
        active: true,
      },
      meta,
    );
    expect(listing.source_id).toBe('lever');
    expect(listing.source_job_id).toBe('example:9');
    expect(listing.location.original).toBe('London');
    expect(listing.posted_at).toBe('2026-11-02T00:00:00.000Z');
  });
});


describe('employer normalization across aggregator providers', () => {
  it('uses the listing employer instead of the provider name', () => {
    const listing = normalizeListing({
      id: 'provider-job-1',
      title: 'Platform Engineer',
      company: 'Hiring Company Ltd',
      url: 'https://example.com/jobs/provider-job-1',
    }, {
      source: 'adzuna',
      board: 'gb__all',
      company: 'Adzuna',
      now: '2026-12-12T10:00:00.000Z',
    });

    expect(listing.employer_name).toBe('Hiring Company Ltd');
  });

  it('falls back to the configured source company when the listing omits an employer', () => {
    const listing = normalizeListing({
      id: 'provider-job-2',
      title: 'Unattributed Role',
      url: 'https://example.com/jobs/provider-job-2',
    }, {
      source: 'jobtech',
      board: 'all',
      company: 'Swedish Public Employment Service',
      now: '2026-12-12T10:00:00.000Z',
    });

    expect(listing.employer_name).toBe('Swedish Public Employment Service');
  });
});
