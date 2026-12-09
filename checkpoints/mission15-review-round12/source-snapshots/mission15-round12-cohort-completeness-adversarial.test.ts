/**
 * Mission15 Round12 — Cohort Completeness with Authoritative Terminal
 * Accounting: Adversarial Tests
 *
 * Tests the population-accounting model in `deriveInternalCohortCoverage`
 * (source-metrics.ts) against 9 adversarial scenarios that attempt to
 * produce a false "complete" completeness claim.
 *
 * EXACT EQUATIONS (the population-accounting invariants):
 *
 *   INV-1: fetched === normalized + rejected
 *          Every fetched record is either normalized or rejected.
 *
 *   INV-3: normalized === persisted + skipped + unchanged + removed
 *          + expired + reinstated
 *          Every normalized record has exactly one terminal outcome.
 *
 *   INV-4: fetched === persisted + rejected + skipped + unchanged
 *          + removed + expired + reinstated
 *          All terminal outcomes sum to the fetched total.
 *
 *   INV-5: fetched >= normalized >= persisted
 *          Monotonic decrease through the pipeline.
 *
 *   INV-6: quarantined <= rejected
 *          Quarantine is a subset of rejection.
 *
 *   END-OF-PAGINATION: completed === true AND fetchErrors === 0
 *          The completed flag alone is INSUFFICIENT. Explicit
 *          end-of-pagination evidence is required.
 *
 * DURABLE PERSISTENCE:
 *   The accepted count must represent records that were actually
 *   persisted. Local in-memory acceptance is NOT durable persistence
 *   acknowledgment. If the persistence layer fails after normalization,
 *   the population cannot be reconciled.
 *
 * The 9 adversarial scenarios:
 *   1. Missing final-page signal (completed=true, fetchErrors=0, but
 *      pagesFetched=0 with fetched>0 — no explicit pagination evidence)
 *   2. False completion claim (completed=true but counts inconsistent)
 *   3. Page fetched-not-processed (fetched>0 but validated=0)
 *   4. Local-success-no-durable-ack (validated>0 but accepted=0,
 *      merged=0, no terminal outcome)
 *   5. Persistence failure after normalization (normalized>0 but
 *      persisted=0, no other terminal outcomes)
 *   6. Duplicate inflating persisted (merged>validated)
 *   7. Retry after partial persistence (fetchErrors>0 with completed=true)
 *   8. Checkpoint before durable ack (completed=true but counts don't
 *      close — checkpoint would advance before all records are accounted)
 *   9. Missing provenance (record with no source attribution)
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
 * all other counts = 0, completed = true, no fetch errors, pagesFetched = 1.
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

describe('Round12: Cohort Completeness — Authoritative Terminal Accounting (Adversarial)', () => {

  // ─── Scenario 1: Missing final-page signal ────────────────────────
  // A run claims completed=true with fetchErrors=0, but pagesFetched=0
  // while fetched>0. This means there is NO explicit end-of-pagination
  // signal. The adapter returned records but did not signal that it
  // reached the end of pagination. Without pagesFetched>0 (or a clean
  // zero-fetch), completeness cannot be proven.
  //
  // EQUATION: completed=true AND fetchErrors=0 AND pagesFetched=0 AND fetched>0
  //   → INCOMPLETE-PAGES (missing final-page signal)

  it('Scenario 1: missing final-page signal (completed=true, pagesFetched=0, fetched>0) → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 50, accepted: 50, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 0, fetchErrors: 0, retries: 0, recordsFetched: 50,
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

  // ─── Scenario 2: False completion claim ───────────────────────────
  // The run claims completed=true, but the counts are internally
  // inconsistent. fetched=100, validated=100, accepted=100, rejected=10
  // — the rejected records have no source in the fetched population.
  //
  // EQUATION: INV-1: fetched(100) !== normalized(100) + rejected(10) = 110
  //   → INV-1 violated → incomplete

  it('Scenario 2: false completion claim (completed=true but INV-1 violated) → incomplete', () => {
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
    // 10 rejected records have no source in the fetched population.
    const records = Array.from({ length: 100 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 3: Page fetched-not-processed ───────────────────────
  // Records were fetched (fetched=50) but none were validated (validated=0)
  // and none were rejected (rejected=0). The fetched records have no
  // terminal outcome — they were fetched but not processed.
  //
  // EQUATION: INV-1: fetched(50) !== normalized(0) + rejected(0) = 0
  //   → INV-1 violated → incomplete

  it('Scenario 3: page fetched-not-processed (fetched=50, validated=0, rejected=0) → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 0, accepted: 0, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 50,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // INV-1: fetched(50) !== normalized(0) + rejected(0) = 0
    // 50 fetched records have no terminal outcome.
    const records = Array.from({ length: 0 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 4: Local-success-no-durable-ack ─────────────────────
  // Records were fetched and validated (validated=50), but none were
  // accepted or merged or skipped or any other terminal outcome.
  // The records exist in-memory (validated) but were never persisted
  // or otherwise terminated. This is local success without durable
  // persistence acknowledgment.
  //
  // EQUATION: INV-3: normalized(50) !== persisted(0) + skipped(0) + ... = 0
  //   → INV-3 violated → incomplete

  it('Scenario 4: local-success-no-durable-ack (validated=50, no terminal outcomes) → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 50, accepted: 0, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 50,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // INV-1: fetched(50) === normalized(50) + rejected(0) = 50 ✓
    // INV-3: normalized(50) !== persisted(0) + skipped(0) + ... = 0
    // 50 normalized records have no terminal outcome.
    const records = Array.from({ length: 0 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 5: Persistence failure after normalization ──────────
  // Records were fetched and validated (validated=50), but the persistence
  // layer failed. accepted=0, merged=0, skipped=0, all terminal outcomes
  // are 0. The records were normalized but never reached a durable state.
  //
  // EQUATION: INV-3: normalized(50) !== persisted(0) + 0 = 0
  //   → INV-3 violated → incomplete

  it('Scenario 5: persistence failure after normalization (validated=50, accepted=0) → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 50, accepted: 0, merged: 0, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 50,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // Same as Scenario 4: normalized records have no terminal outcome.
    const records = Array.from({ length: 0 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 6: Duplicate inflating persisted ───────────────────
  // merged=60 but validated=50. persisted = accepted(0) + merged(60) = 60.
  // But normalized=50, so persisted(60) > normalized(50). The merged
  // count inflates persisted beyond what was normalized.
  //
  // EQUATION: INV-5b: normalized(50) < persisted(60)
  //   → INV-5b violated → incomplete

  it('Scenario 6: duplicate inflating persisted (merged=60 > validated=50) → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: {
          fetched: 50, validated: 50, accepted: 0, merged: 60, skipped: 0,
          rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
          pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 50,
          completed: true,
          lastFetchError: null,
        },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // INV-5b: normalized(50) < persisted(60) → incomplete
    const records = Array.from({ length: 60 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 7: Retry after partial persistence ─────────────────
  // The run had fetchErrors>0 (partial pagination), but claims
  // completed=true. A retry may have been attempted, but the
  // fetchErrors indicate that pages were not fully retrieved.
  // The completed flag alone does NOT prove pagination completion.
  //
  // EQUATION: fetchErrors(1) > 0 AND completed=true
  //   → INCOMPLETE-PAGES → incomplete

  it('Scenario 7: retry after partial persistence (fetchErrors>0, completed=true) → incomplete', () => {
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
    // fetchErrors(1) > 0 → INCOMPLETE-PAGES → incomplete
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 8: Checkpoint before durable ack ───────────────────
  // The run claims completed=true, but the counts do not close.
  // fetched=100, validated=100, accepted=50, merged=0, rejected=0.
  // 50 normalized records have no terminal outcome. A checkpoint
  // would advance before all records are durably persisted.
  //
  // EQUATION: INV-3: normalized(100) !== persisted(50) + 0 = 50
  //   → INV-3 violated → incomplete

  it('Scenario 8: checkpoint before durable ack (normalized=100, persisted=50) → incomplete', () => {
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
    // INV-1: fetched(100) === normalized(100) + rejected(0) = 100 ✓
    // INV-3: normalized(100) !== persisted(50) + 0 = 50
    // 50 records have no terminal outcome — checkpoint cannot advance.
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Scenario 9: Missing provenance ──────────────────────────────
  // A record exists in the snapshot but has no provenance linking it
  // back to any provider's run. It cannot be attributed to any cohort.
  //
  // EQUATION: record.listing.source_id = null AND provenance = []
  //   → no source attribution → provider's cohort cannot include it

  it('Scenario 9: missing provenance (record with no source attribution) → incomplete for that provider', () => {
    const runs: ProviderRunResult[] = [makeCleanRun(50)];
    const records: CanonicalJobRecord[] = [
      // Valid record attributed to src-a
      makeRecord({ dedupe_key: 'k0' }),
      // Record with no provenance — orphaned
      makeRecord({
        dedupe_key: 'k1',
        listing: { ...makeRecord().listing, source_id: null as unknown as string },
        provenance: [],
      }),
    ];
    // The orphan record (k1) has no source attribution.
    // src-a's cohort includes only k0.
    // The orphan record is not attributed to any provider.
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    // src-a has 1 record in its cohort, but the orphan record
    // has unknown provenance — global count cannot be proven complete.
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

  it('Positive control: valid duplicate scenario (merged=20, accepted=80) → complete', () => {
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
    // INV-1: fetched(100) === normalized(100) + rejected(0) = 100 ✓
    // INV-3: normalized(100) === persisted(100) + 0 = 100 ✓
    // persisted = accepted(80) + merged(20) = 100
    const records = Array.from({ length: 100 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBe(100);
  });
});
