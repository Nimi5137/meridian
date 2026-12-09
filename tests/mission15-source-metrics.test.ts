import { describe, it, expect } from 'vitest';
import {
  computeSourceMetrics,
  summarizeProviderHealth,
  estimateCost,
  unknownCost,
  type ProviderCostModel,
} from '../src/lib/jobs/mission15/source-metrics';
import type { ProviderRunResult } from '../src/lib/jobs/mission15/ingestion-orchestrator';
import { createProvider, type ProviderRegistration } from '../src/lib/jobs/mission15/provider-registry';
import { grant, ALL_PERMISSION_DIMENSIONS } from '../src/lib/jobs/mission15/permissions';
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

describe('source-metrics — duplicate rate (correct denominator)', () => {
  it('computes duplicate rate as raw fetched vs unique canonical', () => {
    // 100 raw fetched, 70 unique canonical → 30% duplicate rate.
    // uniqueRecords is derived from actual canonical records' provenance.
    const records = Array.from({ length: 70 }, (_, i) =>
      makeRecord({
        internal_id: `job-${i}`,
        dedupe_key: `key-${i}`,
        provenance: [{
          source_id: 'src-a', source_job_id: `board:${i}`,
          canonical_url: `https://example.com/job/${i}`, original_url: `https://example.com/job/${i}`,
          first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z',
          withdrawn: false, withdrawal_reason: null,
        }],
      }),
    );
    const runs = [makeRun({
      counts: {
        ...makeRun().counts,
        fetched: 100, accepted: 70, merged: 0, rejected: 0,
      },
      completed: true,
    })];
    const metrics = computeSourceMetrics(runs, records, { now: '2026-11-22T00:00:00.000Z' });
    expect(metrics.totalRawFetched).toBe(100);
    expect(metrics.totalUniqueRecords).toBe(70);
    expect(metrics.duplicateRate).toBe(0.3);
  });

  it('duplicate rate is 0 when all records are unique', () => {
    const records = Array.from({ length: 50 }, (_, i) =>
      makeRecord({
        internal_id: `job-${i}`,
        dedupe_key: `key-${i}`,
        provenance: [{
          source_id: 'src-a', source_job_id: `board:${i}`,
          canonical_url: `https://example.com/job/${i}`, original_url: `https://example.com/job/${i}`,
          first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z',
          withdrawn: false, withdrawal_reason: null,
        }],
      }),
    );
    const runs = [makeRun({
      counts: { ...makeRun().counts, fetched: 50, accepted: 50 },
      completed: true,
    })];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.duplicateRate).toBe(0);
  });

  it('duplicate rate is null for empty input (unavailable, not zero)', () => {
    const metrics = computeSourceMetrics([], []);
    expect(metrics.duplicateRate).toBeNull();
    expect(metrics.totalRawFetched).toBe(0);
    expect(metrics.totalUniqueRecords).toBe(0);
    expect(metrics.overallValidationFailureRate).toBeNull();
    expect(metrics.overallRejectionRate).toBeNull();
  });

  it('merged records do NOT inflate the unique canonical count', () => {
    // 100 fetched: 80 accepted (new canonicals), 10 merged (into existing),
    // 10 rejected. uniqueRecords must be 80, NOT 90.
    // duplicateRate = (100 - 80) / 100 = 0.2, NOT 0.1.
    const records = Array.from({ length: 80 }, (_, i) =>
      makeRecord({
        internal_id: `job-${i}`,
        dedupe_key: `key-${i}`,
        provenance: [{
          source_id: 'src-a', source_job_id: `board:${i}`,
          canonical_url: `https://example.com/job/${i}`, original_url: `https://example.com/job/${i}`,
          first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z',
          withdrawn: false, withdrawal_reason: null,
        }],
      }),
    );
    const runs = [makeRun({
      counts: { ...makeRun().counts, fetched: 100, accepted: 80, merged: 10, rejected: 10 },
      completed: true,
    })];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.totalUniqueRecords).toBe(80);
    expect(metrics.duplicateRate).toBe(0.2);
  });
});

describe('source-metrics — per-source rates', () => {
  it('computes rejection rate and merge rate', () => {
    const records = Array.from({ length: 80 }, (_, i) =>
      makeRecord({
        internal_id: `job-${i}`,
        dedupe_key: `key-${i}`,
        provenance: [{
          source_id: 'src-a', source_job_id: `board:${i}`,
          canonical_url: `https://example.com/job/${i}`, original_url: `https://example.com/job/${i}`,
          first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z',
          withdrawn: false, withdrawal_reason: null,
        }],
      }),
    );
    const runs = [makeRun({
      counts: { ...makeRun().counts, fetched: 100, accepted: 80, merged: 10, rejected: 10 },
      completed: true,
    })];
    const metrics = computeSourceMetrics(runs, records);
    const src = metrics.bySource[0];
    expect(src.rejectionRate).toBe(0.1);
    expect(src.mergeRate).toBe(0.1);
    // uniqueRecords = 80 (not 90); duplicateRate = (100 - 80) / 100 = 0.2
    expect(src.duplicateRate).toBe(0.2);
  });
});

describe('source-metrics — freshness', () => {
  it('computes average age and verification age', () => {
    const records = [makeRecord({
      listing: { ...makeRecord().listing, posted_at: '2026-11-20T00:00:00.000Z' },
      last_verified_at: '2026-11-21T00:00:00.000Z',
    })];
    const runs = [makeRun({ counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true })];
    const metrics = computeSourceMetrics(runs, records, { now: '2026-11-22T00:00:00.000Z' });
    const src = metrics.bySource[0];
    expect(src.avgAgeDays).toBe(2);
    expect(src.avgVerificationAgeDays).toBe(1);
  });
});

describe('source-metrics — cost model', () => {
  it('estimateCost returns null total when any component is unknown', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: null, perRecord: null, perRecordPerMonth: null, perSearch: null, perAiRecord: null },
    };
    const result = estimateCost(model, { requests: 100, records: 50 });
    expect(result.total).toBeNull();
    expect(result.perComponent.requests).toBe(1);
    expect(result.perComponent.credits).toBeNull();
  });

  it('estimateCost computes total when all components are known', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: 0.5, perRecord: 0.001, perRecordPerMonth: 0.0001, perSearch: null, perAiRecord: null },
    };
    const result = estimateCost(model, { requests: 100, records: 50, bulkUsed: true, storageRecords: 50 });
    expect(result.total).toBeCloseTo(0.01 * 100 + 0.5 + 0.001 * 50 + 0.0001 * 50, 5);
  });

  it('unknownCost has all null components', () => {
    const c = unknownCost();
    expect(c.perRequest).toBeNull();
    expect(c.perAiRecord).toBeNull();
  });
});

describe('source-metrics — provider health summary', () => {
  function makeProvider(): ProviderRegistration {
    return createProvider({
      id: 'src-a', displayName: 'Src A', category: 'feed', sourceType: 'json_feed',
      authType: 'none', syncMode: 'incremental_feed', paginationStrategy: 'cursor',
      removalCapability: 'snapshot_only', updateFrequency: 'hourly', maxBatch: 100,
      status: 'enabled', operationalReadiness: 'pilot', adapterId: 'a',
      permissions: Object.fromEntries(ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'ok')])),
    });
  }

  it('summarizes run history', () => {
    const provider = makeProvider();
    const runs = [
      makeRun({ counts: { ...makeRun().counts, fetched: 10, accepted: 10, completed: true } }),
      makeRun({ counts: { ...makeRun().counts, fetched: 5, accepted: 5 }, partial: true, error: 'partial' }),
      makeRun({ blocked: true, error: 'blocked' }),
    ];
    const health = summarizeProviderHealth(provider, runs);
    expect(health.totalRuns).toBe(3);
    expect(health.successfulRuns).toBe(1);
    expect(health.partialRuns).toBe(1);
    expect(health.blockedRuns).toBe(1);
    expect(health.totalRecordsFetched).toBe(15);
  });
});

describe('source-metrics — cost estimation bulk gating (Round 2)', () => {
  it('bulk does not affect total when bulkUsed is false', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: 5.0, perRecord: 0.001, perRecordPerMonth: null, perSearch: null, perAiRecord: null },
    };
    // bulkUsed not set → bulk does not contribute.
    const result = estimateCost(model, { requests: 100, records: 50 });
    expect(result.perComponent.bulk).toBeNull();
    expect(result.total).toBeCloseTo(0.01 * 100 + 0.001 * 50, 5);
  });

  it('bulk contributes correctly when bulkUsed is true', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: 5.0, perRecord: 0.001, perRecordPerMonth: null, perSearch: null, perAiRecord: null },
    };
    const result = estimateCost(model, { requests: 100, records: 50, bulkUsed: true });
    expect(result.perComponent.bulk).toBe(5.0);
    expect(result.total).toBeCloseTo(0.01 * 100 + 5.0 + 0.001 * 50, 5);
  });

  it('bulk with unknown pricing makes total null when bulkUsed', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: null, perRecord: 0.001, perRecordPerMonth: null, perSearch: null, perAiRecord: null },
    };
    const result = estimateCost(model, { requests: 100, records: 50, bulkUsed: true });
    expect(result.total).toBeNull();
    expect(result.perComponent.bulk).toBeNull();
  });

  it('unused component with unknown pricing does NOT nullify total', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: null, perRecord: 0.001, perRecordPerMonth: null, perSearch: null, perAiRecord: null },
    };
    // Only requests and records are used. bulk is unknown but NOT used.
    const result = estimateCost(model, { requests: 100, records: 50 });
    expect(result.total).toBeCloseTo(0.01 * 100 + 0.001 * 50, 5);
  });

  it('returns null total when no components are used', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: 5.0, perRecord: 0.001, perRecordPerMonth: null, perSearch: null, perAiRecord: null },
    };
    const result = estimateCost(model, {});
    expect(result.total).toBeNull();
  });

  it('used component with unknown pricing makes total null', () => {
    const model: ProviderCostModel = {
      providerId: 'p',
      currency: 'USD',
      components: { perRequest: 0.01, perCredit: null, bulk: null, perRecord: null, perRecordPerMonth: null, perSearch: null, perAiRecord: null },
    };
    // perRecord is null but records are used → total is null.
    const result = estimateCost(model, { requests: 100, records: 50 });
    expect(result.total).toBeNull();
    expect(result.perComponent.requests).toBe(1);
  });
});

describe('source-metrics — freshness metrics (Round 2)', () => {
  it('avgAgeDays is arithmetic average with observation count', () => {
    // 3 records: ages 10, 20, 30 days → average 20.
    const records = [
      makeRecord({ internal_id: 'j1', dedupe_key: 'k1', listing: { ...makeRecord().listing, posted_at: '2026-11-12T00:00:00.000Z' } }),
      makeRecord({ internal_id: 'j2', dedupe_key: 'k2', listing: { ...makeRecord().listing, posted_at: '2026-11-11T00:00:00.000Z' } }),
      makeRecord({ internal_id: 'j3', dedupe_key: 'k3', listing: { ...makeRecord().listing, posted_at: '2026-11-10T00:00:00.000Z' } }),
    ];
    const runs = [makeRun({ counts: { ...makeRun().counts, fetched: 3, accepted: 3 }, completed: true })];
    const metrics = computeSourceMetrics(runs, records, { now: '2026-11-22T00:00:00.000Z' });
    // ages: 22-12=10, 22-11=11, 22-10=12 → avg = 33/3 = 11
    expect(metrics.bySource[0].avgAgeDays).toBe(11);
  });

  it('avgAgeDays is null when no valid observations', () => {
    const records = [makeRecord({ listing: { ...makeRecord().listing, posted_at: null } })];
    const runs = [makeRun({ counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true })];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.bySource[0].avgAgeDays).toBeNull();
  });

  it('avgVerificationAgeDays is arithmetic average', () => {
    const records = [
      makeRecord({ internal_id: 'j1', dedupe_key: 'k1', last_verified_at: '2026-11-20T00:00:00.000Z' }),
      makeRecord({ internal_id: 'j2', dedupe_key: 'k2', last_verified_at: '2026-11-19T00:00:00.000Z' }),
    ];
    const runs = [makeRun({ counts: { ...makeRun().counts, fetched: 2, accepted: 2 }, completed: true })];
    const metrics = computeSourceMetrics(runs, records, { now: '2026-11-22T00:00:00.000Z' });
    // ages: 2, 3 → avg = 2.5
    expect(metrics.bySource[0].avgVerificationAgeDays).toBe(2.5);
  });

  it('avgVerificationAgeDays is null when no verification observations', () => {
    const records = [makeRecord({ last_verified_at: null })];
    const runs = [makeRun({ counts: { ...makeRun().counts, fetched: 1, accepted: 1 }, completed: true })];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.bySource[0].avgVerificationAgeDays).toBeNull();
  });
});

describe('source-metrics — lastSuccessfulCrawl (Round 2)', () => {
  it('lastSuccessfulCrawl is a real ISO timestamp from completedAt', () => {
    const records = [makeRecord({ internal_id: 'j1', dedupe_key: 'k1' })];
    const runs = [makeRun({
      counts: { ...makeRun().counts, fetched: 1, accepted: 1, completed: true },
      completedAt: '2026-11-21T10:30:00.000Z',
    })];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.bySource[0].lastSuccessfulCrawl).toBe('2026-11-21T10:30:00.000Z');
    // Must be a valid ISO timestamp, not a cursor.
    expect(metrics.bySource[0].lastSuccessfulCrawl).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('lastSuccessfulCrawl is null when run did not complete', () => {
    const records = [makeRecord({ internal_id: 'j1', dedupe_key: 'k1' })];
    const runs = [makeRun({
      counts: { ...makeRun().counts, fetched: 1 },
      completedAt: null,
      error: 'failed',
    })];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.bySource[0].lastSuccessfulCrawl).toBeNull();
    expect(metrics.bySource[0].consecutiveFailures).toBeGreaterThan(0);
  });
});

describe('source-metrics — global unique count (Round 2)', () => {
  it('totalUniqueRecords counts globally distinct canonical jobs (cross-provider)', () => {
    // 2 sources, 2 canonical jobs, each with 2 provider provenance links.
    // Globally distinct = 2 (NOT 4).
    const records = [
      makeRecord({
        internal_id: 'j1', dedupe_key: 'k1',
        provenance: [
          { source_id: 'src-a', source_job_id: 'a:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
          { source_id: 'src-b', source_job_id: 'b:1', canonical_url: 'u1', original_url: 'u1', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
        ],
      }),
      makeRecord({
        internal_id: 'j2', dedupe_key: 'k2',
        provenance: [
          { source_id: 'src-a', source_job_id: 'a:2', canonical_url: 'u2', original_url: 'u2', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
          { source_id: 'src-b', source_job_id: 'b:2', canonical_url: 'u2', original_url: 'u2', first_seen_at: '2026-11-21T00:00:00.000Z', last_seen_at: '2026-11-21T00:00:00.000Z', withdrawn: false, withdrawal_reason: null },
        ],
      }),
    ];
    const runs = [
      makeRun({ providerId: 'src-a', counts: { ...makeRun().counts, fetched: 2, accepted: 2, completed: true } }),
      makeRun({ providerId: 'src-b', counts: { ...makeRun().counts, fetched: 2, accepted: 2, completed: true } }),
    ];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.totalRawFetched).toBe(4);
    expect(metrics.totalUniqueRecords).toBe(2);
    // Per-source unique: each source has 2.
    const srcA = metrics.bySource.find((s) => s.sourceId === 'src-a');
    const srcB = metrics.bySource.find((s) => s.sourceId === 'src-b');
    expect(srcA!.uniqueRecords).toBe(2);
    expect(srcB!.uniqueRecords).toBe(2);
  });

  it('overallValidationFailureRate is computed from actual counters', () => {
    const records = Array.from({ length: 80 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [makeRun({
      counts: { ...makeRun().counts, fetched: 100, accepted: 80, merged: 10, rejected: 10, invalid: 10 },
      completed: true,
    })];
    const metrics = computeSourceMetrics(runs, records);
    // validationFailureRate = 10/100 = 0.1
    expect(metrics.overallValidationFailureRate).toBe(0.1);
    expect(metrics.bySource[0].validationFailureRate).toBe(0.1);
  });

  it('overallValidationFailureRate is null when no observations', () => {
    const metrics = computeSourceMetrics([], []);
    expect(metrics.overallValidationFailureRate).toBeNull();
  });

  it('overallRejectionRate is computed from actual counters', () => {
    const records = Array.from({ length: 80 }, (_, i) =>
      makeRecord({ internal_id: `j${i}`, dedupe_key: `k${i}` }),
    );
    const runs = [makeRun({
      counts: { ...makeRun().counts, fetched: 100, accepted: 80, rejected: 20, invalid: 10 },
      completed: true,
    })];
    const metrics = computeSourceMetrics(runs, records);
    expect(metrics.overallRejectionRate).toBe(0.2);
  });
});
