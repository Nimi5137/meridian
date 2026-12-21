import { describe, expect, it } from 'vitest';
import { resolveCentralJobIntelligenceBatchLimit } from '../src/lib/jobs/central-job-intelligence-batch';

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
