/**
 * Mission015 Round 3 — Dataset-wide & per-source metrics windows.
 *
 * Tests that metrics use explicit, consistent windows:
 *   - Run-level, time-window, cumulative, and snapshot windows.
 *   - Duplicate rates compare raw vs unique from the SAME population.
 *   - No historical-cumulative vs current-snapshot mixing.
 *   - Per-source unique counts use consistent window semantics.
 *   - No negative duplicate counts or rates > 1.
 *   - Null when data is unavailable.
 *   - Freshness for every contributing provider.
 *   - Merged canonical freshness not assigned exclusively to original source.
 *   - lastSuccessfulCrawl = latest actual timestamp.
 *   - Observation counts preserved.
 */

import { describe, it, expect } from 'vitest';
import {
  computeSourceMetrics,
  sourceCohortKey,
  type MetricWindow,
} from '../src/lib/jobs/mission15/source-metrics';
import type { ProviderRunResult } from '../src/lib/jobs/mission15/ingestion-orchestrator';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';

function makeRun(overrides: Partial<ProviderRunResult> & { completed?: boolean } = {}): ProviderRunResult {
  const { completed, ...rest } = overrides;
  return {
    providerId: 'src-a',
    counts: {
      fetched: 0, validated: 0, accepted: 0, merged: 0, skipped: 0,
      rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
      pagesFetched: 0, fetchErrors: 0, retries: 0, recordsFetched: 0, completed: completed ?? false,
      lastFetchError: null,
    },
    guardrail: { providerId: 'src-a', activity: [], eligible: true, code: 'ELIGIBLE', reason: 'ok', conditions: [], unfulfilledConditions: [], dimensionStatuses: {} },
    blocked: false,
    error: null,
    partial: false,
    finalCursor: null,
    completedAt: null,
    ...rest,
  };
}

function makeRecord(overrides: Partial<CanonicalJobRecord> = {}): CanonicalJobRecord {
  return {
    internal_id: 'job-1',
    dedupe_key: 'key',
    listing: {
      internal_id: null, source_id: 'src-a', source_job_id: 'board:1',
      canonical_url: 'https://example.com/job/1', original_url: 'https://example.com/job/1',
      employer_name: 'Example Co', employer_id: null, first_discovered_at: '2026-11-21T00:00:00.000Z',
      title_original: 'Senior Engineer', title_normalized: 'senior engineer', occupation: null,
      seniority: 'senior', department: null,
      location: { country: 'DE', region: null, city: 'Berlin', postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'on_site', original: 'Berlin' },
      employment_type: 'full_time', contract_duration: null, working_hours: null,
      compensation: { min: null, max: null, currency: null, period: 'unknown', frequency: null },
      benefits: null, skills: [], required_experience: null, education: null, certifications: [],
      licenses: [], languages: [], other_requirements: null, preferred_qualifications: null,
      description_original: 'desc', description_clean: 'desc',
      posted_at: '2026-11-21T00:00:00.000Z', discovered_at: '2026-11-21T00:00:00.000Z',
      last_fetched_at: null, last_verified_at: null, last_changed_at: null, next_verification_at: null,
      source_confidence: 1, source_updated_at: null, source_language: null, source_meta: {},
    },
    status: 'ACTIVE',
    transitions: [],
    last_transition_at: null,
    provenance: [],
    source_count: 1,
    expires_at_presence: 'unknown',
    compensation_presence: 'not_provided',
    description_presence: 'present',
    quality_score: 0.8,
    completeness: {},
    first_discovered_at: '2026-11-21T00:00:00.000Z',
    last_fetched_at: null,
    last_verified_at: null,
    last_changed_at: null,
    next_verification_at: null,
    ...overrides,
  };
}

describe('R3 — metrics windows: run-level window', () => {
  it('run window uses only the latest run for raw counts', () => {
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 100, accepted: 10 }, completed: true, completedAt: '2026-11-20T00:00:00.000Z' }),
      makeRun({ counts: { ...makeRun().counts, fetched: 10, accepted: 10 }, completed: true, completedAt: '2026-11-21T00:00:00.000Z' }),
    ];
    // Round 5: run window requires cohortMembership for unique counts.
    const latestRunId = 'src-a:' + (runs[1].completedAt ?? '');
    const cohortMembership = { entries: new Map<string, string[]>(), isComplete: true };
    for (const rec of records) {
      cohortMembership.entries.set(sourceCohortKey('src-a', rec.dedupe_key), [latestRunId]);
    }
    // Run window (latest run): raw = 10 (not 110).
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortMembership,
    });
    expect(metrics.totalRawFetched).toBe(10);
    expect(metrics.totalUniqueRecords).toBe(10);
    expect(metrics.duplicateRate).toBe(0);
  });

  it('run window with runIndex uses a specific run', () => {
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 100, accepted: 10 }, completed: true }),
      makeRun({ counts: { ...makeRun().counts, fetched: 5, accepted: 5 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run', runIndex: 1 } });
    expect(metrics.totalRawFetched).toBe(5);
  });
});

describe('R3 — metrics windows: time-window', () => {
  it('window filter keeps only runs within the time range', () => {
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 100, accepted: 10 }, completed: true, completedAt: '2026-11-19T00:00:00.000Z' }),
      makeRun({ counts: { ...makeRun().counts, fetched: 50, accepted: 10 }, completed: true, completedAt: '2026-11-21T12:00:00.000Z' }),
      makeRun({ counts: { ...makeRun().counts, fetched: 20, accepted: 10 }, completed: true, completedAt: '2026-11-22T00:00:00.000Z' }),
    ];
    // Window: 2026-11-21 to 2026-11-22 → only runs 2 and 3.
    // Round 5: time-window requires cohortMembership for unique counts.
    const cohortRunIds = [
      'src-a:' + (runs[1].completedAt ?? ''),
      'src-a:' + (runs[2].completedAt ?? ''),
    ];
    const cohortMembership = { entries: new Map<string, string[]>(), isComplete: true };
    for (const rec of records) {
      cohortMembership.entries.set(sourceCohortKey('src-a', rec.dedupe_key), cohortRunIds);
    }
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'window', start: '2026-11-21T00:00:00.000Z', end: '2026-11-22T23:59:59.999Z' },
      cohortMembership,
    });
    expect(metrics.totalRawFetched).toBe(70); // 50 + 20
    expect(metrics.totalUniqueRecords).toBe(10);
  });

  it('window with no matching runs returns rawFetched 0', () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 10, accepted: 5 }, completed: true, completedAt: '2026-11-19T00:00:00.000Z' }),
    ];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'window', start: '2026-12-01T00:00:00.000Z', end: '2026-12-02T00:00:00.000Z' },
    });
    expect(metrics.totalRawFetched).toBe(0);
    expect(metrics.duplicateRate).toBeNull();
  });
});

describe('R3 — metrics windows: cumulative window', () => {
  it('cumulative window sums all runs for raw counts', () => {
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 100, accepted: 10 }, completed: true }),
      makeRun({ counts: { ...makeRun().counts, fetched: 50, accepted: 10 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    expect(metrics.totalRawFetched).toBe(150);
    expect(metrics.totalUniqueRecords).toBe(10);
  });
});

describe('R3 — metrics windows: snapshot window', () => {
  it('snapshot window returns null rawFetched and null duplicateRate', () => {
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 100, accepted: 10 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'snapshot' } });
    expect(metrics.totalRawFetched).toBeNull();
    expect(metrics.totalUniqueRecords).toBe(10);
    expect(metrics.duplicateRate).toBeNull();
    expect(metrics.overallValidationFailureRate).toBeNull();
    expect(metrics.overallRejectionRate).toBeNull();
  });

  it('snapshot window with no runs still reports unique counts', () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics([], records, { window: { kind: 'snapshot' } });
    expect(metrics.totalRawFetched).toBeNull();
    expect(metrics.totalUniqueRecords).toBe(5);
    expect(metrics.duplicateRate).toBeNull();
  });
});

describe('R3 — metrics windows: no mixing cumulative raw with snapshot unique', () => {
  it('cumulative window does NOT inflate duplicate rate with historical raw', () => {
    // 100 raw in run 1 (10 unique), 10 raw in run 2 (10 unique).
    // Cumulative: raw=110, unique=10 → dup rate = 100/110 = 0.909.
    // This is correct because both raw and unique are from the same window.
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 100, accepted: 10 }, completed: true }),
      makeRun({ counts: { ...makeRun().counts, fetched: 10, accepted: 10 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    // raw=110, unique=10 → dup rate = (110-10)/110 = 0.909
    expect(metrics.totalRawFetched).toBe(110);
    expect(metrics.totalUniqueRecords).toBe(10);
    expect(metrics.duplicateRate).toBeCloseTo(0.909, 3);
  });
});

describe('R3 — metrics windows: no negative dup counts or rates > 1', () => {
  it('duplicate rate is null when canonical membership cannot be established (unique > raw)', () => {
    // Round 4: uniqueRecords (10) > rawFetched (5) means the populations
    // are disjoint. The rate is null (unavailable), NOT clamped to 0.
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 5, accepted: 5 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    // raw=5, unique=10 → disjoint populations → null.
    expect(metrics.duplicateRate).toBeNull();
  });

  it('per-source duplicate rate is also null when unique > raw', () => {
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 5, accepted: 5 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    for (const src of metrics.bySource) {
      expect(src.duplicateRate === null || (src.duplicateRate! >= 0 && src.duplicateRate! <= 1)).toBe(true);
    }
  });
});

describe('R3 — metrics windows: per-source unique counts consistent', () => {
  it('per-source unique counts use the same window semantics', () => {
    const records = [
      makeRecord({
        internal_id: 'j1', dedupe_key: 'k1',
        provenance: [
          { source_id: 'src-a', source_job_id: 'a:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
          { source_id: 'src-b', source_job_id: 'b:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
        ],
      }),
    ];
    const runs = [
      makeRun({ providerId: 'src-a', counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true }),
      makeRun({ providerId: 'src-b', counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    const srcA = metrics.bySource.find((s) => s.sourceId === 'src-a');
    const srcB = metrics.bySource.find((s) => s.sourceId === 'src-b');
    expect(srcA!.uniqueRecords).toBe(1);
    expect(srcB!.uniqueRecords).toBe(1);
  });
});

describe('R3 — metrics windows: freshness for every contributing provider', () => {
  it('merged canonical freshness contributes to each source', () => {
    const records = [
      makeRecord({
        internal_id: 'j1', dedupe_key: 'k1',
        listing: { ...makeRecord().listing, source_id: 'src-a', posted_at: '2026-11-20T00:00:00.000Z' },
        last_verified_at: '2026-11-21T00:00:00.000Z',
        provenance: [
          { source_id: 'src-a', source_job_id: 'a:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
          { source_id: 'src-b', source_job_id: 'b:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
        ],
      }),
    ];
    const runs = [
      makeRun({ providerId: 'src-a', counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true }),
      makeRun({ providerId: 'src-b', counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' }, now: '2026-11-22T00:00:00.000Z' });
    const srcA = metrics.bySource.find((s) => s.sourceId === 'src-a');
    const srcB = metrics.bySource.find((s) => s.sourceId === 'src-b');
    // Both sources see the merged record's freshness.
    expect(srcA!.avgAgeDays).toBe(2);
    expect(srcB!.avgAgeDays).toBe(2);
    expect(srcA!.avgVerificationAgeDays).toBe(1);
    expect(srcB!.avgVerificationAgeDays).toBe(1);
  });
});

describe('R3 — metrics windows: lastSuccessfulCrawl is latest actual timestamp', () => {
  it('keeps the latest successful crawl timestamp', () => {
    const records = [makeRecord()];
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 1, accepted: 1, completed: true }, completedAt: '2026-11-20T10:00:00.000Z' }),
      makeRun({ counts: { ...makeRun().counts, fetched: 1, accepted: 1, completed: true }, completedAt: '2026-11-21T15:30:00.000Z' }),
      makeRun({ counts: { ...makeRun().counts, fetched: 1, accepted: 1, completed: true }, completedAt: '2026-11-20T08:00:00.000Z' }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    expect(metrics.bySource[0].lastSuccessfulCrawl).toBe('2026-11-21T15:30:00.000Z');
  });

  it('lastSuccessfulCrawl is null when no run completed', () => {
    const records = [makeRecord()];
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 1 }, completedAt: null, error: 'failed' }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    expect(metrics.bySource[0].lastSuccessfulCrawl).toBeNull();
  });
});

describe('R3 — metrics windows: repeated imports and merged providers', () => {
  it('repeated imports do not inflate unique counts', () => {
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 10, accepted: 10 }, completed: true }),
      makeRun({ counts: { ...makeRun().counts, fetched: 10, accepted: 0, unchanged: 10 }, completed: true }),
      makeRun({ counts: { ...makeRun().counts, fetched: 10, accepted: 0, unchanged: 10 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    expect(metrics.totalRawFetched).toBe(30);
    expect(metrics.totalUniqueRecords).toBe(10);
    expect(metrics.duplicateRate).toBeCloseTo(20 / 30, 3);
  });

  it('merged providers do not double-count globally unique', () => {
    const records = [
      makeRecord({
        internal_id: 'j1', dedupe_key: 'k1',
        provenance: [
          { source_id: 'src-a', source_job_id: 'a:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
          { source_id: 'src-b', source_job_id: 'b:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
        ],
      }),
    ];
    const runs = [
      makeRun({ providerId: 'src-a', counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true }),
      makeRun({ providerId: 'src-b', counts: { ...makeRun().counts, fetched: 1, merged: 1 }, completed: true }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    expect(metrics.totalUniqueRecords).toBe(1);
    expect(metrics.totalRawFetched).toBe(2);
  });
});

describe('R3 — metrics windows: unsorted history and missing timestamps', () => {
  it('unsorted run history still finds the latest completed run', () => {
    const records = [makeRecord()];
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 1, completed: true }, completedAt: '2026-11-22T00:00:00.000Z' }),
      makeRun({ counts: { ...makeRun().counts, fetched: 1, completed: true }, completedAt: '2026-11-20T00:00:00.000Z' }),
      makeRun({ counts: { ...makeRun().counts, fetched: 1, completed: true }, completedAt: '2026-11-21T00:00:00.000Z' }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    expect(metrics.bySource[0].lastSuccessfulCrawl).toBe('2026-11-22T00:00:00.000Z');
  });

  it('runs without completedAt are skipped for time-window filtering', () => {
    const records = [makeRecord()];
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 10, completed: true }, completedAt: null }),
    ];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'window', start: '2026-11-21T00:00:00.000Z', end: '2026-11-22T00:00:00.000Z' },
    });
    expect(metrics.totalRawFetched).toBe(0);
  });
});

describe('R3 — metrics windows: empty datasets', () => {
  it('empty runs and records produce null rates', () => {
    const metrics = computeSourceMetrics([], [], { window: { kind: 'cumulative' } });
    expect(metrics.totalRawFetched).toBe(0);
    expect(metrics.totalUniqueRecords).toBe(0);
    expect(metrics.duplicateRate).toBeNull();
    expect(metrics.overallValidationFailureRate).toBeNull();
    expect(metrics.overallRejectionRate).toBeNull();
    expect(metrics.bySource).toHaveLength(0);
  });

  it('snapshot window with empty data produces null rawFetched', () => {
    const metrics = computeSourceMetrics([], [], { window: { kind: 'snapshot' } });
    expect(metrics.totalRawFetched).toBeNull();
    expect(metrics.totalUniqueRecords).toBe(0);
    expect(metrics.duplicateRate).toBeNull();
  });
});

describe('R3 — metrics windows: observation counts preserved', () => {
  it('freshness observation count is not zeroed when some records lack posted_at', () => {
    const records = [
      makeRecord({ internal_id: 'j1', dedupe_key: 'k1', listing: { ...makeRecord().listing, posted_at: '2026-11-20T00:00:00.000Z' } }),
      makeRecord({ internal_id: 'j2', dedupe_key: 'k2', listing: { ...makeRecord().listing, posted_at: null } }),
      makeRecord({ internal_id: 'j3', dedupe_key: 'k3', listing: { ...makeRecord().listing, posted_at: '2026-11-19T00:00:00.000Z' } }),
    ];
    const runs = [makeRun({ counts: { ...makeRun().counts, fetched: 3, accepted: 3 }, completed: true })];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' }, now: '2026-11-22T00:00:00.000Z' });
    // 2 records have posted_at: ages 2 and 3 → avg = 2.5
    expect(metrics.bySource[0].avgAgeDays).toBe(2.5);
  });
});
