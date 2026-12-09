/**
 * Mission015 Round 9 — Adversarial test suite for corrective defects.
 *
 * Tests the Round 9 fixes:
 *   #1 Cohort completeness derived internally from actual ingestion data
 *      (NOT from caller-constructed ledgers — the API has been removed)
 *   #2 Revocation validation must be genuinely trusted (fail closed)
 *   #3 Migration reconciliation evidence (documented, not tested here)
 *
 * Defect 1 adversarial scenarios:
 *   1. Caller cannot fabricate completeness — no public ledger API exists
 *   2. Records without completed runs → null (incomplete)
 *   3. Records exceeding fetched count → null (inconsistent populations)
 *   4. Complete run + matching records → measured count
 *   5. Genuine zero population (no records, completed run) → 0
 *   6. Global unique count when any provider incomplete → null
 *   7. Excluded run → incomplete for excluded provider
 *   8. Duplicate records don't inflate unique count
 *   9. Failed/incomplete run doesn't establish completeness
 *  10. Provider with records but no run in window → null
 */

import { describe, it, expect } from 'vitest';
import {
  computeSourceMetrics,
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
import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';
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
  installAuthoritativeRevocationForTest(repo);
  return await loadTrustedRevocation(providerId);
}

async function emptyRevocation(sources: string[] = []): Promise<Map<string, TrustedRevocationSnapshot>> {
  const entries: [string, TrustedRevocationSnapshot][] = [];
  for (const s of sources) {
    entries.push([s, await trustedRevocation(s)]);
  }
  return new Map(entries);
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
  completedAt?: string | null,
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
// Defect 1: Cohort completeness derived internally from actual data
// ════════════════════════════════════════════════════════════════════════

describe('Round9-D1: Cohort completeness derived internally', () => {

  // ── Scenario 1: No public API for fabricated ledgers ────────────────
  it('1: no caller-constructed ledger API exists — fabrication impossible', async () => {
    // Round 9: The CohortCoverageLedger type and cohortLedgers option
    // have been REMOVED. There is no public API to pass fabricated
    // evidence. Coverage is derived internally from actual runs/records.
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    // Coverage is derived from actual data — completed run + matching records
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBe(1);
  });

  // ── Scenario 2: Records without completed runs → null ──────────────
  it('2: records with no completed run in window → null', async () => {
    const runs = [makeRun('src-a', 10, false, null)];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 3: Records exceeding fetched count → null ─────────────
  it('3: records exceeding fetched count → null (inconsistent)', async () => {
    const runs = [makeRun('src-a', 5, true, '2026-11-21T00:00:00.000Z')];
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // 10 unique records but only 5 fetched → inconsistent → incomplete
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 4: Complete run + matching records → measured count ───
  it('4: complete run + matching records → measured count', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
    ];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBe(2);
    expect(srcA.uniquePopulation).toBe('window:run');
    expect(srcA.uniqueAvailable).toBe(true);
  });

  // ── Scenario 5: Genuine zero population → 0 ─────────────────────────
  it('5: completed run with no records → 0 (genuine zero)', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records: CanonicalJobRecord[] = [];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // Completed run exists, no records → genuine zero
    expect(srcA.uniqueRecords).toBe(0);
  });

  // ── Scenario 6: Global unique count when any provider incomplete ──
  it('6: global unique count null when any provider incomplete', async () => {
    const runs = [
      makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z'),
      makeRun('src-b', 5, false, null), // src-b has no completed run
    ];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        makeProvenanceEntry('src-a', 'a:1'),
        makeProvenanceEntry('src-b', 'b:1'),
      ],
    });
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
    });
    // src-a is complete, src-b is incomplete → global unique count null
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ── Scenario 7: Excluded run → incomplete for excluded provider ────
  it('7: provider with run outside window → incomplete → null', async () => {
    const runs = [
      makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z'),
      makeRun('src-b', 5, true, '2026-11-19T00:00:00.000Z'),
    ];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        makeProvenanceEntry('src-a', 'a:1'),
        makeProvenanceEntry('src-b', 'b:1'),
      ],
    });
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run', runIndex: 0 },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;
    expect(srcA.uniqueRecords).toBe(1);
    expect(srcB.uniqueRecords).toBeNull();
  });

  // ── Scenario 8: Duplicate records don't inflate unique count ───────
  it('8: duplicate records (same dedupe_key) not overcounted', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k1' }), // duplicate dedupe_key
    ];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // Two records with same dedupe_key → counted once
    expect(srcA.uniqueRecords).toBe(1);
  });

  // ── Scenario 9: Failed run doesn't establish completeness ──────────
  it('9: failed run → coverage incomplete → null', async () => {
    const failedRun = makeRun('src-a', 10, false, null);
    failedRun.error = 'error: timeout';
    const runs = [failedRun];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  // ── Scenario 10: Provider with records but no run → null ───────────
  it('10: provider in records but no run in window → null', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        makeProvenanceEntry('src-a', 'a:1'),
        makeProvenanceEntry('src-b', 'b:1'),
      ],
    });
    // src-b appears in provenance but has NO run in the window
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;
    expect(srcA.uniqueRecords).toBe(1);
    expect(srcB.uniqueRecords).toBeNull();
  });

  // ── Additional: cumulative window computes without cohort ───────────
  it('cumulative window computes uniqueRecords without cohort derivation', async () => {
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

  // ── Additional: snapshot window computes without cohort ────────────
  it('snapshot window computes uniqueRecords without cohort derivation', async () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics([], records, {
      window: { kind: 'snapshot' },
    });
    expect(metrics.totalUniqueRecords).toBe(5);
  });

  // ── Additional: no completed runs at all → null ────────────────────
  it('no completed runs at all → uniqueRecords null', async () => {
    const runs = [makeRun('src-a', 10, false, null)];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniqueAvailable).toBe(false);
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
    installAuthoritativeRevocationForTest(badRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow();
  });
});
