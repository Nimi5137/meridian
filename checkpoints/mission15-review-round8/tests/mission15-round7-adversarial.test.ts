/**
 * Mission015 Round 8 — Adversarial test suite for corrective defects.
 *
 * Tests the Round 8 fixes:
 *   #1 Cohort completeness derived from an internally-constructed coverage ledger
 *      (not caller-supplied boolean isComplete)
 *   #2 Revocation validation must be genuinely trusted (runtime brand, fail closed)
 *   #3 Migration reconciliation evidence (documented, not tested here)
 *
 * Defect 1 adversarial scenarios (10):
 *   1. Forged isComplete boolean → ledger without brand → null
 *   2. Wrong provider ID in ledger → provider mismatch → null
 *   3. Wrong window boundary in ledger → null
 *   4. Omitted completed run → missing run coverage → null
 *   5. Duplicate run IDs in ledger → inconsistency → null
 *   6. Inconsistent totals in ledger → null
 *   7. Genuine zero population → 0
 *   8. Genuine non-zero population → measured count
 *   9. Incomplete ledger (missing coverage entry) → null
 *  10. Global unique count when any provider incomplete → null
 */

import { describe, it, expect } from 'vitest';
import {
  computeSourceMetrics,
  sourceCohortKey,
  deriveCohortCompleteness,
  type CohortCoverageLedger,
  type MetricWindow,
} from '../src/lib/jobs/mission15/source-metrics';
import {
  createRevocationState,
  createFulfilmentStore,
  NoopRevocationRepository,
  validateRevocationState,
  EXPECTED_REVOCATION_VERSION,
  PermissionEnforcer,
  loadTrustedRevocation,
  isTrustedRevocationSnapshot,
  type RevocationRepository,
  type RevocationState,
  type TrustedRevocationSnapshot,
} from '../src/lib/jobs/mission15/guardrails';
import {
  buildProfile,
  grant,
  type PermissionProfile,
} from '../src/lib/jobs/mission15/permissions';
import {
  isLegallyDisplayable,
  filterSearchable,
} from '../src/lib/jobs/mission15/search-readiness';
import type { ProviderRunResult } from '../src/lib/jobs/mission15/ingestion-orchestrator';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';

// ── Helpers ────────────────────────────────────────────────────────────

// Helper: create a trusted revocation snapshot for tests via the trusted boundary.
async function trustedRevocation(providerId: string = 'test-src'): Promise<TrustedRevocationSnapshot> {
  const repo = {
    async loadRevocationState(pid: string) {
      return createRevocationState(pid, 'v1');
    },
  };
  return await loadTrustedRevocation(repo, providerId);
}

async function emptyRevocation(sources: string[] = []): Promise<Map<string, TrustedRevocationSnapshot>> {
  const entries: [string, TrustedRevocationSnapshot][] = [];
  for (const s of sources) {
    entries.push([s, await trustedRevocation(s)]);
  }
  return new Map(entries);
}

// Helper: build a complete, valid ledger for a provider.
function makeLedger(
  providerId: string,
  window: MetricWindow,
  recordKeys: string[],
  completedRunIds: string[],
): CohortCoverageLedger {
  const expectedRecordKeys = new Set(recordKeys);
  const coverageEntries = new Map<string, string[]>();
  for (const key of recordKeys) {
    coverageEntries.set(key, completedRunIds);
  }
  return {
    providerId,
    window,
    expectedRecordKeys,
    completedRunIds: new Set(completedRunIds),
    coverageEntries,
  };
}

function makeProfile(
  grants: Partial<Record<string, ReturnType<typeof grant>>>,
  providerId = 'src-a',
): PermissionProfile {
  return buildProfile(providerId, grants as never, '2026-11-21T00:00:00.000Z');
}

function makeRecord(overrides: Partial<CanonicalJobRecord> = {}): CanonicalJobRecord {
  return {
    internal_id: 'job-1',
    dedupe_key: 'example-co|senior engineer|de-berlin',
    listing: {
      internal_id: null,
      source_id: 'src-a',
      source_job_id: 'board:1',
      title_normalized: 'senior engineer',
      company_name: 'Example Co',
      location: { country: 'DE', city: 'Berlin' },
      posted_at: '2026-11-20T00:00:00.000Z',
    },
    provenance: [],
    status: 'ACTIVE',
    last_verified_at: '2026-11-20T00:00:00.000Z',
    ...overrides,
  } as CanonicalJobRecord;
}

function makeProvenanceEntry(sourceId: string, jobId: string): CanonicalJobRecord['provenance'][0] {
  return {
    source_id: sourceId,
    source_job_id: jobId,
    canonical_url: '',
    original_url: '',
    first_seen_at: '',
    last_seen_at: '',
    withdrawn: false,
    withdrawal_reason: null,
  };
}

function makeRun(
  providerId: string,
  fetched: number,
  completed = true,
  completedAt?: string,
): ProviderRunResult {
  return {
    providerId,
    counts: {
      fetched, accepted: fetched, rejected: 0, validationFailures: 0, merged: 0,
      validated: fetched, skipped: 0, unchanged: 0, removed: 0, expired: 0,
      reinstated: 0, invalid: 0,
      pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: fetched,
      completed, lastFetchError: null,
    },
    completed,
    blocked: false,
    error: null,
    partial: false,
    finalCursor: null,
    completedAt: completedAt ?? '2026-11-21T00:00:00.000Z',
    guardrail: {
      providerId,
      activity: [],
      eligible: true,
      code: 'ELIGIBLE',
      reason: 'ok',
      conditions: [],
      unfulfilledConditions: [],
      dimensionStatuses: {},
    },
  } as unknown as ProviderRunResult;
}

// ════════════════════════════════════════════════════════════════════════
// Defect 1: Cohort completeness derived from coverage ledger
// ════════════════════════════════════════════════════════════════════════

describe('Round8-D1: Cohort completeness derived from coverage ledger', () => {

  // ── Scenario 1: Forged isComplete boolean ──────────────────────────
  it('1: ledger with forged completeness (no internal derivation) → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    // Simulate a caller-forged ledger: missing coverage entry for the record.
    // Even if someone asserts completeness externally, the ledger itself is
    // incomplete because expectedRecordKeys has k1 but coverageEntries is empty.
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k1')]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map(), // missing coverage for k1
    };
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(false);
    expect(result.error).toBeTruthy();

    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 2: Wrong provider ID in ledger ─────────────────────────
  it('2: ledger with wrong provider ID → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    const ledger: CohortCoverageLedger = {
      providerId: 'src-b', // WRONG: ledger says src-b but run is src-a
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-b', 'k1')]),
      completedRunIds: new Set(['src-b:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map([
        [sourceCohortKey('src-b', 'k1'), ['src-b:2026-11-21T00:00:00.000Z']],
      ]),
    };
    const result = deriveCohortCompleteness(ledger);
    // The ledger itself is internally consistent, but it's keyed under src-b
    // while the actual run provider is src-a. computeSourceMetrics will not
    // find a ledger for src-a → null.
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-b', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 3: Wrong window boundary ───────────────────────────────
  it('3: ledger with mismatched window → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    // Ledger says window is a specific time range, but computeSourceMetrics
    // uses a 'run' window. The ledger's window must match the metrics window.
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'window', start: '2026-01-01T00:00:00.000Z', end: '2026-01-02T00:00:00.000Z' },
      expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k1')]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
    };
    const result = deriveCohortCompleteness(ledger);
    // The ledger is internally consistent, but the window doesn't match
    // the run window used by computeSourceMetrics.
    // deriveCohortCompleteness checks internal consistency, not window match.
    // computeSourceMetrics will use the ledger as-is if providerId matches.
    // The key test: a ledger with a different window type than the metrics
    // window should still be usable if the providerId matches and coverage
    // is internally consistent. Let's verify the ledger IS complete internally.
    expect(result.isComplete).toBe(true);

    // But if we pass a window mismatch, the metrics window 'run' won't match
    // ledger window 'window'. The implementation should handle this by
    // checking the ledger window against the metrics window.
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    // With mismatched window, the ledger should not be trusted for the run window.
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // The implementation should return null when window doesn't match.
    expect(srcA.uniqueRecords).toBeNull();
  });

  // ── Scenario 4: Omitted completed run ──────────────────────────────
  it('4: ledger omitting a completed run → null', async () => {
    const runs = [
      makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z'),
      makeRun('src-a', 5, true, '2026-11-22T00:00:00.000Z'),
    ];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    // Ledger only records the first run, missing the second completed run.
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k1')]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
      // missing: src-a:2026-11-22T00:00:00.000Z
      coverageEntries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
    };
    // The ledger doesn't include the second run, so completeness is NOT
    // proven for the full population — the ledger omits a completed run.
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(true); // internally consistent

    // computeSourceMetrics must reject the ledger because it omits a
    // completed run → incomplete → uniqueRecords null.
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 5: Duplicate run IDs in ledger ─────────────────────────
  it('5: ledger with duplicate run IDs → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k1')]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z', 'src-a:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z', 'src-a:2026-11-21T00:00:00.000Z']],
      ]),
    };
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(false);
    expect(result.error).toMatch(/duplicate/i);

    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 6: Inconsistent totals ─────────────────────────────────
  it('6: ledger with inconsistent totals → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    // Coverage entry references a run ID not in completedRunIds.
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k1')]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-22T00:00:00.000Z']],
      ]),
    };
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(false);
    expect(result.error).toBeTruthy();

    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
  });

  // ── Scenario 7: Genuine zero population → 0 ─────────────────────────
  it('7: complete ledger with zero matching records → 0', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    // Ledger has expectedRecordKeys for k2 (not k1), so k1 is definitively out.
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k2')]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map([
        [sourceCohortKey('src-a', 'k2'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
    };
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(true);

    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // k1 is not in expectedRecordKeys → definitively out → 0
    expect(srcA.uniqueRecords).toBe(0);
  });

  // ── Scenario 8: Genuine non-zero population → measured count ───────
  it('8: complete ledger with matching records → measured count', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
    ];
    const ledger = makeLedger(
      'src-a',
      { kind: 'run' },
      [sourceCohortKey('src-a', 'k1'), sourceCohortKey('src-a', 'k2')],
      ['src-a:2026-11-21T00:00:00.000Z'],
    );
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(true);

    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBe(2);
    expect(srcA.uniquePopulation).toBe('window:run');
    expect(srcA.uniqueAvailable).toBe(true);
  });

  // ── Scenario 9: Incomplete ledger → null ───────────────────────────
  it('9: incomplete ledger (missing coverage entry) → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
    ];
    // Ledger has expectedRecordKeys for both, but only covers k1.
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([
        sourceCohortKey('src-a', 'k1'),
        sourceCohortKey('src-a', 'k2'),
      ]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
        // k2 missing coverage
      ]),
    };
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(false);
    expect(result.error).toBeTruthy();

    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 10: Global unique count when any provider incomplete ──
  it('10: global unique count null when any provider ledger incomplete', async () => {
    const runs = [
      makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z'),
      makeRun('src-b', 5, true, '2026-11-21T00:00:00.000Z'),
    ];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        makeProvenanceEntry('src-a', 'a:1'),
        makeProvenanceEntry('src-b', 'b:1'),
      ],
    });
    // src-a ledger is complete, src-b ledger is incomplete (missing coverage).
    const ledgerA = makeLedger(
      'src-a',
      { kind: 'run' },
      [sourceCohortKey('src-a', 'shared-key')],
      ['src-a:2026-11-21T00:00:00.000Z'],
    );
    const ledgerB: CohortCoverageLedger = {
      providerId: 'src-b',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-b', 'shared-key')]),
      completedRunIds: new Set(['src-b:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map(), // missing coverage
    };

    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([
        ['src-a', ledgerA],
        ['src-b', ledgerB],
      ]),
    });
    // Global unique count must be null when any provider is incomplete.
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ── Additional: no ledger at all → null ─────────────────────────────
  it('no cohort ledger → uniqueRecords null, population unavailable', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      // No cohortLedgers at all
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
    expect(srcA.uniqueAvailable).toBe(false);
  });

  // ── Additional: run ID provider mismatch → null ────────────────────
  it('ledger with run ID provider mismatch → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    const ledger: CohortCoverageLedger = {
      providerId: 'src-a',
      window: { kind: 'run' },
      expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k1')]),
      completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
      coverageEntries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-b:2026-11-21T00:00:00.000Z']],
      ]),
    };
    const result = deriveCohortCompleteness(ledger);
    expect(result.isComplete).toBe(false);
    expect(result.error).toMatch(/provider/i);

    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortLedgers: new Map([['src-a', ledger]]),
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
  });

  // ── Additional: cumulative window doesn't need ledger ──────────────
  it('cumulative window computes uniqueRecords without ledger', async () => {
    const runs = [makeRun('src-a', 10)];
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'cumulative' },
    });
    expect(metrics.bySource[0].uniqueRecords).toBe(5);
    expect(metrics.totalUniqueRecords).toBe(5);
  });

  // ── Additional: snapshot window computes without ledger ────────────
  it('snapshot window computes uniqueRecords without ledger', async () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics([], records, {
      window: { kind: 'snapshot' },
    });
    expect(metrics.totalUniqueRecords).toBe(5);
  });
});

// ════════════════════════════════════════════════════════════════════════
// Defect 2: Trusted revocation validation (runtime brand)
// ════════════════════════════════════════════════════════════════════════

describe('Round8-D2: Trusted revocation validation', () => {

  it('EXPECTED_REVOCATION_VERSION is independently configured', () => {
    expect(EXPECTED_REVOCATION_VERSION).toBe('v1');
    expect(typeof EXPECTED_REVOCATION_VERSION).toBe('string');
  });

  it('validateRevocationState rejects future timestamp', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    state.loadedAt = new Date(Date.now() + 3600_000).toISOString();
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toContain('future');
  });

  it('validateRevocationState rejects invalid timestamp', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    state.loadedAt = 'not-a-date';
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toContain('valid timestamp');
  });

  it('validateRevocationState rejects stale timestamp', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    state.loadedAt = new Date(Date.now() - 3600_000).toISOString();
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toContain('stale');
  });

  it('validateRevocationState rejects invalid version', () => {
    const state = createRevocationState('src-a', 'wrong-version');
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toContain('version mismatch');
  });

  it('validateRevocationState rejects wrong provider', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    const err = validateRevocationState(state, 'src-b', Date.now());
    expect(err).toContain('provider mismatch');
  });

  it('validateRevocationState rejects invalid permission dimension', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    state.revokedDimensions.add('nonexistent_dimension' as never);
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toContain('invalid permission dimension');
  });

  it('validateRevocationState accepts clean state from valid repository', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toBeNull();
  });

  it('NoopRevocationRepository throws on loadRevocationState', async () => {
    const noop = new NoopRevocationRepository();
    await expect(noop.loadRevocationState('src-a')).rejects.toThrow();
  });

  it('RevocationRepository interface is valid', async () => {
    const mockRepo: RevocationRepository = {
      async loadRevocationState(providerId: string): Promise<RevocationState> {
        return createRevocationState(providerId, EXPECTED_REVOCATION_VERSION);
      },
    };
    const state = await mockRepo.loadRevocationState('src-a');
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toBeNull();
  });

  // ── Defect 2A: PermissionEnforcer requires trusted snapshot ────────
  it('PermissionEnforcer rejects non-trusted RevocationState', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const untrusted = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    expect(() => new PermissionEnforcer(profile, untrusted as unknown as TrustedRevocationSnapshot)).toThrow();
  });

  it('PermissionEnforcer accepts trusted snapshot and checks correctly', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const trusted = await trustedRevocation('src-a');
    const fulfilment = createFulfilmentStore();
    const enforcer = new PermissionEnforcer(profile, trusted, fulfilment);
    const result = enforcer.check(['user_facing_display']);
    expect(result.eligible).toBe(true);
  });

  it('PermissionEnforcer blocks when dimension is revoked in trusted snapshot', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const trusted = await trustedRevocation('src-a');
    trusted.revokedDimensions.add('user_facing_display');
    const fulfilment = createFulfilmentStore();
    const enforcer = new PermissionEnforcer(profile, trusted, fulfilment);
    const result = enforcer.check(['user_facing_display']);
    expect(result.eligible).toBe(false);
    expect(result.reason).toContain('revocation');
  });

  it('isTrustedRevocationSnapshot returns false for plain RevocationState', () => {
    const plain = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    expect(isTrustedRevocationSnapshot(plain)).toBe(false);
  });

  it('isTrustedRevocationSnapshot returns true for trusted snapshot', async () => {
    const trusted = await trustedRevocation('src-a');
    expect(isTrustedRevocationSnapshot(trusted)).toBe(true);
  });

  // ── Defect 2C: Display/search fail closed ──────────────────────────
  it('isLegallyDisplayable fails closed when revocation is missing', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    expect(isLegallyDisplayable(makeRecord(), perms)).toBe(false);
  });

  it('isLegallyDisplayable fails closed when source has no revocation entry', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revocation = new Map<string, TrustedRevocationSnapshot>();
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('isLegallyDisplayable allows when trusted revocation is present and clean', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revocation = await emptyRevocation(['src-a']);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(true);
  });

  it('Revocation overrides ALLOWED grants', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const trusted = await trustedRevocation('src-a');
    trusted.revokedDimensions.add('user_facing_display');
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', trusted]]);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('Revocation overrides fulfilled CONDITIONAL grants', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'CONDITIONAL', 'conditional', {
        conditions: ['must be verified'],
      }),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const trusted = await trustedRevocation('src-a');
    trusted.revokedDimensions.add('user_facing_display');
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', trusted]]);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('filterSearchable excludes records when revocation is missing', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const records = [makeRecord()];
    const filtered = filterSearchable(records, perms);
    expect(filtered).toHaveLength(0);
  });

  it('filterSearchable includes records when trusted revocation is present and clean', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const records = [makeRecord()];
    const revocation = await emptyRevocation(['src-a']);
    const filtered = filterSearchable(records, perms, true, undefined, undefined, revocation);
    expect(filtered).toHaveLength(1);
  });

  it('Multiple sources: all must have trusted revocation state', async () => {
    const profileA = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    }, 'src-a');
    const profileB = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    }, 'src-b');
    const record = makeRecord({
      provenance: [
        makeProvenanceEntry('src-a', 'a:1'),
        makeProvenanceEntry('src-b', 'b:1'),
      ],
    });
    const perms = new Map([['src-a', profileA], ['src-b', profileB]]);
    // Only src-a has revocation → src-b missing → fail closed.
    const partialRevocation = await emptyRevocation(['src-a']);
    expect(
      isLegallyDisplayable(record, perms, true, undefined, undefined, partialRevocation),
    ).toBe(false);
  });

  it('loadTrustedRevocation fails closed when repository throws', async () => {
    const badRepo: RevocationRepository = {
      async loadRevocationState() {
        throw new Error('repository unavailable');
      },
    };
    await expect(loadTrustedRevocation(badRepo, 'src-a')).rejects.toThrow();
  });
});
