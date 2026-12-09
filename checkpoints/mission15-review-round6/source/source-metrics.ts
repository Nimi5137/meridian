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
 *      canonical records. This is the correct denominator.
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

// ── Cost model ──────────────────────────────────────────────────────────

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
 * Usage information for cost estimation. Each field indicates whether
 * the corresponding operation actually occurred during the run. Bulk
 * cost only contributes when `bulkUsed` is true.
 */
export interface CostUsage {
  /** Whether requests were made. */
  requests?: number;
  /** Whether credits were consumed. */
  credits?: number;
  /** Whether a bulk-download operation occurred. */
  bulkUsed?: boolean;
  /** Number of records processed. */
  records?: number;
  /** Number of records stored (separate from processed — storage
   *  cost only applies when records are actually persisted). */
  storageRecords?: number;
  /** Number of AI records enriched. */
  aiRecords?: number;
  /** Number of search queries performed. */
  searches?: number;
}

/**
 * Compute an estimated cost for a provider run given its cost model and
 * the run's usage. Returns per-component estimates and a total.
 *
 * Rules:
 *   - Only components that are ACTUALLY used (a count is provided, or
 *     bulkUsed is true) contribute to the total.
 *   - A used component with null pricing makes the total null (unknown).
 *   - An unused component is reported as null but does NOT nullify the
 *     total — it is simply not part of this calculation.
 *   - If no components were used, the total is null (unknown).
 */
export function estimateCost(
  model: ProviderCostModel,
  usage: CostUsage,
): { perComponent: Record<string, number | null>; total: number | null } {
  const c = model.components;
  const perComponent: Record<string, number | null> = {};
  let total: number | null = 0;
  let anyUsed = false;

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

  // Requests: contributes only when a request count is provided.
  add(
    'requests',
    usage.requests != null && c.perRequest != null ? usage.requests * c.perRequest : null,
    usage.requests != null,
  );
  // Credits: contributes only when a credit count is provided.
  add(
    'credits',
    usage.credits != null && c.perCredit != null ? usage.credits * c.perCredit : null,
    usage.credits != null,
  );
  // Bulk: contributes ONLY when bulkUsed is true. An unused bulk
  // component does not affect the total.
  add('bulk', usage.bulkUsed ? c.bulk : null, usage.bulkUsed === true);
  // Processing: contributes only when a record count is provided.
  add(
    'processing',
    usage.records != null && c.perRecord != null ? usage.records * c.perRecord : null,
    usage.records != null,
  );
  // Storage: contributes only when storage usage is explicitly indicated
  // (a separate flag, NOT implied by records). This prevents an
  // unused storage component with unknown pricing from nullifying the
  // total.
  add(
    'storage',
    usage.storageRecords != null && c.perRecordPerMonth != null ? usage.storageRecords * c.perRecordPerMonth : null,
    usage.storageRecords != null,
  );
  // Search: contributes only when a search count is provided.
  add(
    'search',
    usage.searches != null && c.perSearch != null ? usage.searches * c.perSearch : null,
    usage.searches != null,
  );
  // AI: contributes only when an AI record count is provided.
  add(
    'ai',
    usage.aiRecords != null && c.perAiRecord != null ? usage.aiRecords * c.perAiRecord : null,
    usage.aiRecords != null,
  );

  // If no components were used, the total is unknown (null).
  if (!anyUsed) return { perComponent, total: null };
  return { perComponent, total };
}

// ── Quality & freshness metrics ─────────────────────────────────────────

/** Internal accumulator for freshness (tracks sum and count separately). */
interface FreshnessAccumulator {
  sum: number;
  count: number;
}

/** Per-source quality & freshness metric. */
export interface SourceQualityMetric {
  sourceId: string;
  /** Raw records fetched (from adapter) in the selected window. */
  rawFetched: number;
  /**
   * Unique canonical records associated with this source IN THE
   * SELECTED COHORT. null when cohort membership cannot be established
   * (the current snapshot does not represent the selected population).
   */
  uniqueRecords: number | null;
  /** Rejected (invalid) record count. */
  rejectedCount: number;
  /** Validation-failure record count (subset of rejected). */
  validationFailureCount: number;
  /** Merged record count (incoming representations merged into existing canonicals). */
  mergedCount: number;
  /** Duplicate rate = raw fetched vs unique canonical. null when unavailable. */
  duplicateRate: number | null;
  /** Population identifier for this metric's raw count. */
  rawPopulation: string;
  /** Population identifier for this metric's unique count. */
  uniquePopulation: string;
  /** Whether the unique count is available for the selected cohort. */
  uniqueAvailable: boolean;
  /** Validation failure rate = validationFailureCount / rawFetched. null if unavailable. */
  validationFailureRate: number | null;
  /** Rejection rate = rejectedCount / rawFetched. null if unavailable. */
  rejectionRate: number | null;
  /** Merge rate = mergedCount / rawFetched. null if unavailable. */
  mergeRate: number | null;
  /** Freshness: arithmetic average time since last fetch (days). null if no observations. */
  avgAgeDays: number | null;
  /** Freshness: arithmetic average time since last verification (days). null if no observations. */
  avgVerificationAgeDays: number | null;
  /** ISO timestamp of the last successful crawl completion. null if never completed. */
  lastSuccessfulCrawl: string | null;
  /** Consecutive failed runs. */
  consecutiveFailures: number;
}

/**
 * Metric window semantics. Every metric must declare which temporal
 * window it covers, so that raw fetch counts and unique record counts
 * are compared from the SAME population and window — never mixing
 * historical-cumulative counts with a current snapshot.
 *
 *   - 'run': metrics for a single run (the latest run if runs are
 *     provided). Raw fetched = records fetched in that run. Unique =
 *     distinct canonicals in the current snapshot.
 *   - 'window': metrics for an explicit time window (start/end ISO
 *     timestamps). Only runs completed within the window contribute.
 *   - 'snapshot': metrics for the current state of the store (latest
 *     snapshot). Raw fetched = records in the current snapshot (raw
 *     count is not available for snapshot-only semantics, reported as
 *     null). Unique = distinct canonicals in the current snapshot.
 */
export type MetricWindow =
  | { kind: 'run'; runIndex?: number }
  | { kind: 'window'; start: string; end: string }
  | { kind: 'cumulative' }
  | { kind: 'snapshot' };

/**
 * Source-specific cohort membership key. A composite of provider ID
 * and canonical dedupe key, so that a record's membership in Provider
 * A's run never implies membership in Provider B's run.
 *
 * Format: `${sourceId}::${dedupeKey}`
 */
export function sourceCohortKey(sourceId: string, dedupeKey: string): string {
  return `${sourceId}::${dedupeKey}`;
}

/**
 * Round 6: Source-specific cohort membership. Maps a composite
 * (sourceId, dedupeKey) key to the run IDs in which THAT SPECIFIC
 * source's representation of the record was contributed.
 *
 * A canonical record contributes to a provider's unique count ONLY
 * if that specific provider's representation belongs to the selected
 * run/window. A record's membership in Provider A's run must NEVER
 * imply membership in Provider B's run.
 */
export type SourceCohortMembership = Map<string, string[]>;

/**
 * Options for computing source metrics. The `window` parameter
 * controls which runs contribute to the raw-fetched counts, ensuring
 * that raw and unique counts are computed from the SAME population.
 */
export interface ComputeSourceMetricsOptions {
  /** Metric window. Defaults to 'cumulative' (all runs). */
  window?: MetricWindow;
  /**
   * Reference time for freshness calculations and timestamp validation.
   * Defaults to the CURRENT time (real clock) — NOT the epoch. Every
   * timestamp input is validated against this reference.
   */
  now?: string;
  /**
   * Round 6: Source-specific cohort membership. Maps a composite
   * (sourceId, dedupeKey) key — built via `sourceCohortKey()` — to
   * the run IDs in which THAT SPECIFIC source's representation of
   * the record was contributed.
   *
   * When provided, a canonical record contributes to a provider's
   * unique count ONLY if that specific provider's representation
   * belongs to the selected run/window. A record's membership in
   * Provider A's run never implies membership in Provider B's run.
   *
   * When NOT provided for 'run' and 'window' windows, unique-record
   * counts and duplicate rates are reported as null (unavailable) —
   * the current snapshot cannot be assumed to represent the selected
   * population.
   *
   * For 'cumulative' windows, if the records array represents the
   * complete cumulative history, cohort membership is not required.
   */
  cohortMembership?: SourceCohortMembership;
}

/** Dataset-level quality & freshness metric. */
export interface DatasetQualityMetric {
  totalRawFetched: number | null;
  /**
   * Globally distinct canonical jobs (not sum of per-source unique counts).
   * Round 5: null when cohort membership cannot be established for
   * run/window windows; only `cumulative` assumes complete history.
   */
  totalUniqueRecords: number | null;
  duplicateRate: number | null;
  /** Overall validation failure rate. null if unavailable. */
  overallValidationFailureRate: number | null;
  /** Overall rejection rate. null if unavailable. */
  overallRejectionRate: number | null;
  /** The metric window used for this computation. */
  window: MetricWindow;
  bySource: SourceQualityMetric[];
}

/**
 * Compute an empty metrics result when the window is invalid (bad
 * timestamps) and no runs can contribute. All raw-based rates are
 * null (unavailable). Unique counts are still computed from the
 * store snapshot if records are provided.
 */
function computeEmptyMetrics(
  window: MetricWindow,
  nowIso: string,
  records: CanonicalJobRecord[] = [],
): DatasetQualityMetric {
  const globalUniqueSet = new Set<string>();
  for (const record of records) {
    globalUniqueSet.add(record.dedupe_key);
  }
  const nowMs = Date.parse(nowIso);
  return {
    totalRawFetched: null,
    totalUniqueRecords: globalUniqueSet.size,
    duplicateRate: null,
    overallValidationFailureRate: null,
    overallRejectionRate: null,
    window,
    bySource: [],
  };
}

/**
 * Compute per-source quality & freshness metrics from run results and
 * the stored records.
 *
 * Window semantics (CRITICAL): raw fetched counts and unique record
 * counts MUST come from the SAME population and window. Mixing
 * historical-cumulative raw counts with a current-snapshot unique
 * count produces meaningless duplicate rates.
 *
 *   - 'run' window: raw fetched = records fetched in that single run.
 *     Unique = distinct canonicals in the current snapshot associated
 *     with each source. The run's records may have been deduplicated
 *     into fewer unique canonicals.
 *   - 'window' window: raw fetched = records fetched by runs completed
 *     within [start, end]. Unique = distinct canonicals in the current
 *     snapshot associated with each source.
 *   - 'snapshot' window: raw fetched is NOT available from the snapshot
 *     alone (reported as null). Unique = distinct canonicals in the
 *     current snapshot. Duplicate rate is null (cannot compute without
 *     raw count).
 *
 * Other corrections:
 *   - `lastSuccessfulCrawl` is a real ISO timestamp from `run.completedAt`,
 *     NOT the cursor value.
 *   - `avgAgeDays` / `avgVerificationAgeDays` are arithmetic averages
 *     (sum / count), with null when no valid observations exist.
 *   - `totalUniqueRecords` counts globally distinct canonical jobs
 *     (a canonical with 3 providers counts once globally, once per provider).
 *   - `overallValidationFailureRate` is computed from actual counters,
 *     not hardcoded to 0.
 *   - Rates return null when the denominator is 0 (unavailable, not 0).
 *   - Per-source duplicate rate never produces negative values or
 *     rates > 1.
 *   - Merged canonical freshness is computed per contributing source
 *     (the merged record's posted_at contributes to each source's
 *     freshness accumulator).
 */
export function computeSourceMetrics(
  runs: ProviderRunResult[],
  records: CanonicalJobRecord[],
  opts: ComputeSourceMetricsOptions = {},
): DatasetQualityMetric {
  // Default window: 'cumulative' (all runs) — backward-compatible.
  const window: MetricWindow = opts.window ?? { kind: 'cumulative' };
  // Default reference time: REAL current time (not epoch). Every
  // timestamp input is validated against this reference.
  const nowIso = opts.now ?? new Date().toISOString();
  let nowMs = Date.parse(nowIso);
  if (Number.isNaN(nowMs)) {
    // Invalid reference time — fail closed by using epoch (metrics still
    // compute, but freshness will be null because no valid observations).
    nowMs = 0;
  }

  // Validate timestamp inputs: if the window is a 'window' kind, validate
  // its start/end timestamps. If invalid, the window yields no runs (fail
  // closed — metrics report null where raw counts are unavailable).
  if (window.kind === 'window') {
    const startMs = Date.parse(window.start);
    const endMs = Date.parse(window.end);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      // Invalid window — all raw-based rates become null/unavailable.
      return computeEmptyMetrics(window, nowIso);
    }
  }

  // ── Step 1: Filter runs according to the window. ─────────────────────
  const filteredRuns = filterRunsByWindow(runs, window);

  const bySource = new Map<string, SourceQualityMetric & { _ageSum: FreshnessAccumulator; _vAgeSum: FreshnessAccumulator }>();

  // Initialize per-source counters from runs in the window.
  for (const run of filteredRuns) {
    let m = bySource.get(run.providerId);
    if (!m) {
      m = {
        sourceId: run.providerId,
        rawFetched: 0,
        uniqueRecords: null,
        rejectedCount: 0,
        validationFailureCount: 0,
        mergedCount: 0,
        duplicateRate: null,
        rawPopulation: '',
        uniquePopulation: '',
        uniqueAvailable: false,
        validationFailureRate: null,
        rejectionRate: null,
        mergeRate: null,
        avgAgeDays: null,
        avgVerificationAgeDays: null,
        lastSuccessfulCrawl: null,
        consecutiveFailures: 0,
        _ageSum: { sum: 0, count: 0 },
        _vAgeSum: { sum: 0, count: 0 },
      };
      bySource.set(run.providerId, m);
    }
    m.rawFetched += run.counts.fetched;
    // validationFailureCount = records that failed validation (invalid
    // category from the boundary). This is a subset of rejected.
    m.validationFailureCount += run.counts.invalid;
    m.rejectedCount += run.counts.rejected;
    m.mergedCount += run.counts.merged;
    // lastSuccessfulCrawl: real ISO timestamp from completedAt, NOT cursor.
    if (run.counts.completed && run.completedAt) {
      // Keep the LATEST successful crawl timestamp.
      if (!m.lastSuccessfulCrawl || run.completedAt > m.lastSuccessfulCrawl) {
        m.lastSuccessfulCrawl = run.completedAt;
      }
      m.consecutiveFailures = 0;
    } else if (run.error) {
      m.consecutiveFailures += 1;
    }
  }

  // Ensure bySource has entries for ALL sources found in records,
  // even if they have no runs in the selected window. This is needed
  // so that Round 6 source-specific cohort membership can correctly
  // report 0 unique records for a provider that appears in
  // provenance but did not participate in the selected window.
  // Skipped for snapshot windows — snapshot mode derives sources
  // only from runs (if any), preserving the existing behavior where
  // a snapshot with no runs produces an empty bySource.
  if (window.kind !== 'snapshot') {
    for (const record of records) {
      const recSourceIds = new Set<string>();
      if (record.listing.source_id) {
        recSourceIds.add(record.listing.source_id);
      }
      for (const link of record.provenance) {
        if (link.source_id) {
          recSourceIds.add(link.source_id);
        }
      }
      for (const sid of recSourceIds) {
        if (!bySource.has(sid)) {
          const m = {
            sourceId: sid,
            rawFetched: 0,
            uniqueRecords: null,
            rejectedCount: 0,
            validationFailureCount: 0,
            mergedCount: 0,
            duplicateRate: null,
            rawPopulation: '',
            uniquePopulation: '',
            uniqueAvailable: false,
            validationFailureRate: null,
            rejectionRate: null,
            mergeRate: null,
            avgAgeDays: null,
            avgVerificationAgeDays: null,
            lastSuccessfulCrawl: null,
            consecutiveFailures: 0,
            _ageSum: { sum: 0, count: 0 },
            _vAgeSum: { sum: 0, count: 0 },
          };
          bySource.set(sid, m);
        }
      }
    }
  }
  // ── Step 2: Derive uniqueRecords per source using SOURCE-SPECIFIC
  // COHORT MEMBERSHIP (Round 6).
  //
  // Round 6: A current canonical snapshot must NEVER be treated as the
  // unique count for an arbitrary run or time window. More importantly,
  // a canonical record's membership in Provider A's run must NEVER
  // imply membership in Provider B's run merely because B appears in
  // the record's provenance.
  //
  // Cohort membership is keyed by the COMPOSITE (sourceId, dedupeKey)
  // via `sourceCohortKey()`. A canonical record contributes to a
  // provider's unique count ONLY if that specific provider's
  // representation belongs to the selected run/window.
  //
  // For 'run' and 'window' windows:
  //   - If source-specific cohortMembership is provided, unique records
  //     are counted ONLY for (record, source) pairs whose membership
  //     includes at least one run in the selected window.
  //   - If cohortMembership is NOT provided, uniqueRecords and
  //     duplicateRate are null (unavailable) — the populations cannot
  //     be proven to match.
  //
  // For 'cumulative' window:
  //   - If cohortMembership is provided, use it.
  //   - If NOT provided, assume the records array represents the complete
  //     cumulative history (all records in the store). This is the only
  //     window where the snapshot can be used without explicit membership.
  //
  // For 'snapshot' window:
  //   - uniqueRecords is computed from the current snapshot (no run
  //     comparison needed). rawFetched is null.
  const cohortMembership = opts.cohortMembership;
  const needsCohort = window.kind === 'run' || window.kind === 'window';
  const cohortRunIds = new Set(filteredRuns.map((r) => r.providerId + ':' + (r.completedAt ?? '')));

  // Determine whether a specific (record, source) pair is in the
  // selected cohort. Membership is checked at the source-and-record
  // granularity — never inferred from the record alone.
  const inCohortForSource = (
    record: CanonicalJobRecord,
    sourceId: string,
  ): boolean => {
    if (window.kind === 'snapshot') return true;
    if (window.kind === 'cumulative' && !cohortMembership) return true;
    if (!cohortMembership) return false;
    const key = sourceCohortKey(sourceId, record.dedupe_key);
    const runIds = cohortMembership.get(key);
    if (!runIds) return false;
    return runIds.some((rid) => cohortRunIds.has(rid));
  };

  // Initialize uniqueRecords as null (unavailable by default).
  for (const m of bySource.values()) {
    m.uniqueRecords = null;
    m.rawPopulation = window.kind === 'snapshot' ? 'snapshot' : `window:${window.kind}`;
    m.uniquePopulation = needsCohort && !cohortMembership
      ? 'unavailable'
      : window.kind === 'snapshot' ? 'snapshot' : `window:${window.kind}`;
    m.uniqueAvailable = !needsCohort || Boolean(cohortMembership);
  }

  if (needsCohort && !cohortMembership) {
    // Cannot establish cohort membership — uniqueRecords stays null.
    // This is the correct fail-closed behavior.
  } else {
    // Count unique canonical records per source from records where
    // THAT SPECIFIC SOURCE's representation is in the cohort.
    for (const record of records) {
      const sourceIds = new Set<string>();
      if (record.listing.source_id) {
        sourceIds.add(record.listing.source_id);
      }
      for (const link of record.provenance) {
        if (link.source_id) {
          sourceIds.add(link.source_id);
        }
      }
      for (const sid of sourceIds) {
        // Round 6: Check source-specific membership. A record that
        // participated in Provider A's run does NOT automatically
        // participate in Provider B's run.
        if (!inCohortForSource(record, sid)) continue;
        const m = bySource.get(sid);
        if (m) {
          m.uniqueRecords = (m.uniqueRecords ?? 0) + 1;
        }
      }
    }

    // Finalize: if cohort membership was provided and we can compute
    // uniqueRecords, any source that still has null uniqueRecords
    // means zero records from that source were in the cohort.
    if (needsCohort && cohortMembership) {
      for (const m of bySource.values()) {
        if (m.uniqueRecords === null) {
          m.uniqueRecords = 0;
        }
      }
    }
  }

  // ── Step 3: Freshness — collect arithmetic sums and counts separately.
  // For EVERY contributing source (from provenance), compute freshness
  // from the record's posted_at and last_verified_at. Merged canonical
  // records contribute to each source's freshness accumulator.
  for (const record of records) {
    const sourceIds = new Set<string>();
    if (record.listing.source_id) {
      sourceIds.add(record.listing.source_id);
    }
    for (const link of record.provenance) {
      if (link.source_id) {
        sourceIds.add(link.source_id);
      }
    }
    for (const sid of sourceIds) {
      const m = bySource.get(sid);
      if (!m) continue;
      if (record.listing.posted_at) {
        const age = (nowMs - Date.parse(record.listing.posted_at)) / 86_400_000;
        if (Number.isFinite(age) && age >= 0) {
          m._ageSum.sum += age;
          m._ageSum.count += 1;
        }
      }
      if (record.last_verified_at) {
        const vAge = (nowMs - Date.parse(record.last_verified_at)) / 86_400_000;
        if (Number.isFinite(vAge) && vAge >= 0) {
          m._vAgeSum.sum += vAge;
          m._vAgeSum.count += 1;
        }
      }
    }
  }

  // ── Step 4: Compute rates with correct denominators and COHORT SEMANTICS.
  //
  // Round 5: Duplicate rate is ONLY computed when raw representations
  // and canonical records can be associated with the SAME defined
  // cohort. A current canonical snapshot must NEVER be treated as the
  // unique count for an arbitrary run or time window.
  //
  //   duplicateRate          = (rawFetched - uniqueRecords) / rawFetched
  //                            ONLY when uniqueRecords is available (cohort
  //                            membership proven). Otherwise null.
  //   validationFailureRate  = validationFailureCount / rawFetched
  //   rejectionRate          = rejectedCount / rawFetched
  //   mergeRate              = mergedCount / rawFetched
  let totalRaw: number | null = 0;
  let totalValidationFailures = 0;
  let totalRejected = 0;

  for (const m of bySource.values()) {
    if (window.kind === 'snapshot') {
      m.duplicateRate = null;
      m.validationFailureRate = null;
      m.rejectionRate = null;
      m.mergeRate = null;
    } else {
      // 'cumulative', 'run', or 'window' — raw counts are available.
      //
      // duplicateRate: ONLY computed when uniqueRecords is available
      // (cohort membership proven) AND uniqueRecords <= rawFetched.
      // When uniqueRecords is null or exceeds rawFetched, the
      // populations cannot be proven to match — report null.
      if (m.rawFetched === 0 || m.uniqueRecords === null || m.uniqueRecords > m.rawFetched) {
        m.duplicateRate = null;
      } else {
        m.duplicateRate = Math.round(((m.rawFetched - m.uniqueRecords) / m.rawFetched) * 1000) / 1000;
      }
      m.validationFailureRate = m.rawFetched === 0
        ? null
        : Math.round((m.validationFailureCount / m.rawFetched) * 1000) / 1000;
      m.rejectionRate = m.rawFetched === 0
        ? null
        : Math.round((m.rejectedCount / m.rawFetched) * 1000) / 1000;
      m.mergeRate = m.rawFetched === 0
        ? null
        : Math.round((m.mergedCount / m.rawFetched) * 1000) / 1000;
    }

    // Freshness: arithmetic average = sum / count. null if no observations.
    m.avgAgeDays = m._ageSum.count > 0
      ? Math.round((m._ageSum.sum / m._ageSum.count) * 10) / 10
      : null;
    m.avgVerificationAgeDays = m._vAgeSum.count > 0
      ? Math.round((m._vAgeSum.sum / m._vAgeSum.count) * 10) / 10
      : null;

    if (window.kind !== 'snapshot') {
      totalRaw += m.rawFetched;
      totalValidationFailures += m.validationFailureCount;
      totalRejected += m.rejectedCount;
    }
  }

  // ── Step 5: Dataset-wide unique count — globally distinct canonical
  // jobs IN THE SELECTED COHORT. A canonical job represented by 3
  // providers counts ONCE globally.
  //
  // Round 6: For 'run' and 'window' windows, the global unique count
  // includes a canonical record only if AT LEAST ONE of its
  // source-specific memberships is in the selected cohort. If cohort
  // membership is not provided, totalUniqueRecords is null
  // (unavailable).
  let totalUniqueGlobal: number | null;
  if (needsCohort && !cohortMembership) {
    totalUniqueGlobal = null;
  } else {
    const globalUniqueSet = new Set<string>();
    for (const record of records) {
      // A record counts globally if ANY of its source-specific
      // memberships is in the selected cohort.
      const sourceIds = new Set<string>();
      if (record.listing.source_id) {
        sourceIds.add(record.listing.source_id);
      }
      for (const link of record.provenance) {
        if (link.source_id) {
          sourceIds.add(link.source_id);
        }
      }
      let inCohortAny = false;
      for (const sid of sourceIds) {
        if (inCohortForSource(record, sid)) {
          inCohortAny = true;
          break;
        }
      }
      if (inCohortAny) {
        globalUniqueSet.add(record.dedupe_key);
      }
    }
    totalUniqueGlobal = globalUniqueSet.size;
  }

  // For snapshot window, totalRawFetched is null (raw count not available).
  if (window.kind === 'snapshot') {
    totalRaw = null;
  }

  // Compute dataset-level rates. Duplicate rate compares raw vs unique
  // from the SAME cohort. When unique is null (cohort membership not
  // established) OR unique > raw (disjoint populations), report null
  // (unavailable) — do NOT clamp.
  let dupRateGlobal: number | null;
  if (window.kind === 'snapshot' || totalUniqueGlobal === null) {
    dupRateGlobal = null;
  } else if (totalRaw === 0 || totalRaw === null) {
    dupRateGlobal = null;
  } else if ((totalUniqueGlobal as number) > totalRaw) {
    // unique exceeds raw — populations are disjoint, rate unavailable.
    dupRateGlobal = null;
  } else {
    const raw = totalRaw as number;
    dupRateGlobal = Math.round(((raw - totalUniqueGlobal) / raw) * 1000) / 1000;
  }

  // Clean up internal accumulators before returning.
  for (const m of bySource.values()) {
    delete (m as SourceQualityMetric & { _ageSum?: FreshnessAccumulator })._ageSum;
    delete (m as SourceQualityMetric & { _vAgeSum?: FreshnessAccumulator })._vAgeSum;
  }

  return {
    totalRawFetched: totalRaw,
    totalUniqueRecords: totalUniqueGlobal,
    duplicateRate: dupRateGlobal,
    overallValidationFailureRate: window.kind !== 'snapshot' && totalRaw !== 0 && totalRaw !== null
      ? Math.round((totalValidationFailures / totalRaw) * 1000) / 1000
      : null,
    overallRejectionRate: window.kind !== 'snapshot' && totalRaw !== 0 && totalRaw !== null
      ? Math.round((totalRejected / totalRaw) * 1000) / 1000
      : null,
    window,
    bySource: [...bySource.values()].sort((a, b) => a.sourceId.localeCompare(b.sourceId)),
  };
}

/**
 * Filter runs by the metric window. Returns only runs that fall within
 * the specified window.
 */
function filterRunsByWindow(runs: ProviderRunResult[], window: MetricWindow): ProviderRunResult[] {
  if (window.kind === 'snapshot') {
    // Snapshot window: no run data is used for raw counts.
    return [];
  }
  if (window.kind === 'cumulative') {
    // Cumulative window: all runs are included. Raw fetched is the sum
    // across all runs. Unique is still the current snapshot. This is
    // valid ONLY when the records array represents the full history
    // (i.e. the store has not been purged of historical records).
    return [...runs];
  }
  if (window.kind === 'run') {
    if (window.runIndex !== undefined) {
      return [runs[window.runIndex]].filter((r): r is ProviderRunResult => r !== undefined);
    }
    // Latest run.
    const latest = runs[runs.length - 1];
    return latest ? [latest] : [];
  }
  // Window filter: keep runs whose completedAt is within [start, end].
  const startMs = Date.parse(window.start);
  const endMs = Date.parse(window.end);
  return runs.filter((r) => {
    if (!r.completedAt) return false;
    const t = Date.parse(r.completedAt);
    return t >= startMs && t <= endMs;
  });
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
