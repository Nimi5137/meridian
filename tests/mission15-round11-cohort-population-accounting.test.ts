/**
 * Mission15 Round11 — Population-Accounting Cohort Completeness
 * Adversarial Tests
 *
 * Tests the population-accounting model in `deriveInternalCohortCoverage`
 * (source-metrics.ts). The model requires that EVERY fetched record is
 * accounted for by exactly one terminal outcome, and that all invariants
 * INV-1 through INV-6 are satisfied.
 *
 * The 9 adversarial scenarios tested:
 *   1. fetched 50 / validated 100 / accepted 100 (INV-1: fetched < normalized)
 *   2. fetched 100 / validated 100 / accepted 50 (INV-3: normalized != outcomes)
 *   3. Omitted pages (fetchErrors > 0 with completed=true)
 *   4. Missing pagination completion (completed=false)
 *   5. Unpersisted records (validated != accepted + merged + skipped + ...)
 *   6. Quarantine and rejection accounting (quarantined > rejected)
 *   7. Duplicate records (merged counts inflate persisted)
 *   8. Incomplete/missing provenance (record without provider source_id)
 *   9. Fabricated completed-run metadata (completed=true but counts inconsistent)
 *
 * Principle: If any population cannot be reconciled, completeness is
 * 'incomplete' and totalUniqueRecords is null (unknown). Never label
 * an unreconciled population as complete.
 */
import { describe, it, expect } from 'vitest';
import { computeSourceMetrics } from '../src/lib/jobs/mission15/source-metrics';
import type { ProviderRunResult } from '../src/lib/jobs/mission15/ingestion-orchestrator';
import type { CanonicalJobRecord } from '../src/lib/jobs/mission15/job-model';

function makeRun(overrides: Partial<ProviderRunResult> & { completed?: boolean } = {}): ProviderRunResult {
  const { completed, ...rest } = overrides;
  const result = {
    providerId: 'src-a',
    counts: {
      fetched: 0, validated: 0, accepted: 0, merged: 0, skipped: 0,
      rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
      pagesFetched: 0, fetchErrors: 0, retries: 0, recordsFetched: 0,
      completed: completed ?? false,
      lastFetchError: null,
    },
    guardrail: { providerId: 'src-a', activity: [], eligible: true, code: 'ELIGIBLE', reason: 'ok', conditions: [], unfulfilledConditions: [], dimensionStatuses: {} },
    blocked: false,
    error: null,
    partial: false,
    finalCursor: null,
    completedAt: null,
    ...rest,
  } as unknown as ProviderRunResult;
  if (completed !== undefined) {
    result.counts = { ...result.counts, completed };
  }
  return result;
}

function makeProvenanceLink(overrides: Record<string, unknown> = {}) {
  return {
    source_id: 'src-a',
    source_job_id: 'board:1',
    canonical_url: 'https://example.com/job/1',
    original_url: 'https://example.com/job/1',
    first_seen_at: '2026-11-21T00:00:00.000Z',
    last_seen_at: '2026-11-21T00:00:00.000Z',
    withdrawn: false,
    withdrawal_reason: null,
    ...overrides,
  };
}

function makeRecord(overrides: Partial<CanonicalJobRecord> = {}): CanonicalJobRecord {
  return {
    internal_id: 'job-1',
    dedupe_key: 'key-1',
    listing: {
      internal_id: null, source_id: 'src-a', source_job_id: 'board:1',
      canonical_url: 'https://example.com/job/1', original_url: 'https://example.com/job/1',
      posted_at: '2026-11-21T00:00:00.000Z',
      title: 'Test Job',
      company: 'Test Co',
      location: 'Remote',
      employment_type: 'full_time',
      description: 'Test description',
    },
    provenance: [makeProvenanceLink()],
    last_verified_at: '2026-11-21T00:00:00.000Z',
    ...overrides,
  } as unknown as CanonicalJobRecord;
}

/**
 * A valid, fully-reconciled run: fetched = validated = accepted = N,
 * all other counts = 0, completed = true, no fetch errors.
 */
function makeCleanRun(n: number, providerId = 'src-a'): ProviderRunResult {
  return makeRun({
    providerId,
    counts: {
      fetched: n, validated: n, accepted: n, merged: 0, skipped: 0,
      rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
      pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: n,
      completed: true,
      lastFetchError: null,
    },
    completed: true,
    completedAt: '2026-11-21T00:00:00.000Z',
  });
}

describe('Round11: Population-Accounting Cohort Completeness — Adversarial', () => {

  // ─── Scenario 1: fetched 50 / validated 100 / accepted 100 ──────────
  // INV-1 violated: fetched < normalized + rejected
  // 50 fetched but 100 normalized — impossible, population is over-counted.

  it('Scenario 1: fetched=50, validated=100, accepted=100 → incomplete (INV-1)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 100, accepted: 100, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 50,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 2: fetched 100 / validated 100 / accepted 50 ──────────
  // INV-3 violated: normalized != persisted + skipped + unchanged + ...
  // 100 normalized but only 50 accepted with no other outcomes.
  // 50 records have no terminal outcome.

  it('Scenario 2: fetched=100, validated=100, accepted=50 → incomplete (INV-3)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 100, validated: 100, accepted: 50, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 100,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 3: Omitted pages (fetchErrors > 0 with completed=true) ──
  // End-of-pagination evidence is violated: fetchErrors > 0 means pages
  // were not fully retrieved. The completed flag alone does NOT prove
  // pagination completion.

  it('Scenario 3: fetchErrors > 0 with completed=true → incomplete (INCOMPLETE-PAGES)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 50, accepted: 50, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 2, fetchErrors: 1, retries: 1, recordsFetched: 50,
          completed: true,
          lastFetchError: 'page 2 fetch failed',
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 4: Missing pagination completion (completed=false) ────
  // The run did not complete, so pagination cannot be proven complete.

  it('Scenario 4: completed=false → incomplete (END-OF-PAGINATION)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 50, accepted: 50, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 50,
          completed: false,
          lastFetchError: null,
        },
        completed: false,
        partial: true,
        completedAt: null,
      }),
    ];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 5: Unpersisted records ─────────────────────────────────
  // validated=100 but accepted=50, merged=0, skipped=0, etc.
  // 50 records were normalized but have no terminal outcome.

  it('Scenario 5: validated=100, accepted=50, no other outcomes → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 100, validated: 100, accepted: 50, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 100,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 6: Quarantine and rejection accounting ─────────────────
  // invalid (quarantined) > rejected — quarantine must be a subset of rejection.

  it('Scenario 6: quarantined=10, rejected=5 → incomplete (INV-6)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 40, accepted: 35, merged: 0, skipped: 0,
          rejected: 5, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 10,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 50,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 35 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 7: Duplicate records (merged inflates persisted) ───────
  // merged=20, accepted=80. persisted = 100. validated=100.
  // This is actually valid: merged is a subset of persisted.
  // But if merged=30 and accepted=80, persisted=110 > validated=100.
  // INV-5b: normalized < persisted → incomplete.

  it('Scenario 7: merged=30, accepted=80, validated=100 → incomplete (INV-5b)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 100, validated: 100, accepted: 80, merged: 30, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 100,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 110 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('Scenario 7b: valid duplicate scenario (merged=20, accepted=80, validated=100) → complete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 100, validated: 100, accepted: 80, merged: 20, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 100,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 100 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    // persisted = accepted + merged = 100. normalized = 100.
    // INV-3: normalized(100) === persisted(100) + skipped(0) + ... ✓
    // But wait: persisted = 100, and accepted=80, merged=20.
    // The terminal outcomes from normalization: accepted(80) + merged(20) = 100.
    // INV-3 checks: normalized(100) === persisted(100) + skipped(0) + ...
    // But persisted already includes merged. So we're double-counting merged.
    // Actually, the terminal outcomes are: accepted, merged, skipped, unchanged,
    // removed, expired, reinstated. persisted = accepted + merged.
    // So the sum of terminal outcomes = accepted + merged + skipped + ...
    // = persisted + skipped + ... (since persisted = accepted + merged)
    // This is correct: normalized(100) === persisted(100) + 0 ✓
    expect(metrics.totalUniqueRecords).toBe(100);
  });

  // ─── Scenario 8: Incomplete/missing provenance ───────────────────────
  // A record in the snapshot has no provenance linking back to the provider.

  it('Scenario 8: record with no provenance is orphaned — global count unproven', () => {
    const runs: ProviderRunResult[] = [makeCleanRun(50)];
    const records: CanonicalJobRecord[] = [
      // Valid record attributed to src-a
      makeRecord({ dedupe_key: 'k0' }),
      // Record with no provenance — orphaned, not attributed to any provider
      makeRecord({
        dedupe_key: 'k1',
        listing: { ...makeRecord().listing, source_id: null as unknown as string },
        provenance: [],
      }),
    ];
    // Round 12: The orphan record (k1) has no source attribution.
    // A record with no provenance cannot be proven to belong to any
    // cohort. The global count cannot be proven complete → null.
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('Scenario 8b: record with different provider provenance is not attributed to src-a', () => {
    const runs: ProviderRunResult[] = [makeCleanRun(50)];
    const records: CanonicalJobRecord[] = [
      makeRecord({ dedupe_key: 'k0' }),
      makeRecord({
        dedupe_key: 'k1',
        provenance: [makeProvenanceLink({ source_id: 'other-provider' })],
        listing: { ...makeRecord().listing, source_id: 'other-provider' },
      }),
    ];
    // The record with 'other-provider' provenance is NOT attributed to src-a.
    // src-a's cohort is complete: 1 record (k0) belongs to src-a.
    // The 'other-provider' record would appear under other-provider's metrics,
    // but other-provider has no completed run in the window → incomplete for
    // that provider, not for src-a.
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 9: Fabricated completed-run metadata ───────────────────
  // The run claims completed=true, but the counts are internally
  // inconsistent (fetched=100, validated=100, accepted=100, but
  // rejected=10 with no corresponding fetched records).

  it('Scenario 9: fabricated completed-run with inconsistent counts → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 100, validated: 100, accepted: 100, merged: 0, skipped: 0,
          rejected: 10, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 10,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 100,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // INV-1: fetched(100) !== normalized(100) + rejected(10) = 110
    // The population is over-counted — 10 rejected records have no source.
    const records = Array.from({ length: 100 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Positive control: fully reconciled population → complete ───────

  it('Positive control: fully reconciled population → complete', () => {
    const runs: ProviderRunResult[] = [makeCleanRun(50)];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBe(50);
  });

  it('Positive control: empty population with clean run → complete with 0', () => {
    const runs: ProviderRunResult[] = [makeCleanRun(0)];
    const records: CanonicalJobRecord[] = [];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBe(0);
  });

  it('Positive control: run with skipped records, fully accounted → complete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 100, validated: 90, accepted: 70, merged: 10, skipped: 10,
          rejected: 10, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 10,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 100,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // INV-1: fetched(100) === normalized(90) + rejected(10) = 100 ✓
    // INV-3: normalized(90) === persisted(80) + skipped(10) + 0 = 90 ✓
    // persisted = accepted(70) + merged(10) = 80
    const records = Array.from({ length: 80 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBe(80);
  });
});
