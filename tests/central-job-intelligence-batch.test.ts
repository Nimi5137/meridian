import { describe, expect, it } from 'vitest';
import { filterReusableCentralJobEvaluations, resolveCentralJobIntelligenceBatchLimit, selectPendingCentralJobs } from '../src/lib/jobs/central-job-intelligence-batch';

describe('central job intelligence worker batch sizing', () => {
  it('uses the full deterministic batch when no extraction provider is configured', () => {
    expect(resolveCentralJobIntelligenceBatchLimit(false)).toBe(50);
  });

  it('keeps the conservative batch when an external extraction provider is configured', () => {
    expect(resolveCentralJobIntelligenceBatchLimit(true)).toBe(15);
  });

  it('respects explicit smaller batch limits', () => {
    expect(resolveCentralJobIntelligenceBatchLimit(false, 12)).toBe(12);
    expect(resolveCentralJobIntelligenceBatchLimit(true, 5)).toBe(5);
  });

  it('clamps explicit limits to the supported range and handles invalid values safely', () => {
    expect(resolveCentralJobIntelligenceBatchLimit(false, 500)).toBe(50);
    expect(resolveCentralJobIntelligenceBatchLimit(false, 0)).toBe(1);
    expect(resolveCentralJobIntelligenceBatchLimit(false, -10)).toBe(1);
    expect(resolveCentralJobIntelligenceBatchLimit(false, Number.NaN)).toBe(50);
    expect(resolveCentralJobIntelligenceBatchLimit(true, Number.POSITIVE_INFINITY)).toBe(15);
  });
});

describe('central job intelligence page selection', () => {
  const jobs = [
    { id: 'old-retry', description: 'A'.repeat(50), discovered_at: '2026-01-01T00:00:00Z' },
    { id: 'new-never-tried', description: 'B'.repeat(50), discovered_at: '2026-12-01T00:00:00Z' },
    { id: 'old-never-tried', description: 'C'.repeat(50), discovered_at: '2026-02-01T00:00:00Z' },
    { id: 'completed', description: 'D'.repeat(50), discovered_at: '2026-03-01T00:00:00Z' },
    { id: 'short-description', description: 'Too short', discovered_at: '2025-01-01T00:00:00Z' },
    { id: 'unknown-date', description: 'E'.repeat(50), discovered_at: null },
  ];

  it('excludes completed and low-signal jobs, prioritizes never-attempted work, then retries oldest attempts', () => {
    const selected = selectPendingCentralJobs(
      jobs,
      new Map([['completed', {}]]),
      new Map([['old-retry', Date.parse('2026-12-10T00:00:00Z')]]),
      10,
    );
    expect(selected.map((job) => job.id)).toEqual([
      'old-never-tried',
      'new-never-tried',
      'unknown-date',
      'old-retry',
    ]);
  });

  it('returns only the requested number of jobs', () => {
    expect(selectPendingCentralJobs(jobs, new Map(), new Map(), 2)).toHaveLength(2);
  });
});

describe('central job evaluation refresh selection', () => {
  const refreshJobs = [
    { id: 'coresignal-1', source: 'coresignal', description: 'A sufficiently detailed job description for evaluation.' },
    { id: 'nav-1', source: 'nav', description: 'A sufficiently detailed job description for evaluation.' },
    { id: 'coresignal-2', source: 'coresignal', description: 'Another sufficiently detailed job description for evaluation.' },
  ];
  const isAiPermitted = (source: string) => source !== 'nav';

  it('requeues deterministic fallbacks when an approved extraction provider is configured', () => {
    const completed = new Map<string, unknown>([
      ['coresignal-1', { extraction_method: 'deterministic' }],
      ['nav-1', { extraction_method: 'deterministic' }],
      ['coresignal-2', { extraction_method: 'ai' }],
    ]);

    const reusable = filterReusableCentralJobEvaluations(refreshJobs, completed, true, isAiPermitted);
    const pending = selectPendingCentralJobs(refreshJobs, reusable, new Map(), 10);

    expect(pending.map((job) => job.id)).toEqual(['coresignal-1']);
    expect(reusable.has('nav-1')).toBe(true);
    expect(reusable.has('coresignal-2')).toBe(true);
  });

  it('keeps deterministic results reusable when no extraction provider is configured', () => {
    const completed = new Map<string, unknown>([
      ['coresignal-1', { extraction_method: 'deterministic' }],
    ]);

    const reusable = filterReusableCentralJobEvaluations(refreshJobs, completed, false, isAiPermitted);

    expect(reusable.has('coresignal-1')).toBe(true);
    expect(selectPendingCentralJobs(refreshJobs, reusable, new Map(), 10).map((job) => job.id))
      .not.toContain('coresignal-1');
  });

  it('does not repeatedly requeue deterministic results from sources that prohibit AI processing', () => {
    const completed = new Map<string, unknown>([
      ['nav-1', { extraction_method: 'deterministic' }],
    ]);

    const reusable = filterReusableCentralJobEvaluations(refreshJobs, completed, true, isAiPermitted);

    expect(reusable.has('nav-1')).toBe(true);
    expect(selectPendingCentralJobs(refreshJobs, reusable, new Map(), 10).map((job) => job.id))
      .not.toContain('nav-1');
  });

  it('does not treat a missing or malformed evaluation as complete for AI-eligible sources', () => {
    const completed = new Map<string, unknown>([
      ['coresignal-1', { extraction_method: 'deterministic' }],
      ['coresignal-2', { extraction_method: 'ai' }],
    ]);

    const reusable = filterReusableCentralJobEvaluations(refreshJobs, completed, true, isAiPermitted);

    expect(reusable.has('coresignal-1')).toBe(false);
    expect(reusable.has('coresignal-2')).toBe(true);
  });
});
