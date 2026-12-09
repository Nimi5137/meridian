/**
 * Mission15 Round10 — Cohort Completeness Adversarial Tests
 *
 * Verifies that deriveInternalCohortCoverage derives completeness from
 * AUTHORITATIVE provider-run and raw-ingestion records, not just the
 * records that happen to be present in the snapshot.
 *
 * Explicitly tests:
 * - omitted pages and records
 * - partial and failed runs
 * - duplicate records and duplicate keys
 * - missing provenance
 * - incomplete pagination
 * - records that were fetched but never normalized
 * - records that were normalized but not persisted
 * - a provider with no completed run in the requested window
 *
 * Principle: If the system cannot establish the expected source
 * population independently, return incomplete. Never label an
 * observed subset as complete.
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
      pagesFetched: 1, fetchErrors: 0, retries: 0, recordsFetched: 0,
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
      employer_name: 'Example Co', employer_id: null,
      first_discovered_at: '2026-11-21T00:00:00.000Z',
      title_original: 'Senior Engineer', title_normalized: 'senior engineer',
      occupation: null, seniority: 'senior', department: null,
      location: { country: 'DE', region: null, city: 'Berlin', postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'on_site', original: 'Berlin' },
      employment_type: 'full_time', contract_duration: null, working_hours: null,
      compensation: { min: null, max: null, currency: null, period: 'unknown', frequency: null },
      benefits: null, skills: [], required_experience: null, education: null,
      certifications: [], licenses: [], languages: [], other_requirements: null,
      preferred_qualifications: null,
      description_original: 'Description', description_clean: 'Description',
      posted_at: '2026-11-21T00:00:00.000Z', discovered_at: '2026-11-21T00:00:00.000Z',
      last_fetched_at: null, last_verified_at: null, last_changed_at: null,
      next_verification_at: null,
    },
    provenance: [makeProvenanceLink()],
    ...overrides,
  } as unknown as CanonicalJobRecord;
}

describe('Round10: Cohort Completeness — Adversarial', () => {

  // ─── Omitted pages and records ────────────────────────────────────

  it('provider with no completed run in window → incomplete (even if snapshot empty)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({ completed: false, completedAt: null }),
    ];
    const records: CanonicalJobRecord[] = [];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    // No completed run → cannot prove completeness.
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('provider with no runs at all → incomplete', () => {
    const runs: ProviderRunResult[] = [];
    const records: CanonicalJobRecord[] = [makeRecord()];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('empty snapshot with no runs → incomplete (pages may be omitted)', () => {
    const runs: ProviderRunResult[] = [];
    const records: CanonicalJobRecord[] = [];
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'run' },
    });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Partial and failed runs ─────────────────────────────────────

  it('partial run → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 10, validated: 10, accepted: 10 },
        completed: false,
        partial: true,
        completedAt: null,
      }),
    ];
    const records = Array.from({ length: 10 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('failed run (completed=false, no partial) → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 10, validated: 10, accepted: 10 },
        completed: false,
        error: 'timeout',
        completedAt: null,
      }),
    ];
    const records = Array.from({ length: 10 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Duplicate records and duplicate keys ────────────────────────

  it('duplicate records (same dedupe_key) → still complete if counts consistent', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 10, validated: 10, accepted: 10 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // 5 unique dedupe_keys, but 10 records total (duplicates)
    const records: CanonicalJobRecord[] = [
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
      makeRecord({ dedupe_key: 'k3' }),
      makeRecord({ dedupe_key: 'k4' }),
      makeRecord({ dedupe_key: 'k5' }),
      makeRecord({ dedupe_key: 'k1' }),
      makeRecord({ dedupe_key: 'k2' }),
      makeRecord({ dedupe_key: 'k3' }),
      makeRecord({ dedupe_key: 'k4' }),
      makeRecord({ dedupe_key: 'k5' }),
    ];
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    // 5 unique keys <= 10 fetched → complete. Duplicate rate = (10 raw - 5 unique) / 10 raw = 0.5
    expect(metrics.totalUniqueRecords).toBe(5);
    expect(metrics.duplicateRate).toBe(0.5);
  });

  it('more unique keys than fetched → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 3, validated: 3, accepted: 3 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 5 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Missing provenance ──────────────────────────────────────────

  it('record with no provenance → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 1, validated: 1, accepted: 1 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    // Record attributed to a DIFFERENT provider — no attribution to src-a.
    const record = makeRecord({
      listing: { ...makeRecord().listing, source_id: 'src-other' },
      provenance: [],
    });
    const metrics = computeSourceMetrics(runs, [record], { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  it('record with provenance for wrong provider → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 1, validated: 1, accepted: 1 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const record = makeRecord({
      listing: { ...makeRecord().listing, source_id: 'src-a' },
      provenance: [makeProvenanceLink({ source_id: 'src-b' })],
    });
    const metrics = computeSourceMetrics(runs, [record], { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Incomplete pagination (fetch errors) ───────────────────────

  it('fetch errors present → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 10, validated: 10, accepted: 10, fetchErrors: 2 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 10 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Records fetched but never normalized ───────────────────────

  it('fetched > validated → incomplete (records not normalized)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 100, validated: 50, accepted: 50 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Records normalized but not persisted ───────────────────────

  it('validated > accepted → incomplete (records not persisted)', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 100, validated: 100, accepted: 50 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 50 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Provider with no completed run in the window ───────────────

  it('provider with only old runs (outside window) → incomplete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 10, validated: 10, accepted: 10 },
        completed: true,
        completedAt: '2026-11-18T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 10 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, {
      window: { kind: 'window', start: '2026-11-20T00:00:00.000Z', end: '2026-11-22T00:00:00.000Z' },
    });
    expect(metrics.totalUniqueRecords).toBeNull();
  });

  // ─── Positive: fully consistent data → complete ─────────────────

  it('fully consistent data → complete with correct unique count', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 10, validated: 10, accepted: 10 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 10 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'run' } });
    expect(metrics.totalUniqueRecords).toBe(10);
    expect(metrics.duplicateRate).toBe(0);
  });

  it('cumulative window with consistent data → complete', () => {
    const runs: ProviderRunResult[] = [
      makeRun({
        counts: { ...makeRun().counts, fetched: 10, validated: 10, accepted: 10 },
        completed: true,
        completedAt: '2026-11-21T00:00:00.000Z',
      }),
    ];
    const records = Array.from({ length: 10 }, (_, i) => makeRecord({ dedupe_key: `k${i}` }));
    const metrics = computeSourceMetrics(runs, records, { window: { kind: 'cumulative' } });
    expect(metrics.totalUniqueRecords).toBe(10);
  });
});
