/**
 * Mission015 Round 5 — Adversarial test suite for corrective defects.
 *
 * Tests the Round 5 fixes:
 *   #1 Conditional grants with zero conditions fail closed
 *   #2 Description sanitization is recursive and complete
 *   #3 Metric cohort membership is correct
 *   #4 Revocation checks are authoritative
 */

import { describe, it, expect } from 'vitest';
import {
  validateConditions,
  areConditionsFulfilled,
  checkEligibility,
  ACTIVITY_PRESETS,
  createRevocationState,
  createFulfilmentStore,
  type RevocationState,
  loadTrustedRevocation,
  type TrustedRevocationSnapshot,
} from '../src/lib/jobs/mission15/guardrails';
import {
  buildProfile,
  grant,
  type PermissionProfile,
} from '../src/lib/jobs/mission15/permissions';
import { sanitizeDescription } from '../src/lib/jobs/mission15/ingestion-boundary';
import {
  computeSourceMetrics,
  sourceCohortKey,
  type CohortCoverageLedger,
} from '../src/lib/jobs/mission15/source-metrics';
import {
  isLegallyDisplayable,
  filterSearchable,
} from '../src/lib/jobs/mission15/search-readiness';
import type { ProviderRunResult } from '../src/lib/jobs/mission15/ingestion-orchestrator';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';
import type { RawFetchedRecord } from '../src/lib/jobs/mission15/adapter-contract';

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

function makeRawRecord(overrides: Partial<RawFetchedRecord> = {}): RawFetchedRecord {
  return {
    source_id: 'src-a',
    source_job_id: 'board:1',
    title: 'senior engineer',
    company: 'Example Co',
    raw: { description: 'desc', title: 'kept' },
    ...overrides,
  } as RawFetchedRecord;
}

// ════════════════════════════════════════════════════════════════════════
// Defect #1: Conditional grants with zero conditions fail closed
// ════════════════════════════════════════════════════════════════════════

describe('Round5-D1: Conditional grants with zero conditions fail closed', () => {
  it('validateConditions rejects empty array', async () => {
    expect(validateConditions([])).toContain(
      'conditions array is empty — CONDITIONAL grant must have at least one condition',
    );
  });

  it('validateConditions rejects null', async () => {
    expect(validateConditions(null)).toContain('conditions array is missing');
  });

  it('validateConditions rejects undefined', async () => {
    expect(validateConditions(undefined)).toContain('conditions array is missing');
  });

  it('validateConditions rejects whitespace-only conditions', async () => {
    const errors = validateConditions(['   ', '\t', '\n']);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.includes('empty or whitespace-only'))).toBe(true);
  });

  it('validateConditions rejects duplicate conditions', async () => {
    const errors = validateConditions(['must be verified', 'must be verified']);
    expect(errors.some((e) => e.includes('duplicate'))).toBe(true);
  });

  it('validateConditions accepts valid conditions', async () => {
    expect(validateConditions(['must be verified', 'verified by BD'])).toHaveLength(0);
  });

  it('areConditionsFulfilled returns fulfilled=false for empty conditions', async () => {
    const store = createFulfilmentStore();
    const result = areConditionsFulfilled(store, 'src-a', 'commercial_use', [], 'display');
    expect(result.fulfilled).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('areConditionsFulfilled returns fulfilled=false for null conditions', async () => {
    const store = createFulfilmentStore();
    const result = areConditionsFulfilled(store, 'src-a', 'commercial_use', null, 'display');
    expect(result.fulfilled).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('checkEligibility blocks CONDITIONAL grant with empty conditions', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'CONDITIONAL', 'conditional', {
        conditions: [],
      }),
    });
    const store = createFulfilmentStore();
    const decision = checkEligibility(
      profile,
      ACTIVITY_PRESETS.displayToUsers,
      store,
      'display',
    );
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions.length).toBeGreaterThan(0);
  });

  it('checkEligibility blocks CONDITIONAL grant with missing conditions', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'CONDITIONAL', 'conditional'),
    });
    const store = createFulfilmentStore();
    const decision = checkEligibility(
      profile,
      ACTIVITY_PRESETS.displayToUsers,
      store,
      'display',
    );
    expect(decision.eligible).toBe(false);
  });

  it('checkEligibility allows ALLOWED grant with no conditions', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'permitted'),
    });
    const store = createFulfilmentStore();
    const decision = checkEligibility(
      profile,
      ACTIVITY_PRESETS.displayToUsers,
      store,
      'display',
    );
    expect(decision.eligible).toBe(true);
  });
});

// ════════════════════════════════════════════════════════════════════════
// Defect #2: Description sanitization recursive and complete
// ════════════════════════════════════════════════════════════════════════

describe('Round5-D2: Description sanitization recursive and complete', () => {
  it('sanitizeDescription strips top-level description key', async () => {
    const raw = makeRawRecord({ description: 'full desc' });
    sanitizeDescription(raw);
    expect(raw.description).toBeNull();
  });

  it('sanitizeDescription strips nested description keys in raw payload', async () => {
    const raw = makeRawRecord({
      raw: {
        listing: { title: 'job', description: 'nested desc' },
        metadata: { description: 'meta desc' },
      },
    });
    sanitizeDescription(raw);
    const rawObj = raw.raw as Record<string, unknown>;
    const listing = rawObj.listing as Record<string, unknown>;
    const metadata = rawObj.metadata as Record<string, unknown>;
    expect(listing.description).toBeNull();
    expect(metadata.description).toBeNull();
    expect(listing.title).toBe('job');
  });

  it('sanitizeDescription strips job_description and variants', async () => {
    const raw = makeRawRecord({
      raw: {
        title: 'job',
        job_description: 'jd',
        jobDescription: 'jd2',
        description_html: '<p>html</p>',
        descriptionHtml: '<p>html2</p>',
        full_description: 'full',
        fullDescription: 'full2',
        responsibilities_description: 'resp',
        requirements_description: 'req',
      },
    });
    sanitizeDescription(raw);
    const rawObj = raw.raw as Record<string, unknown>;
    expect(rawObj.job_description).toBeNull();
    expect(rawObj.jobDescription).toBeNull();
    expect(rawObj.description_html).toBeNull();
    expect(rawObj.descriptionHtml).toBeNull();
    expect(rawObj.full_description).toBeNull();
    expect(rawObj.fullDescription).toBeNull();
    expect(rawObj.responsibilities_description).toBeNull();
    expect(rawObj.requirements_description).toBeNull();
    expect(rawObj.title).toBe('job');
  });

  it('sanitizeDescription traverses arrays', async () => {
    const raw = makeRawRecord({
      raw: {
        items: [
          { title: 'a', description: 'desc-a' },
          { title: 'b', description: 'desc-b' },
        ],
      },
    });
    sanitizeDescription(raw);
    const rawObj = raw.raw as Record<string, unknown>;
    const items = rawObj.items as Array<Record<string, unknown>>;
    expect(items[0].description).toBeNull();
    expect(items[1].description).toBeNull();
    expect(items[0].title).toBe('a');
  });

  it('sanitizeDescription handles deeply nested structures', async () => {
    const raw = makeRawRecord({
      raw: {
        level1: {
          level2: {
            level3: {
              description: 'deep',
              job_description: 'deep2',
            },
          },
        },
      },
    });
    sanitizeDescription(raw);
    const rawObj = raw.raw as Record<string, unknown>;
    const l1 = rawObj.level1 as Record<string, unknown>;
    const l2 = l1.level2 as Record<string, unknown>;
    const l3 = l2.level3 as Record<string, unknown>;
    expect(l3.description).toBeNull();
    expect(l3.job_description).toBeNull();
  });

  it('sanitizeDescription handles circular references', async () => {
    const rawObj: Record<string, unknown> = { title: 'job', description: 'desc' };
    rawObj.self = rawObj;
    const raw = makeRawRecord({ raw: rawObj });
    sanitizeDescription(raw);
    const result = raw.raw as Record<string, unknown>;
    expect(result.description).toBeNull();
    expect(result.title).toBe('job');
  });

  it('sanitizeDescription preserves non-description keys', async () => {
    const raw = makeRawRecord({
      raw: {
        description: 'should be stripped',
        title: 'kept',
        company: 'kept',
        nested: {
          description: 'stripped',
          location: 'kept',
        },
      },
    });
    sanitizeDescription(raw);
    const result = raw.raw as Record<string, unknown>;
    expect(result.description).toBeNull();
    expect(result.title).toBe('kept');
    expect(result.company).toBe('kept');
    const nested = result.nested as Record<string, unknown>;
    expect(nested.description).toBeNull();
    expect(nested.location).toBe('kept');
  });
});

// ════════════════════════════════════════════════════════════════════════
// Defect #3: Metric cohort membership
// ════════════════════════════════════════════════════════════════════════

describe('Round5-D3: Metric cohort membership', () => {
  it('uniqueRecords is null for run window without cohortMembership', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    expect(metrics.bySource[0].uniqueRecords).toBeNull();
    expect(metrics.bySource[0].duplicateRate).toBeNull();
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('uniqueRecords is null for window without cohortMembership', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'window', start: '2026-11-21T00:00:00.000Z', end: '2026-11-22T00:00:00.000Z' },
    });
    expect(metrics.bySource[0].uniqueRecords).toBeNull();
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('uniqueRecords is computed with cohortMembership for run window', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const completedRunId = 'src-a:2026-11-21T00:00:00.000Z';
    const expectedRecordKeys = new Set<string>();
    const coverageEntries = new Map<string, string[]>();
    for (const rec of records) {
      const ck = sourceCohortKey('src-a', rec.dedupe_key);
      expectedRecordKeys.add(ck);
      coverageEntries.set(ck, ['src-a:2026-11-21T00:00:00.000Z']);
    }
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortLedgers: new Map<string, CohortCoverageLedger>([['src-a', {
        providerId: 'src-a',
        window: { kind: 'run' },
        expectedRecordKeys,
        completedRunIds: new Set([completedRunId]),
        coverageEntries,
      }]]),
    });
    expect(metrics.bySource[0].uniqueRecords).toBe(5);
    expect(metrics.bySource[0].duplicateRate).toBeCloseTo(0.5, 2);
    expect(metrics.totalUniqueRecords).toBe(5);
  });

  it('uniqueRecords excludes records NOT in cohort', async () => {
    const runs = [makeRun('src-a', 10, true, '2026-11-21T00:00:00.000Z')];
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    // Only first 5 records are in the cohort.
    const completedRunId = 'src-a:2026-11-21T00:00:00.000Z';
    const expectedRecordKeys = new Set<string>();
    const coverageEntries = new Map<string, string[]>();
    for (let i = 0; i < 5; i++) {
      const ck = sourceCohortKey('src-a', `k${i}`);
      expectedRecordKeys.add(ck);
      coverageEntries.set(ck, ['src-a:2026-11-21T00:00:00.000Z']);
    }
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortLedgers: new Map<string, CohortCoverageLedger>([['src-a', {
        providerId: 'src-a',
        window: { kind: 'run' },
        expectedRecordKeys,
        completedRunIds: new Set([completedRunId]),
        coverageEntries,
      }]]),
    });
    expect(metrics.bySource[0].uniqueRecords).toBe(5);
  });

  it('cumulative window does NOT need cohortMembership', async () => {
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

  it('snapshot window computes uniqueRecords without cohort', async () => {
    const records = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const metrics = computeSourceMetrics([], records, {
      window: { kind: 'snapshot' },
    });
    expect(metrics.totalUniqueRecords).toBe(5);
  });

  it('uniqueAvailable field reflects cohort availability', async () => {
    const runs = [makeRun('src-a', 10)];
    const records = [makeRecord({ dedupe_key: 'k0' })];
    const noCohort = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    expect(noCohort.bySource[0].uniqueAvailable).toBe(false);
    expect(noCohort.bySource[0].uniquePopulation).toBe('unavailable');

    const withCohort = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
      cohortLedgers: new Map<string, CohortCoverageLedger>([['src-a', {
        providerId: 'src-a',
        window: { kind: 'run' },
        expectedRecordKeys: new Set([sourceCohortKey('src-a', 'k0')]),
        completedRunIds: new Set(['src-a:2026-11-21T00:00:00.000Z']),
        coverageEntries: new Map([[sourceCohortKey('src-a', 'k0'), ['src-a:2026-11-21T00:00:00.000Z']]]),
      }]]),
    });
    expect(withCohort.bySource[0].uniqueAvailable).toBe(true);
    expect(withCohort.bySource[0].uniquePopulation).toBe('window:run');
  });

  it('duplicateRate is null when uniqueRecords > rawFetched', async () => {
    const runs = [makeRun('src-a', 5)];
    const records = Array.from({ length: 10 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const completedRunId = 'src-a:2026-11-21T00:00:00.000Z';
    const expectedRecordKeys = new Set<string>();
    const coverageEntries = new Map<string, string[]>();
    for (const rec of records) {
      const ck = sourceCohortKey('src-a', rec.dedupe_key);
      expectedRecordKeys.add(ck);
      coverageEntries.set(ck, ['src-a:2026-11-21T00:00:00.000Z']);
    }
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'cumulative' },
      cohortLedgers: new Map<string, CohortCoverageLedger>([['src-a', {
        providerId: 'src-a',
        window: { kind: 'run' },
        expectedRecordKeys,
        completedRunIds: new Set([completedRunId]),
        coverageEntries,
      }]]),
    });
    expect(metrics.bySource[0].duplicateRate).toBeNull();
    expect(metrics.duplicateRate).toBeNull();
  });
});

// ════════════════════════════════════════════════════════════════════════
// Defect #4: Authoritative revocation
// ════════════════════════════════════════════════════════════════════════

describe('Round5-D4: Authoritative revocation', () => {
  it('isLegallyDisplayable fails closed when revocationBySource is missing', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    // No revocationBySource → fail closed.
    expect(isLegallyDisplayable(makeRecord(), perms)).toBe(false);
  });

  it('isLegallyDisplayable fails closed when source has no revocation state', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    // Empty revocation map — src-a has no entry.
    const revocation = new Map<string, TrustedRevocationSnapshot>();
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('isLegallyDisplayable allows when revocation state exists and nothing revoked', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', await trustedRevocation('src-a')]]);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(true);
  });

  it('isLegallyDisplayable blocks when user_facing_display is revoked', async () => {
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

  it('isLegallyDisplayable blocks when commercial_use is revoked (commercial path)', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revState = await trustedRevocation('test-src');
    revState.revokedDimensions.add('commercial_use');
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', revState]]);
    expect(
      isLegallyDisplayable(makeRecord(), perms, true, undefined, undefined, revocation),
    ).toBe(false);
  });

  it('isLegallyDisplayable allows commercial_use revoked in non-commercial path', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const revState = await trustedRevocation('test-src');
    revState.revokedDimensions.add('commercial_use');
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', revState]]);
    // Non-commercial path does NOT check commercial_use revocation.
    expect(
      isLegallyDisplayable(makeRecord(), perms, false, undefined, undefined, revocation),
    ).toBe(true);
  });

  it('filterSearchable excludes records when revocation is missing', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'verified'),
      commercial_use: grant('commercial_use', 'ALLOWED', 'verified'),
    });
    const perms = new Map([['src-a', profile]]);
    const records = [makeRecord()];
    // No revocation → fail closed → empty result.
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
    const revocation = new Map<string, TrustedRevocationSnapshot>([['src-a', await trustedRevocation('src-a')]]);
    const filtered = filterSearchable(records, perms, true, undefined, undefined, revocation);
    expect(filtered).toHaveLength(1);
  });

  it('createRevocationState returns empty revokedDimensions', async () => {
    const state = createRevocationState();
    expect(state.revokedDimensions.size).toBe(0);
  });

  it('multiple sources: all must have revocation state', async () => {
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
    const partialRevocation = new Map<string, TrustedRevocationSnapshot>([['src-a', await trustedRevocation('src-a')]]);
    expect(
      isLegallyDisplayable(record, perms, true, undefined, undefined, partialRevocation),
    ).toBe(false);
  });
});
