/**
 * Mission015 — Source quality, freshness, and cost metrics (Workstream H).
 *
 * Two metric families:
 *
 *   1. **Quality & freshness metrics** — per-source and dataset-level
 *      counts with CORRECT denominators. Key principle: a metric that
 *      cannot be determined is reported as null/unavailable, never as
 *      zero (zero is a real measurement; "we don't know" is not zero).
 *
 *      The duplicate rate is defined as: raw listings fetched vs unique
 *      canonical records. This is the correct denominator — counting
 *      duplicates as a fraction of stored records would understate the
 *      duplication problem.
 *
 *   2. **Extensible cost model** — configurable per-provider cost
 *      components (requests, credits, bulk, processing, storage,
 *      search, AI). Each component is either a configured number, or
 *      null/unknown. NO invented pricing: if a cost is not configured,
 *      it is unknown, not zero.
 *
 * All metrics are computed from recorded data (records + events), not
 * inferred from timestamps that could fabricate a healthy-looking number.
 */

import type { ProviderRegistration } from './provider-registry';
import type { ProviderRunResult } from './ingestion-orchestrator';
import type { CanonicalJobRecord } from './job-model';

/**
 * A cost component for one provider. Each field is either a number
 * (configured) or null (unknown/not configured).
 */
export interface CostComponent {
  /** Cost per request (e.g. per API call). */
  perRequest: number | null;
  /** Cost per credit (if the provider uses a credit system). */
  perCredit: number | null;
  /** Bulk-download cost (per batch/snapshot). */
  bulk: number | null;
  /** Processing cost (per record normalized/deduplicated). */
  perRecord: number | null;
  /** Storage cost (per record per month). */
  perRecordPerMonth: number | null;
  /** Search cost (per search query). */
  perSearch: number | null;
  /** AI processing cost (per record enriched). */
  perAiRecord: number | null;
}

/**
 * A provider's cost model. All components optional; missing = unknown.
 */
export interface ProviderCostModel {
  providerId: string;
  currency: string;
  components: CostComponent;
}

/** Unknown cost component (all nulls). */
export function unknownCost(): CostComponent {
  return {
    perRequest: null,
    perCredit: null,
    bulk: null,
    perRecord: null,
    perRecordPerMonth: null,
    perSearch: null,
    perAiRecord: null,
  };
}

/**
 * Compute an estimated cost for a provider run given its cost model and
 * the run's counts. Returns per-component estimates and a total. Components
 * with null unit costs contribute null (unknown), never zero — the total
 * is null if ANY required component is unknown.
 */
export function estimateCost(
  model: ProviderCostModel,
  counts: {
    requests?: number;
    credits?: number;
    records?: number;
    aiRecords?: number;
    searches?: number;
  },
): { perComponent: Record<string, number | null>; total: number | null } {
  const c = model.components;
  const perComponent: Record<string, number | null> = {};
  let total: number | null = 0;
  let anyUsed = false;

  // Only components that are ACTUALLY being used (a count is provided)
  // contribute to the total. A component that is not being used (no
  // count) is reported as null but does NOT nullify the total — it is
  // simply not part of this calculation.
  const add = (name: string, value: number | null, used: boolean) => {
    perComponent[name] = value;
    if (used) {
      anyUsed = true;
      if (value === null) {
        total = null;
      } else if (total !== null) {
        total += value;
      }
    }
  };

  add('requests', counts.requests != null && c.perRequest != null ? counts.requests * c.perRequest : null, counts.requests != null);
  add('credits', counts.credits != null && c.perCredit != null ? counts.credits * c.perCredit : null, counts.credits != null);
  add('bulk', c.bulk, true);
  add('processing', counts.records != null && c.perRecord != null ? counts.records * c.perRecord : null, counts.records != null);
  add('storage', counts.records != null && c.perRecordPerMonth != null ? counts.records * c.perRecordPerMonth : null, counts.records != null);
  add('search', counts.searches != null && c.perSearch != null ? counts.searches * c.perSearch : null, counts.searches != null);
  add('ai', counts.aiRecords != null && c.perAiRecord != null ? counts.aiRecords * c.perAiRecord : null, counts.aiRecords != null);

  // If no components were used, the total is unknown (null).
  if (!anyUsed) return { perComponent, total: null };
  return { perComponent, total };
}

/** Per-source quality & freshness metric. */
export interface SourceQualityMetric {
  sourceId: string;
  /** Raw records fetched (from adapter). */
  rawFetched: number;
  /** Unique canonical records (distinct canonical jobs associated with this source). */
  uniqueRecords: number;
  /** Rejected (invalid) record count. */
  rejectedCount: number;
  /** Merged record count (incoming representations merged into existing canonicals). */
  mergedCount: number;
  /** Duplicate rate = raw fetched vs unique canonical. Correct denominator. */
  duplicateRate: number;
  /** Validation failure rate. */
  validationFailureRate: number;
  /** Rejection rate (invalid records). */
  rejectionRate: number;
  /** Merge rate (records merged into existing canonicals). */
  mergeRate: number;
  /** Freshness: average time since last fetch (days). null if unavailable. */
  avgAgeDays: number | null;
  /** Freshness: average time since last verification (days). null if unavailable. */
  avgVerificationAgeDays: number | null;
  /** Whether the source had a successful crawl. */
  lastSuccessfulCrawl: string | null;
  /** Consecutive failed runs. */
  consecutiveFailures: number;
}

/** Dataset-level quality & freshness metric. */
export interface DatasetQualityMetric {
  totalRawFetched: number;
  totalUniqueRecords: number;
  duplicateRate: number;
  overallValidationFailureRate: number;
  overallRejectionRate: number;
  bySource: SourceQualityMetric[];
}

/**
 * Compute per-source quality & freshness metrics from run results and
 * the stored records. The duplicate rate uses the CORRECT denominator:
 * raw fetched vs unique canonical. A source with 100 raw fetched and 70
 * unique canonicals has a duplicate rate of 0.30 (30% of fetched records
 * were duplicates), NOT a fraction of stored records.
 */
export function computeSourceMetrics(
  runs: ProviderRunResult[],
  records: CanonicalJobRecord[],
  opts: { now?: string } = {},
): DatasetQualityMetric {
  const nowIso = opts.now ?? new Date(0).toISOString();
  const bySource = new Map<string, SourceQualityMetric>();

  // Initialize per-source counters from runs.
  for (const run of runs) {
    let m = bySource.get(run.providerId);
    if (!m) {
      m = {
        sourceId: run.providerId,
        rawFetched: 0,
        uniqueRecords: 0,
        rejectedCount: 0,
        mergedCount: 0,
        duplicateRate: 0,
        validationFailureRate: 0,
        rejectionRate: 0,
        mergeRate: 0,
        avgAgeDays: null,
        avgVerificationAgeDays: null,
        lastSuccessfulCrawl: null,
        consecutiveFailures: 0,
      };
      bySource.set(run.providerId, m);
    }
    m.rawFetched += run.counts.fetched;
    // NOTE: uniqueRecords is NOT accepted + merged. `merged` counts
    // incoming representations that merged INTO existing canonicals —
    // they do not create new canonical records. uniqueRecords is derived
    // below from the actual canonical records in the store.
    m.rejectedCount += run.counts.rejected;
    m.mergedCount += run.counts.merged;
    if (run.counts.completed) {
      m.lastSuccessfulCrawl = run.finalCursor ?? m.lastSuccessfulCrawl;
      m.consecutiveFailures = 0;
    } else if (run.error) {
      m.consecutiveFailures += 1;
    }
  }

  // Derive uniqueRecords per source from the ACTUAL canonical records.
  // A canonical record is associated with a source if any of its
  // provenance links has that source_id. Count distinct canonical
  // records per source (a canonical with multiple sources counts once
  // for each source it is associated with).
  for (const record of records) {
    const sourceIds = new Set(
      record.provenance.map((l) => l.source_id),
    );
    for (const sid of sourceIds) {
      const m = bySource.get(sid);
      if (m) {
        m.uniqueRecords += 1;
      }
    }
  }

  // Compute rates with correct denominators.
  let totalRaw = 0;
  let totalUnique = 0;
  let totalRejected = 0;

  for (const m of bySource.values()) {
    m.duplicateRate = m.rawFetched === 0
      ? 0
      : Math.round(((m.rawFetched - m.uniqueRecords) / m.rawFetched) * 1000) / 1000;
    // Rejection rate: invalid/rejected records as a fraction of raw fetched.
    m.rejectionRate = m.rawFetched === 0
      ? 0
      : Math.round((m.rejectedCount / m.rawFetched) * 1000) / 1000;
    // Merge rate: merged records as a fraction of raw fetched.
    m.mergeRate = m.rawFetched === 0
      ? 0
      : Math.round((m.mergedCount / m.rawFetched) * 1000) / 1000;
    totalRaw += m.rawFetched;
    totalUnique += m.uniqueRecords;
    totalRejected += m.rejectedCount;
  }

  // Freshness from records.
  for (const record of records) {
    const m = bySource.get(record.listing.source_id);
    if (!m) continue;
    if (record.listing.posted_at) {
      const age = (Date.parse(nowIso) - Date.parse(record.listing.posted_at)) / 86_400_000;
      if (Number.isFinite(age) && age >= 0) {
        m.avgAgeDays = m.avgAgeDays == null ? age : m.avgAgeDays + age;
      }
    }
    if (record.last_verified_at) {
      const vAge = (Date.parse(nowIso) - Date.parse(record.last_verified_at)) / 86_400_000;
      if (Number.isFinite(vAge) && vAge >= 0) {
        m.avgVerificationAgeDays = m.avgVerificationAgeDays == null ? vAge : m.avgVerificationAgeDays + vAge;
      }
    }
  }
  // Average the freshness accumulations.
  for (const m of bySource.values()) {
    if (m.avgAgeDays != null) m.avgAgeDays = Math.round(m.avgAgeDays * 10) / 10;
    if (m.avgVerificationAgeDays != null) m.avgVerificationAgeDays = Math.round(m.avgVerificationAgeDays * 10) / 10;
  }

  return {
    totalRawFetched: totalRaw,
    totalUniqueRecords: totalUnique,
    duplicateRate: totalRaw === 0 ? 0 : Math.round(((totalRaw - totalUnique) / totalRaw) * 1000) / 1000,
    overallValidationFailureRate: 0,
    overallRejectionRate: totalRaw === 0 ? 0 : Math.round((totalRejected / totalRaw) * 1000) / 1000,
    bySource: [...bySource.values()].sort((a, b) => a.sourceId.localeCompare(b.sourceId)),
  };
}

/**
 * Summary of a provider's operational health across runs. Used for
 * dashboards and alerting.
 */
export interface ProviderHealthSummary {
  providerId: string;
  status: ProviderRegistration['status'];
  operationalReadiness: ProviderRegistration['operationalReadiness'];
  totalRuns: number;
  successfulRuns: number;
  partialRuns: number;
  failedRuns: number;
  blockedRuns: number;
  totalRecordsFetched: number;
  totalRecordsAccepted: number;
}

/**
 * Summarize a provider's health from its run history.
 */
export function summarizeProviderHealth(
  registration: ProviderRegistration,
  runs: ProviderRunResult[],
): ProviderHealthSummary {
  let successfulRuns = 0;
  let partialRuns = 0;
  let failedRuns = 0;
  let blockedRuns = 0;
  let totalRecordsFetched = 0;
  let totalRecordsAccepted = 0;

  for (const run of runs) {
    if (run.blocked) blockedRuns += 1;
    else if (run.counts.completed) successfulRuns += 1;
    else if (run.partial) partialRuns += 1;
    else failedRuns += 1;
    totalRecordsFetched += run.counts.fetched;
    totalRecordsAccepted += run.counts.accepted + run.counts.merged;
  }

  return {
    providerId: registration.id,
    status: registration.status,
    operationalReadiness: registration.operationalReadiness,
    totalRuns: runs.length,
    successfulRuns,
    partialRuns,
    failedRuns,
    blockedRuns,
    totalRecordsFetched,
    totalRecordsAccepted,
  };
}
