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
 * Round 8: Source-specific cohort coverage ledger.
 *
 * A `CohortCoverageLedger` is an explicit, verifiable coverage record
 * for ONE provider's cohort in a selected window. It identifies:
 *   - the exact provider/source (`providerId`),
 *   - the selected run or time window (`window`),
 *   - the relevant record population (`expectedRecordKeys`),
 *   - the completed runs in the window (`completedRunIds`),
 *   - the actual coverage entries (`coverageEntries`).
 *
 * Completeness is NOT asserted by a caller-supplied boolean. Instead,
 * `deriveCohortCompleteness()` DERIVES completeness by checking the
 * ledger's evidence against itself:
 *   - every expected record key must have a coverage entry,
 *   - every coverage entry key must be in the expected population,
 *   - every run ID in coverage entries must be in completedRunIds,
 *   - no duplicate run IDs within a coverage entry,
 *   - run ID providers must match the ledger's providerId,
 *   - if no runs completed, the expected population must be empty.
 *
 * A caller cannot create a valid-looking complete contract by setting
 * a boolean or copying a metadata object — the ledger must contain
 * the actual coverage evidence, and the system verifies it.
 *
 * If the ledger is missing, malformed, or the evidence does not
 * support completeness, the cohort is treated as unknown → null.
 */
export interface CohortCoverageLedger {
  /** The exact provider/source this ledger covers. */
  providerId: string;
  /** The selected run or time window for this coverage. */
  window: MetricWindow;
  /**
   * The relevant record population: all composite keys (built via
   * `sourceCohortKey()`) expected to have coverage entries for this
   * provider in the selected window.
   */
  expectedRecordKeys: Set<string>;
  /**
   * All run IDs (`providerId:completedAt` format) that completed
   * within the selected window for this provider.
   */
  completedRunIds: Set<string>;
  /**
   * Actual coverage: composite key → run IDs that contributed this
   * record to this provider's cohort. A key with an empty array is
   * an explicit "not participating" entry.
   */
  coverageEntries: Map<string, string[]>;
}

/**
 * Derive cohort completeness from a coverage ledger.
 *
 * This function performs BOTH structural validation AND completeness
 * derivation. It checks the ledger's evidence against itself:
 *
 *   1. Ledger is well-formed (providerId, window, sets, map).
 *   2. Every coverage entry key is in expectedRecordKeys.
 *   3. Every expected record key has a coverage entry.
 *   4. Every run ID in coverage entries is in completedRunIds.
 *   5. No duplicate run IDs within any coverage entry.
 *   6. Run ID providers match the ledger's providerId.
 *   7. If completedRunIds is empty, expectedRecordKeys must be empty.
 *
 * Returns `{ isComplete: true, error: null }` only when ALL checks
 * pass. Otherwise returns `{ isComplete: false, error: string }`.
 *
 * This is the verifiable completeness contract: a caller supplies the
 * evidence (expected keys, completed runs, coverage entries), and the
 * system derives whether the evidence supports a complete claim.
 */
export function deriveCohortCompleteness(
  ledger: CohortCoverageLedger,
): { isComplete: boolean; error: string | null } {
  // ── Structural validation ──────────────────────────────────────────
  if (!ledger || typeof ledger !== 'object') {
    return { isComplete: false, error: 'Cohort coverage ledger is not an object' };
  }
  if (typeof ledger.providerId !== 'string' || ledger.providerId.length === 0) {
    return { isComplete: false, error: 'Cohort coverage ledger has no providerId' };
  }
  if (!ledger.window || typeof ledger.window !== 'object' || !ledger.window.kind) {
    return { isComplete: false, error: 'Cohort coverage ledger has invalid window' };
  }
  if (!ledger.expectedRecordKeys || !(ledger.expectedRecordKeys instanceof Set)) {
    return { isComplete: false, error: 'Cohort coverage ledger expectedRecordKeys is not a Set' };
  }
  if (!ledger.completedRunIds || !(ledger.completedRunIds instanceof Set)) {
    return { isComplete: false, error: 'Cohort coverage ledger completedRunIds is not a Set' };
  }
  if (!ledger.coverageEntries || !(ledger.coverageEntries instanceof Map)) {
    return { isComplete: false, error: 'Cohort coverage ledger coverageEntries is not a Map' };
  }

  // ── Evidence checks ─────────────────────────────────────────────────

  // Check 2: every coverage entry key is in expectedRecordKeys.
  for (const key of ledger.coverageEntries.keys()) {
    if (!ledger.expectedRecordKeys.has(key)) {
      return {
        isComplete: false,
        error: `Coverage entry key '${key}' is not in the expected record population`,
      };
    }
  }

  // Check 3: every expected record key has a coverage entry.
  for (const key of ledger.expectedRecordKeys) {
    if (!ledger.coverageEntries.has(key)) {
      return {
        isComplete: false,
        error: `Expected record key '${key}' has no coverage entry`,
      };
    }
  }

  // Check 4, 5, 6: validate run IDs in coverage entries.
  for (const [key, runIds] of ledger.coverageEntries) {
    if (!Array.isArray(runIds)) {
      return {
        isComplete: false,
        error: `Coverage entry for key '${key}' is not an array`,
      };
    }
    const seenRunIds = new Set<string>();
    for (const rid of runIds) {
      if (typeof rid !== 'string' || rid.length === 0) {
        return {
          isComplete: false,
          error: `Coverage entry for key '${key}' has invalid run ID: ${JSON.stringify(rid)}`,
        };
      }
      // Run ID format: 'providerId:completedAt'
      const ridSep = rid.indexOf(':');
      if (ridSep === -1) {
        return {
          isComplete: false,
          error: `Coverage entry run ID '${rid}' for key '${key}' does not contain ':' separator`,
        };
      }
      const ridProvider = rid.substring(0, ridSep);
      if (ridProvider !== ledger.providerId) {
        return {
          isComplete: false,
          error: `Coverage entry run ID provider mismatch: ledger providerId='${ledger.providerId}' but run ID provider='${ridProvider}' (run ID: ${rid}, key: ${key})`,
        };
      }
      // Check for duplicate/ambiguous run IDs.
      if (seenRunIds.has(rid)) {
        return {
          isComplete: false,
          error: `Coverage entry has duplicate run ID '${rid}' for key '${key}'`,
        };
      }
      seenRunIds.add(rid);
      // Check 4: run ID must be in completedRunIds.
      if (!ledger.completedRunIds.has(rid)) {
        return {
          isComplete: false,
          error: `Coverage entry run ID '${rid}' for key '${key}' is not in completedRunIds`,
        };
      }
    }
  }

  // Check 7: if no runs completed, expected population must be empty
  // (no records could have participated without a completed run).
  if (ledger.completedRunIds.size === 0 && ledger.expectedRecordKeys.size > 0) {
    return {
      isComplete: false,
      error: 'No completed runs in the window but expected record population is non-empty',
    };
  }

  // All checks passed — the evidence supports a complete claim.
  return { isComplete: true, error: null };
}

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
   * Round 8: Source-specific cohort coverage ledger.
   *
   * The `cohortLedgers` map is keyed by providerId. Each ledger is an
   * explicit coverage record that identifies the exact provider,
   * selected window, expected record population, completed runs, and
   * actual coverage entries.
   *
   * Completeness is NOT asserted by a caller-supplied boolean. Instead,
   * `deriveCohortCompleteness()` derives completeness by checking the
   * ledger's evidence against itself. A caller cannot create a valid
   * complete contract by setting a boolean — the ledger must contain
   * the actual coverage evidence, and the system verifies it.
   *
   * When NOT provided for 'run' and 'window' windows, unique-record
   * counts and duplicate rates are reported as null (unavailable).
   *
   * For 'cumulative' windows, if the records array represents the
   * complete cumulative history, cohort membership is not required.
   */
  cohortLedgers?: Map<string, CohortCoverageLedger>;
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
  // COHORT COVERAGE LEDGERS (Round 8).
  //
  // Round 8: A current canonical snapshot must NEVER be treated as the
  // unique count for an arbitrary run or time window. More importantly,
  // a canonical record's membership in Provider A's run must NEVER
  // imply membership in Provider B's run merely because B appears in
  // the record's provenance.
  //
  // Cohort coverage is keyed by the COMPOSITE (sourceId, dedupeKey)
  // via `sourceCohortKey()`. A canonical record contributes to a
  // provider's unique count ONLY if that specific provider's
  // representation belongs to the selected run/window.
  //
  // For 'run' and 'window' windows:
  //   - If source-specific cohort ledgers are provided, unique records
  //     are counted ONLY for (record, source) pairs whose coverage
  //     entry includes at least one run in the selected window.
  //   - If ledgers are NOT provided, uniqueRecords and duplicateRate
//     are null (unavailable) — the populations cannot be proven to match.
  //
  // For 'cumulative' window:
  //   - If ledgers are provided, use them.
  //   - If NOT provided, assume the records array represents the complete
  //     cumulative history (all records in the store). This is the only
  //     window where the snapshot can be used without explicit membership.
  //
  // For 'snapshot' window:
  //   - uniqueRecords is computed from the current snapshot (no run
  //     comparison needed). rawFetched is null.
  const cohortLedgers = opts.cohortLedgers;
  const needsCohort = window.kind === 'run' || window.kind === 'window';
  const cohortRunIds = new Set(filteredRuns.map((r) => r.providerId + ':' + (r.completedAt ?? '')));

  // Round 8: Derive completeness for each provider's coverage ledger.
  // Completeness is NOT asserted by a caller-supplied boolean. It is
  // derived by checking the ledger's evidence against itself.
  // Per-provider completeness status:
  //   - 'complete':  the ledger's evidence proves full coverage.
  //   - 'incomplete': the ledger is well-formed but evidence is partial.
  //   - 'invalid':   the ledger is malformed or inconsistent.
  //   - 'missing':   no ledger provided for this provider.
  type CohortStatus = 'in' | 'out' | 'unknown';

  interface ProviderCohortStatus {
    completeness: 'complete' | 'incomplete' | 'invalid' | 'missing';
    ledger: CohortCoverageLedger | null;
  }

  const providerCohortStatus = new Map<string, ProviderCohortStatus>();

  if (needsCohort && cohortLedgers && cohortLedgers.size > 0) {
    for (const [providerId, ledger] of cohortLedgers) {
      // Round 8: The ledger's window MUST match the metrics window.
      // A ledger for a different window type (e.g. 'window' when
      // metrics uses 'run') is rejected as invalid — the coverage
      // evidence does not correspond to the selected window.
      const windowMatch =
        ledger.window.kind === window.kind;
      if (!windowMatch) {
        providerCohortStatus.set(providerId, {
          completeness: 'invalid',
          ledger,
        });
        continue;
      }
      // Round 8: The ledger's completedRunIds MUST be a subset of the
      // actual filtered runs. If the ledger claims a run that was not
      // in the selected window, the ledger is inconsistent → invalid.
      const ledgerRunsSubset = Array.from(ledger.completedRunIds).every(
        (rid) => cohortRunIds.has(rid),
      );
      if (!ledgerRunsSubset) {
        providerCohortStatus.set(providerId, {
          completeness: 'invalid',
          ledger,
        });
        continue;
      }
      // Round 8: The ledger MUST account for ALL filtered runs for this
      // provider. If a completed run is omitted from the ledger, the
      // coverage evidence is incomplete → 'incomplete' (not complete).
      const providerFilteredRunIds = Array.from(cohortRunIds).filter(
        (rid) => rid.startsWith(providerId + ':'),
      );
      const allRunsAccounted = providerFilteredRunIds.every(
        (rid) => ledger.completedRunIds.has(rid),
      );
      if (!allRunsAccounted) {
        providerCohortStatus.set(providerId, {
          completeness: 'incomplete',
          ledger,
        });
        continue;
      }
      const result = deriveCohortCompleteness(ledger);
      if (result.error === null && result.isComplete) {
        providerCohortStatus.set(providerId, { completeness: 'complete', ledger });
      } else {
        providerCohortStatus.set(providerId, {
          completeness: result.error ? 'invalid' : 'incomplete',
          ledger,
        });
      }
    }
  }

  // Determine whether a specific (record, source) pair is in the
  // selected cohort. Coverage is checked at the source-and-record
  // granularity — never inferred from the record alone.
  //
  // Round 8: Returns 'in' | 'out' | 'unknown' to distinguish proven
  // participation, proven non-participation, and unknown coverage.
  const checkCohortForSource = (
    record: CanonicalJobRecord,
    sourceId: string,
  ): CohortStatus => {
    if (window.kind === 'snapshot') return 'in';
    if (window.kind === 'cumulative' && !cohortLedgers) return 'in';
    const status = providerCohortStatus.get(sourceId);
    if (!status || status.completeness !== 'complete' || !status.ledger) {
      return 'unknown';
    }
    const ledger = status.ledger;
    const key = sourceCohortKey(sourceId, record.dedupe_key);
    const runIds = ledger.coverageEntries.get(key);
    if (!runIds) {
      // Entry is absent. Only 'out' if completeness is proven.
      // With a complete ledger, absence from coverageEntries means
      // the record is not in the expected population → not participating.
      // But we still check if the key is in expectedRecordKeys — if it
      // is not, the record wasn't expected, so it's definitively 'out'.
      return 'out';
    }
    const matched = runIds.some((rid) => ledger.completedRunIds.has(rid));
    return matched ? 'in' : 'out';
  };

  // Initialize uniqueRecords as null (unavailable by default).
  for (const m of bySource.values()) {
    m.uniqueRecords = null;
    m.rawPopulation = window.kind === 'snapshot' ? 'snapshot' : `window:${window.kind}`;
    // Round 8: uniquePopulation explicitly states when counts are unavailable.
    if (window.kind === 'snapshot') {
      m.uniquePopulation = 'snapshot';
    } else if (needsCohort) {
      const status = providerCohortStatus.get(m.sourceId);
      if (!status || status.completeness === 'missing') {
        m.uniquePopulation = 'unavailable';
      } else if (status.completeness !== 'complete') {
        m.uniquePopulation = 'unavailable';
      } else {
        m.uniquePopulation = `window:${window.kind}`;
      }
    } else {
      m.uniquePopulation = `window:${window.kind}`;
    }
    const status = providerCohortStatus.get(m.sourceId);
    m.uniqueAvailable = !needsCohort || (status?.completeness === 'complete');
  }

  // ── Count unique records per source (Step 2).
  //
  // Round 8: A source's uniqueRecords is:
  //   - measured count: if all relevant (record, source) pairs have a
  //     definitive 'in' or 'out' status (completeness proven via ledger).
  //   - 0: if completeness is proven AND no records are 'in'.
  //   - null: if any (record, source) pair has 'unknown' status —
  //     the coverage data is partial or ambiguous.
  if (needsCohort && cohortLedgers && cohortLedgers.size > 0) {
    // For each source, track whether ALL its (record, source) pairs
    // have a definitive status. If any pair is 'unknown', the
    // source's uniqueRecords stays null.
    const sourceDefinitive = new Map<string, boolean>();
    const sourceCounts = new Map<string, number>();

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
        const status = checkCohortForSource(record, sid);
        if (status === 'unknown') {
          sourceDefinitive.set(sid, false);
        } else if (status === 'in') {
          sourceDefinitive.set(sid, sourceDefinitive.get(sid) ?? true);
          sourceCounts.set(sid, (sourceCounts.get(sid) ?? 0) + 1);
        }
        // 'out' contributes nothing; if it was previously definitive,
        // it stays definitive.
      }
    }

    // Apply results per source.
    for (const m of bySource.values()) {
      const definitive = sourceDefinitive.get(m.sourceId);
      const status = providerCohortStatus.get(m.sourceId);
      if (definitive === false) {
        // Some (record, source) pair had 'unknown' status.
        // Do NOT convert to zero — stay null.
        m.uniqueRecords = null;
      } else if (definitive === true || sourceDefinitive.has(m.sourceId) === false) {
        // All pairs were definitive (or no records referenced this source).
        // If completeness is proven via ledger, absence of records means zero.
        if (status?.completeness === 'complete') {
          m.uniqueRecords = sourceCounts.get(m.sourceId) ?? 0;
        } else {
          // Completeness NOT proven — if no records matched, we can't
          // prove zero. Stay null.
          m.uniqueRecords = sourceCounts.has(m.sourceId)
            ? sourceCounts.get(m.sourceId)!
            : null;
        }
      }
      // If definitive is undefined (no records referenced this source
      // at all) and completeness is proven via ledger, this source has
      // zero contributing records → 0.
      if (status?.completeness === 'complete' && m.uniqueRecords === null && definitive === undefined) {
        m.uniqueRecords = 0;
      }
    }
  } else if (!needsCohort) {
    // Snapshot or cumulative window without cohort membership:
    // Count all records per source from the snapshot. This is the
    // only case where the snapshot represents the complete population
    // without explicit membership proof.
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
        if (m) {
          m.uniqueRecords = (m.uniqueRecords ?? 0) + 1;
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
  // Round 8: The global unique count is only available when ALL
  // required source coverages can be proven complete via their ledgers.
  // If any provider's ledger is missing, malformed, or incomplete,
  // totalUniqueRecords is null (unavailable). A record counts globally
  // only if ALL of its source-specific coverages are either definitively
  // 'in' or definitively 'out' (i.e. no 'unknown' statuses) AND at least
  // one is 'in'.
  let totalUniqueGlobal: number | null;
  if (needsCohort && (!cohortLedgers || cohortLedgers.size === 0)) {
    totalUniqueGlobal = null;
  } else if (needsCohort) {
    // Check that ALL providers with records have a complete ledger.
    // Any provider without a complete ledger → global count is null.
    const allComplete = [...providerCohortStatus.values()].every(
      (s) => s.completeness === 'complete',
    );
    if (!allComplete) {
      totalUniqueGlobal = null;
    } else {
    const globalUniqueSet = new Set<string>();
    let hasUnknown = false;
    for (const record of records) {
      // A record counts globally if ALL of its source-specific
      // memberships are definitive AND at least one is 'in'.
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
      let allDefinite = true;
      for (const sid of sourceIds) {
        const status = checkCohortForSource(record, sid);
        if (status === 'unknown') {
          allDefinite = false;
          break;
        }
        if (status === 'in') {
          inCohortAny = true;
        }
      }
      if (allDefinite && inCohortAny) {
        globalUniqueSet.add(record.dedupe_key);
      } else if (!allDefinite) {
        hasUnknown = true;
      }
    }
    // If any record had 'unknown' statuses, the global count cannot
    // be proven complete → null.
    totalUniqueGlobal = hasUnknown ? null : globalUniqueSet.size;
  }
  } else {
    // snapshot or cumulative (without ledgers) — count all records.
    const globalUniqueSet = new Set<string>();
    for (const record of records) {
      globalUniqueSet.add(record.dedupe_key);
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
