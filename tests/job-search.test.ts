import { describe, it, expect } from 'vitest';
import { parseJobSearch, jobSearchHref, labelForSource, sourceLabels } from '../src/lib/jobs/search';

describe('job discovery search', () => {
  it('normalizes filters and preserves them in page links', () => {
    const search = parseJobSearch({
      q: '  data & research ',
      source: 'lever',
      sort: 'observed',
      page: '3',
    });

    expect(search).toEqual({
      q: 'data & research',
      source: 'lever',
      sort: 'observed',
      page: 3,
    });
    expect(jobSearchHref(search, 4)).toBe(
      '/jobs?q=data+%26+research&source=lever&sort=observed&page=4',
    );
  });

  it('rejects invalid sources, sorting and pages', () => {
    expect(parseJobSearch({ source: 'unknown', sort: 'other', page: '-2' })).toEqual({
      q: '',
      source: '',
      sort: 'date',
      page: 1,
    });
    expect(parseJobSearch({ page: '10001' }).page).toBe(1);
    expect(parseJobSearch({ page: '1e3' }).page).toBe(1);
  });

  it('bounds search and handles repeated parameters', () => {
    const parsed = parseJobSearch({
      q: ['a'.repeat(110), 'ignored'],
      source: ['ashby', 'lever'],
    });
    expect(parsed.q).toHaveLength(100);
    expect(parsed.source).toBe('ashby');
    expect(jobSearchHref(parsed, 1)).not.toContain('page=');
  });

  it('accepts Workable in the source filter and preserves it in pagination links', () => {
    const parsed = parseJobSearch({ source: 'workable' });

    expect(parsed.source).toBe('workable');
    expect(sourceLabels.workable).toBe('Workable');
    expect(jobSearchHref(parsed, 2)).toBe('/jobs?source=workable&page=2');
  });

  it('formats known and unknown provider IDs consistently', () => {
    expect(labelForSource('workable')).toBe('Workable');
    expect(labelForSource('lever_eu')).toBe('Lever EU');
    expect(labelForSource('future_provider')).toBe('future provider');
  });

  it('keeps Lever EU distinct from the global source', () => {
    const parsed = parseJobSearch({ source: 'lever_eu' });
    expect(parsed.source).toBe('lever_eu');
    expect(jobSearchHref(parsed, 2)).toBe('/jobs?source=lever_eu&page=2');
  });

  it('accepts sources used by the global job ingestion adapters', () => {
    for (const source of ['jobtech', 'usajobs', 'nav', 'remoteok', 'arbeitnow', 'theirstack']) {
      expect(parseJobSearch({ source }).source).toBe(source);
      expect(sourceLabels[source as keyof typeof sourceLabels]).toBeTruthy();
    }
  });
});
