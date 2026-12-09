/**
 * Mission015 Round 6 — Adversarial test suite for corrective defects.
 *
 * Tests the Round 6 fixes:
 *   #1 Cohort membership must be source-specific
 *   #2 Authoritative revocation must be loaded and verified
 *   #3 Migration provenance comparison (documented, not tested here)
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
  type RevocationRepository,
  type RevocationState,
  loadTrustedRevocation,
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

async function emptyRevocation(sources: string[] = []): Promise<Map<string, TrustedRevocationSnapshot>> {
  const entries: [string, TrustedRevocationSnapshot][] = [];
  for (const s of sources) {
    entries.push([s, await trustedRevocation('test-src')]);
  }
  return new Map(entries);
}

// ════════════════════════════════════════════════════════════════════════
// Defect 1: Source-specific cohort membership (internal derivation)
// ════════════════════════════════════════════════════════════════════════

describe('Round6-D1: Source-specific cohort membership', () => {
  it('Provider A participates; B in provenance but not in run — B gets no unique count', async () => {
    // Provider A participates in the selected run.
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    // Canonical record has src-a as listing.source_id and src-b in provenance.
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-b', source_job_id: 'b:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    // Round 9: Cohort coverage is derived internally. src-a has a completed
    // run → complete. src-b has no runs in the window → incomplete.
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
    });

    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;

    // src-a gets the unique count.
    expect(srcA.uniqueRecords).toBe(1);
    // src-b has no completed run → coverage incomplete → uniqueRecords null.
    expect(srcB.uniqueRecords).toBeNull();
  });

  it('Both A and B participate in the same canonical record — each gets one unique count', async () => {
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
    // Round 9: Both providers have completed runs → both get complete coverage.
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'window', start: '2026-11-20T00:00:00.000Z', end: '2026-11-22T00:00:00.000Z' },
    });

    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;

    // Each participating provider gets exactly one unique count.
    expect(srcA.uniqueRecords).toBe(1);
    expect(srcB.uniqueRecords).toBe(1);
  });

  it('A participates in selected run; B participates in excluded run — B gets no unique count', async () => {
    // Run 1: src-a completes at 2026-11-21.
    // Run 2: src-b completes at 2026-11-19 (excluded from the run window).
    const runs = [
      makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z'),
      makeRun('src-b', 5, true, '2026-11-19T00:00:00.000Z'),
    ];
    const record = makeRecord({
      dedupe_key: 'shared-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-b', source_job_id: 'b:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    // Round 9: src-a's run is in the selected window → complete.
    // src-b's run is outside the window → no runs in window → incomplete.
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run', runIndex: 0 },
    });

    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    const srcB = metrics.bySource.find((m) => m.sourceId === 'src-b')!;

    // src-a is in the selected run → gets the count.
    expect(srcA.uniqueRecords).toBe(1);
    // src-b's run is excluded from window → incomplete → null.
    expect(srcB.uniqueRecords).toBeNull();
  });

  it('Missing source-specific membership produces unavailable metrics', async () => {
    const runs = [makeRun('src-a', 10, false, null)];
    const records = [makeRecord({ dedupe_key: 'k0' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    // No completed run in the selected window → uniqueRecords is null.
    expect(metrics.bySource[0].uniqueRecords).toBeNull();
    expect(metrics.bySource[0].duplicateRate).toBeNull();
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('A canonical record with multiple provenance links is not overcounted for any one provider', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    // One canonical record with TWO provenance links from src-a (same provider).
    const record = makeRecord({
      dedupe_key: 'multi-link-key',
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [
        { source_id: 'src-a', source_job_id: 'a:1', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
        { source_id: 'src-a', source_job_id: 'a:2', canonical_url: '', original_url: '', first_seen_at: '', last_seen_at: '', withdrawn: false, withdrawal_reason: null },
      ],
    });
    // Round 9: Cohort coverage derived internally from actual data.
    const metrics = computeSourceMetrics(runs, [record], {
      window: { kind: 'run' },
    });

    const srcA = metrics.bySource.find((m) => m.sourceId === 'src-a')!;
    // The record has two src-a provenance links, but src-a is counted ONCE
    // because sourceIds is a Set (duplicate source IDs are deduplicated).
    expect(srcA.uniqueRecords).toBe(1);
  });

  it('Population labels accurately describe raw and unique populations', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = [makeRecord({ dedupe_key: 'k0' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const m = metrics.bySource[0];
    expect(m.rawPopulation).toBe('window:run');
    expect(m.uniquePopulation).toBe('window:run');
    expect(m.uniqueAvailable).toBe(true);
  });

  it('Population labels are "unavailable" when cohort membership is missing', async () => {
    const runs = [makeRun('src-a', 10, false, null)];
    const records = [makeRecord({ dedupe_key: 'k0' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    const m = metrics.bySource[0];
    expect(m.uniquePopulation).toBe('unavailable');
    expect(m.uniqueAvailable).toBe(false);
  });

  it('Snapshot window does not need cohort membership', async () => {
    const records = [makeRecord({ dedupe_key: 'k0' })];
    const metrics = computeSourceMetrics([], records, {
      window: { kind: 'snapshot' },
    });
    expect(metrics.totalUniqueRecords).toBe(1);
  });

  it('Cumulative window does not need cohort membership', async () => {
    const runs = [makeRun('src-a', 10)];
    const records = [makeRecord({ dedupe_key: 'k0' })];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'cumulative' },
    });
    expect(metrics.bySource[0].uniqueRecords).toBe(1);
    expect(metrics.totalUniqueRecords).toBe(1);
  });
});

// ════════════════════════════════════════════════════════════════════════
// Defect 2: Authoritative revocation (display paths)
// ════════════════════════════════════════════════════════════════════════

describe('Round6-D2: Authoritative revocation — display paths', () => {
  it('isLegallyDisplayable fails closed when revocationBySource is missing', async () => {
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

  it('isLegallyDisplayable allows when revocation state is present and clean', async () => {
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
    const revState = await trustedRevocation('test-src');
    revState.revokedDimensions.add('user_facing_display');
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', revState]]);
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
    const revState = await trustedRevocation('test-src');
    revState.revokedDimensions.add('user_facing_display');
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', revState]]);
    // Even though the condition could be fulfilled, revocation blocks.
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

  it('filterSearchable includes records when revocation is present and clean', async () => {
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

  it('Multiple sources: all must have revocation state', async () => {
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
    const partialRevocation = await emptyRevocation(['src-a']);
    expect(
      isLegallyDisplayable(record, perms, true, undefined, undefined, partialRevocation),
    ).toBe(false);
  });

  it('createRevocationState returns empty revokedDimensions', async () => {
    const state = await trustedRevocation('test-src');
    expect(state.revokedDimensions.size).toBe(0);
  });
});

// ════════════════════════════════════════════════════════════════════════
// Defect 2: RevocationRepository interface
// ════════════════════════════════════════════════════════════════════════

describe('Round6-D2: RevocationRepository interface', () => {
  it('RevocationRepository is a valid interface (type-level check)', async () => {
    // RevocationRepository is an interface — verify it compiles by
    // creating a mock that satisfies it and using validateRevocationState.
    const mockRepo: RevocationRepository = {
      async loadRevocationState(providerId: string): Promise<RevocationState> {
        return createRevocationState(providerId, 'v1');
      },
    };
    // Should be able to call it.
    const state = await mockRepo.loadRevocationState('src-a');
    expect(state.providerId).toBe('src-a');
  });

  it('NoopRevocationRepository throws on loadRevocationState', async () => {
    const noop = new NoopRevocationRepository();
    await expect(noop.loadRevocationState('src-a')).rejects.toThrow();
  });

  it('validateRevocationState rejects mismatched provider', async () => {
    const state = createRevocationState('src-a', 'v1');
    const err = validateRevocationState(state, 'src-b', Date.now());
    expect(err).toContain('provider mismatch');
  });

  it('validateRevocationState rejects mismatched version', async () => {
    // Create a state with a wrong version (not matching EXPECTED_REVOCATION_VERSION)
    const state = createRevocationState('src-a', 'v99');
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toContain('version mismatch');
  });

  it('validateRevocationState rejects stale state', async () => {
    const state = createRevocationState('src-a', 'v1');
    state.loadedAt = new Date(Date.now() - 3600_000).toISOString();
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toContain('stale');
  });

  it('validateRevocationState accepts valid state', async () => {
    const state = createRevocationState('src-a', 'v1');
    const err = validateRevocationState(state, 'src-a', Date.now());
    expect(err).toBeNull();
  });

  it('RevocationState includes required metadata fields', async () => {
    const state = createRevocationState('src-a', 'v1');
    expect(state.revokedDimensions).toBeDefined();
    expect(state).toHaveProperty('version');
    expect(state).toHaveProperty('loadedAt');
    expect(state).toHaveProperty('providerId');
  });
});
