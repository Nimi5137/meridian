import { describe, expect, it } from 'vitest';
import { resolveCentralJobIntelligenceBatchLimit, selectPendingCentralJobs } from '../src/lib/jobs/central-job-intelligence-batch';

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
      'old-retry',
      'unknown-date',
    ]);
  });

  it('returns only the requested number of jobs', () => {
    expect(selectPendingCentralJobs(jobs, new Map(), new Map(), 2)).toHaveLength(2);
  });
});
