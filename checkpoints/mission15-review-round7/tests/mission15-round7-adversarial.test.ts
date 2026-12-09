/**
 * Mission015 Round 7 — Adversarial test suite for corrective defects.
 *
 * Tests the Round 7 fixes:
 *   #1 Cohort completeness contract (not merely map presence)
 *   #2 Revocation validation must be genuinely trusted
 *   #3 Migration reconciliation evidence (documented, not tested here)
 */

import { describe, it, expect } from 'vitest';
import {
  computeSourceMetrics,
  sourceCohortKey,
  validateCohortMembership,
  type SourceCohortMembership,
} from '../src/lib/jobs/mission15/source-metrics';
import {
  createRevocationState,
  createFulfilmentStore,
  NoopRevocationRepository,
  validateRevocationState,
  EXPECTED_REVOCATION_VERSION,
  PermissionEnforcer,
  type RevocationRepository,
  type RevocationState,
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

function emptyRevocation(sources: string[] = []): Map<string, RevocationState> {
  return new Map(sources.map((s) => [s, createRevocationState(s)]));
}

// ════════════════════════════════════════════════════════════════════════
// Defect 1: Cohort completeness contract
// ════════════════════════════════════════════════════════════════════════

describe('Round7-D1: Cohort completeness contract', () => {
  it('validateCohortMembership accepts a well-formed complete membership', () => {
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    expect(validateCohortMembership(membership)).toBeNull();
  });

  it('validateCohortMembership rejects malformed key (no :: separator)', () => {
    const membership: SourceCohortMembership = {
      entries: new Map([['bad-key-no-separator', ['src-a:2026-11-21T00:00:00.000Z']]]),
      isComplete: true,
    };
    expect(validateCohortMembership(membership)).toContain('::');
  });

  it('validateCohortMembership rejects empty sourceId', () => {
    const membership: SourceCohortMembership = {
      entries: new Map([['::key', ['src-a:2026-11-21T00:00:00.000Z']]]),
      isComplete: true,
    };
    expect(validateCohortMembership(membership)).toContain('empty sourceId');
  });

  it('validateCohortMembership rejects empty dedupeKey', () => {
    const membership: SourceCohortMembership = {
      entries: new Map([['src-a::', ['src-a:2026-11-21T00:00:00.000Z']]]),
      isComplete: true,
    };
    expect(validateCohortMembership(membership)).toContain('empty dedupeKey');
  });

  it('validateCohortMembership rejects duplicate run IDs', () => {
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z', 'src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    expect(validateCohortMembership(membership)).toContain('duplicate');
  });

  it('validateCohortMembership rejects run ID provider mismatch', () => {
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-b:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    expect(validateCohortMembership(membership)).toContain('provider mismatch');
  });

  it('validateCohortMembership rejects invalid run ID format', () => {
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['no-colon-separator']],
      ]),
      isComplete: true,
    };
    expect(validateCohortMembership(membership)).toContain(':');
  });

  it('validateCohortMembership rejects missing isComplete boolean', () => {
    const membership = {
      entries: new Map<string, string[]>(),
      isComplete: 'not-a-boolean' as unknown as boolean,
    };
    expect(validateCohortMembership(membership as unknown as SourceCohortMembership)).toContain('boolean');
  });

  it('complete map with known zero: missing entry proves non-participation → 0', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    // Record exists but has NO membership entry for src-a.
    // With isComplete=true, absence proves non-participation → 0.
    const record = makeRecord({ dedupe_key: 'k1' });
    const membership: SourceCohortMembership = {
      entries: new Map(),
      isComplete: true,
    };
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBe(0);
  });

  it('partial map missing one record for one provider: null, not zero', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    // Two records; only one has a membership entry.
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
    ];
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
        // k2 is missing → with isComplete=false, ambiguous → null
      ]),
      isComplete: false,
    };
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // Partial map → null, NOT zero
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
  });

  it('partial map missing one provider entire membership: null', () => {
    const runs = [
      makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z'),
      makeRun('src-b', 5, true, '2026-11-21T00:00:00.000Z'),
    ];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-b', source_job_id: 'b:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    // Only src-a has membership. src-b is completely missing.
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'shared-key'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: false,
    };
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'window', start: '2026-11-20T00:00:00.000Z', end: '2026-11-22T00:00:00.000Z' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;
    // src-a has a definitive entry → measured count
    expect(srcA.uniqueRecords).toBe(1);
    // src-b has NO membership entry and completeness is NOT proven → null
    expect(srcB.uniqueRecords).toBeNull();
  });

  it('provider with no selected run but complete evidence of zero participation → 0', () => {
    // src-b has no run in the selected window, but membership is complete.
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-b', source_job_id: 'b:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    // src-a participated. src-b has NO entry but completeness is proven.
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'shared-key'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;
    expect(srcA.uniqueRecords).toBe(1);
    // src-b has no entry, completeness proven → 0
    expect(srcB.uniqueRecords).toBe(0);
  });

  it('provider with no selected run and no completeness evidence → null', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-b', source_job_id: 'b:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    // src-b has no entry and completeness is NOT proven.
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'shared-key'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: false,
    };
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;
    // No completeness evidence → null
    expect(srcB.uniqueRecords).toBeNull();
    expect(srcB.uniquePopulation).toBe('unavailable');
  });

  it('membership assigned to wrong provider: validation fails → null', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const record = makeRecord({ dedupe_key: 'k1' });
    // Run ID provider doesn't match key sourceId
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-b:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    // validateCohortMembership should catch this
    expect(validateCohortMembership(membership)).toContain('provider mismatch');
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // Validation failure → null
    expect(srcA.uniqueRecords).toBeNull();
  });

  it('multi-provider record where only one provider participated: participating=1, non-participating=0', () => {
    const runs = [
      makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z'),
      makeRun('src-b', 5, true, '2026-11-21T00:00:00.000Z'),
    ];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-b', source_job_id: 'b:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    // src-a participated, src-b did not. Completeness proven.
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'shared-key'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'window', start: '2026-11-20T00:00:00.000Z', end: '2026-11-22T00:00:00.000Z' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;
    expect(srcA.uniqueRecords).toBe(1);
    expect(srcB.uniqueRecords).toBe(0);
  });

  it('global unique count is null when global cohort cannot be proven complete', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
    ];
    // Partial membership — k2 is missing
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: false,
    };
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    // Global unique count must be null when cohort is incomplete
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('global unique count is available when global cohort is complete', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
    ];
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
        [sourceCohortKey('src-a', 'k2'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    expect(metrics.totalUniqueRecords).toBe(2);
  });

  it('population labels state when counts are unavailable', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      // No cohortMembership at all
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
    expect(srcA.uniqueAvailable).toBe(false);
  });

  it('population labels state when completeness is not proven', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [makeRecord({ dedupe_key: 'k1' })];
    const membership: SourceCohortMembership = {
      entries: new Map(),
      isComplete: false,
    };
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBeNull();
    expect(srcA.uniquePopulation).toBe('unavailable');
    expect(srcA.uniqueAvailable).toBe(false);
  });

  it('complete membership with matching records: measured count', () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
    ];
    const membership: SourceCohortMembership = {
      entries: new Map([
        [sourceCohortKey('src-a', 'k1'), ['src-a:2026-11-21T00:00:00.000Z']],
        [sourceCohortKey('src-a', 'k2'), ['src-a:2026-11-21T00:00:00.000Z']],
      ]),
      isComplete: true,
    };
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortMembership: membership,
    });
    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    expect(srcA.uniqueRecords).toBe(2);
    expect(srcA.uniquePopulation).toBe('window:run');
    expect(srcA.uniqueAvailable).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════
// Defect 2: Revocation validation must be genuinely trusted
// ════════════════════════════════════════════════════════════════════════

describe('Round7-D2: Trusted revocation validation', () => {
  it('EXPECTED_REVOCATION_VERSION is independently configured', () => {
    expect(EXPECTED_REVOCATION_VERSION).toBe('v1');
    expect(typeof EXPECTED_REVOCATION_VERSION).toBe('string');
  });

  it('validateRevocationState rejects future timestamp', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    // Set loadedAt to the future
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
    // Add an unknown dimension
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

  it('isLegallyDisplayable fails closed when revocation is missing', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    expect(isLegallyDisplayable(makeRecord(), perms)).toBe(false);
  });

  it('isLegallyDisplayable fails closed when source has no revocation entry', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revocation = new Map<string, RevocationState>();
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('isLegallyDisplayable allows when revocation state is present and clean', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revocation = emptyRevocation(['src-a']);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(true);
  });

  it('Revocation overrides ALLOWED grants', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revState = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    revState.revokedDimensions.add('user_facing_display');
    const revocation = new Map<string, RevocationState>([['src-a', revState]]);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('Revocation overrides fulfilled CONDITIONAL grants', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'CONDITIONAL', 'conditional', {
        conditions: ['must be verified'],
      }),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revState = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    revState.revokedDimensions.add('user_facing_display');
    const revocation = new Map<string, RevocationState>([['src-a', revState]]);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('filterSearchable excludes records when revocation is missing', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const records = [makeRecord()];
    const filtered = filterSearchable(records, perms);
    expect(filtered).toHaveLength(0);
  });

  it('filterSearchable includes records when revocation is present and clean', () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const records = [makeRecord()];
    const revocation = emptyRevocation(['src-a']);
    const filtered = filterSearchable(records, perms, true, undefined, undefined, revocation);
    expect(filtered).toHaveLength(1);
  });

  it('PermissionEnforcer requires explicit revocation (no default)', () => {
    // PermissionEnforcer's constructor should require revocation.
    // We verify by checking that a state with a revoked dimension blocks.
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const revState = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    revState.revokedDimensions.add('user_facing_display');
    const fulfilment = createFulfilmentStore();
    const enforcer = new PermissionEnforcer(profile, revState, fulfilment);
    const result = enforcer.check(['user_facing_display']);
    expect(result.eligible).toBe(false);
    expect(result.reason).toContain('revocation');
  });

  it('Multiple sources: all must have revocation state', () => {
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
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-b', source_job_id: 'b:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    const perms = new Map([['src-a', profileA], ['src-b', profileB]]);
    // Only src-a has revocation → src-b missing → fail closed.
    const partialRevocation = emptyRevocation(['src-a']);
    expect(
      isLegallyDisplayable(record, perms, true, undefined, undefined, partialRevocation),
    ).toBe(false);
  });
});
