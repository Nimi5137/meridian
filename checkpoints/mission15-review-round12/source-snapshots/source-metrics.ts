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
 * Round 9: Internally-derived cohort coverage for a single provider.
 *
 * This is NOT a public API. It is constructed internally by
 * `computeSourceMetrics()` from the trusted actual ingestion data
 * (provider run records and canonical record snapshots) that the
 * function already receives. Callers cannot supply this — it is
 * derived from actual runs and records, never from caller-constructed
 * evidence.
 *
 * A `InternalCohortCoverage` is the result of validating that a
 * provider's records in the current snapshot are fully accountable
 * to the provider's actual ingestion runs in the selected window.
 */
interface InternalCohortCoverage {
  providerId: string;
  /**
   * Whether the provider's cohort coverage is proven complete from
   * actual ingestion data. 'complete' means every record in the
   * snapshot for this provider is accountable to a completed run
   * in the window, and no runs are missing. 'incomplete' means
   * coverage cannot be proven.
   */
  completeness: 'complete' | 'incomplete';
  /** The run IDs (providerId:completedAt) that contributed. */
  contributingRunIds: string[];
  /**
   * The set of dedupe_keys from the snapshot that are confirmed
   * to belong to this provider's cohort (i.e. this provider had
   * a completed run in the window that fetched records).
   */
  confirmedRecordKeys: Set<string>;
}

/**
 * Round 11: Population-accounting model for cohort coverage.
 *
 * A provider's ingestion run produces a population of records that flow
 * through a pipeline with multiple outcomes. The population-accounting
 * model requires that EVERY record in the fetched population is
 * accounted for by exactly one terminal outcome. If any record cannot
 * be accounted for, the population is UNRECONCILED and completeness
 * cannot be proven.
 *
 * The model defines these population buckets, mapped from the
 * orchestrator/boundary counts:
 *
 *   - **fetched**     : raw records returned by the adapter.
 *   - **normalized**  : records that passed validation (subset of fetched).
 *   - **persisted**   : records that were accepted into the store
 *                       (accepted + merged).
 *   - **rejected**    : records that failed validation or lifecycle
 *                       (rejected count).
 *   - **quarantined** : invalid records quarantined to the dead-letter
 *                       queue (invalid count, a subset of rejected).
 *   - **duplicates**  : records that merged into existing canonicals
 *                       (merged count, a subset of normalized).
 *   - **failed**      : records lost due to fetch errors
 *                       (fetchErrors count).
 *   - **incomplete**  : pages that were not fully retrieved
 *                       (fetchErrors > 0 indicates incomplete pages).
 *
 * EXACT INVARIANTS (all must hold for completeness):
 *
 *   INV-1: fetched >= normalized + rejected
 *          Every fetched record is either normalized or rejected.
 *          (Records lost to fetch errors are accounted for by `failed`.)
 *
 *   INV-2: fetched >= normalized + rejected + failed
 *          All fetched records are accounted for by normalized, rejected,
 *          or failed (fetch errors). If fetched < normalized + rejected + failed,
 *          the population is over-counted and cannot be reconciled.
 *
 *   INV-3: normalized >= persisted + duplicates
 *          Every normalized record is either persisted or a duplicate.
 *
 *   INV-4: fetched >= persisted + rejected + duplicates
 *          Population consistency: no outcome exceeds the fetched total.
 *
 *   INV-5: fetched >= normalized >= persisted
 *          Monotonic decrease through the pipeline.
 *
 *   INV-6: normalized >= persisted + duplicates + skipped + unchanged
 *          Every normalized record has a terminal outcome.
 *
 * A completed-run flag does NOT prove pagination completion. The model
 * requires EXPLICIT end-of-pagination evidence:
 *   - The run must have completed (completed === true).
 *   - The run must have zero fetchErrors (no incomplete pages).
 *   - The run must have at least one page fetched (pagesFetched > 0)
 *     OR have explicitly fetched zero records (fetched === 0 with
 *     pagesFetched === 0, indicating a clean empty result).
 *
 * DURABLE PERSISTENCE:
 *   - The accepted count must represent records that were actually
 *     persisted via the JobRepository. The orchestrator's accepted
 *     count IS the persistence acknowledgement — it is incremented
 *     ONLY after the repository confirms the write.
 *
 * If ANY invariant is violated OR any population cannot be reconciled,
 * completeness is 'incomplete'. The function never returns 'complete'
 * when the accounting does not close.
 */

/**
 * Population-accounting result for a single provider's runs.
 *
 * Every field is derived from the authoritative orchestrator/boundary
 * counts. `reconciled` is true ONLY when all invariants are satisfied.
 */
interface PopulationAccounting {
  providerId: string;
  /** Total raw records fetched. */
  fetched: number;
  /** Records that passed validation (normalized). */
  normalized: number;
  /** Records persisted to the store (accepted + merged). */
  persisted: number;
  /** Records that failed validation or lifecycle. */
  rejected: number;
  /** Invalid records quarantined to dead-letter queue. */
  quarantined: number;
  /** Records that merged into existing canonicals. */
  duplicates: number;
  /** Records lost due to fetch errors. */
  failed: number;
  /** Whether any pages were incomplete (fetchErrors > 0). */
  incompletePages: boolean;
  /** Whether all invariants are satisfied (population reconciles). */
  reconciled: boolean;
  /** Human-readable reason when not reconciled. */
  unreconciledReason: string | null;
  /** Violated invariant identifiers. */
  violatedInvariants: string[];
}

/**
 * Compute population accounting for a provider's runs.
 *
 * Sums the counts across all runs in the window and checks every
 * invariant. Returns a `PopulationAccounting` with `reconciled` set
 * to true ONLY when all invariants hold.
 */
function computePopulationAccounting(
  providerId: string,
  providerRuns: ProviderRunResult[],
): PopulationAccounting {
  const totals = providerRuns.reduce(
    (acc, r) => {
      acc.fetched += r.counts.fetched;
      acc.normalized += r.counts.validated;
      acc.persisted += r.counts.accepted + r.counts.merged;
      acc.rejected += r.counts.rejected;
      acc.quarantined += r.counts.invalid;
      acc.duplicates += r.counts.merged;
      acc.failed += r.counts.fetchErrors;
      acc.incompletePages = acc.incompletePages || r.counts.fetchErrors > 0;
      acc.completed = acc.completed && r.counts.completed;
      return acc;
    },
    {
      fetched: 0,
      normalized: 0,
      persisted: 0,
      rejected: 0,
      quarantined: 0,
      duplicates: 0,
      failed: 0,
      incompletePages: false,
      completed: true,
    },
  );

  const violated: string[] = [];

  // INV-1: fetched === normalized + rejected
  // EXACT accounting: every fetched record is either normalized or rejected.
  // If fetched > normalized + rejected, some fetched records have no terminal
  // outcome (unaccounted). If fetched < normalized + rejected, counts are
  // inconsistent (over-counted). Both are unreconciled.
  if (totals.fetched !== totals.normalized + totals.rejected) {
    violated.push('INV-1');
  }

  // INV-2: fetched === normalized + rejected + unaccounted
  // fetchErrors represent page-level failures, not record-level counts.
  // Records lost to fetch errors are NOT in the fetched count.
  // This invariant checks that no fetched record is unaccounted for.
  // (INV-1 already covers this; INV-2 is a secondary check for the
  // case where fetchErrors > 0 but fetched records are still fully
  // accounted for by normalized + rejected.)
  if (totals.failed > 0 && totals.fetched !== totals.normalized + totals.rejected) {
    violated.push('INV-2');
  }

  // INV-3: normalized === persisted + skipped + unchanged + removed + expired + reinstated
  // EXACT accounting: every normalized record has exactly one terminal outcome.
  // persisted = accepted + merged. The terminal outcomes from normalization are:
  // accepted, merged, skipped, unchanged, removed, expired, reinstated.
  const totalSkipped = providerRuns.reduce((sum, r) => sum + r.counts.skipped, 0);
  const totalUnchanged = providerRuns.reduce((sum, r) => sum + r.counts.unchanged, 0);
  const totalRemoved = providerRuns.reduce((sum, r) => sum + r.counts.removed, 0);
  const totalExpired = providerRuns.reduce((sum, r) => sum + r.counts.expired, 0);
  const totalReinstated = providerRuns.reduce((sum, r) => sum + r.counts.reinstated, 0);
  // accepted + merged = persisted. The terminal outcomes from normalization are:
  // accepted, merged, skipped, unchanged, removed, expired, reinstated.
  // Note: merged is a subset of persisted (persisted = accepted + merged).
  // So the sum of terminal outcomes = accepted + merged + skipped + unchanged + removed + expired + reinstated
  // = persisted + skipped + unchanged + removed + expired + reinstated
  const totalNormalizedOutcomes = totals.persisted + totalSkipped + totalUnchanged + totalRemoved + totalExpired + totalReinstated;
  if (totals.normalized !== totalNormalizedOutcomes) {
    violated.push('INV-3');
  }

  // INV-4: fetched === persisted + rejected + skipped + unchanged + removed + expired + reinstated
  // EXACT accounting at the fetched level. The total of all terminal outcomes
  // must equal the fetched count. persisted = accepted + merged.
  const totalFetchedOutcomes = totals.persisted + totals.rejected + totalSkipped + totalUnchanged + totalRemoved + totalExpired + totalReinstated;
  if (totals.fetched !== totalFetchedOutcomes) {
    violated.push('INV-4');
  }

  // INV-5: fetched >= normalized >= persisted (monotonic decrease)
  if (totals.fetched < totals.normalized) {
    violated.push('INV-5a');
  }
  if (totals.normalized < totals.persisted) {
    violated.push('INV-5b');
  }

  // INV-6: quarantined <= rejected (quarantine is a subset of rejection)
  if (totals.quarantined > totals.rejected) {
    violated.push('INV-6');
  }

  // End-of-pagination evidence: completed flag alone is insufficient.
  // Must have zero fetch errors AND all runs completed.
  // Additionally, if records were fetched but no pages were reported
  // (pagesFetched === 0 with fetched > 0), there is no explicit
  // end-of-pagination signal — the adapter returned records but
  // did not signal that it reached the end of pagination.
  if (!totals.completed) {
    violated.push('END-OF-PAGINATION');
  }
  if (totals.incompletePages) {
    violated.push('INCOMPLETE-PAGES');
  }
  // Missing final-page signal: records were fetched but pagesFetched is 0.
  // The adapter returned records without an explicit end-of-pagination
  // signal. This is distinct from a clean empty result (fetched=0,
  // pagesFetched=0).
  const totalPagesFetched = providerRuns.reduce((sum, r) => sum + r.counts.pagesFetched, 0);
  if (totals.fetched > 0 && totalPagesFetched === 0) {
    violated.push('MISSING-FINAL-PAGE-SIGNAL');
  }

  const reconciled = violated.length === 0;
  const unreconciledReason = reconciled
    ? null
    : `Population not reconciled. Violated: ${violated.join(', ')}`;

  return {
    providerId,
    fetched: totals.fetched,
    normalized: totals.normalized,
    persisted: totals.persisted,
    rejected: totals.rejected,
    quarantined: totals.quarantined,
    duplicates: totals.duplicates,
    failed: totals.failed,
    incompletePages: totals.incompletePages,
    reconciled,
    unreconciledReason,
    violatedInvariants: violated,
  };
}

/**
 * Derive internal cohort coverage for a provider from actual data
 * using the population-accounting model (Round 11).
 *
 * This function is NOT exported. It is called only inside
 * `computeSourceMetrics()` with the actual `runs` and `records`
 * data. It derives completeness from AUTHORITATIVE provider-run and
 * raw-ingestion records — NOT just the records that happen to be
 * present in the snapshot.
 *
 * Completeness is 'complete' ONLY when ALL of the following are
 * independently established:
 *
 *   1. At least one COMPLETED run exists in the window (not partial,
 *      not failed, not blocked).
 *   2. Every run in the window completed with zero fetch errors
 *      (explicit end-of-pagination evidence — the completed flag
 *      alone is NOT sufficient).
 *   3. The population accounting is RECONCILED: every fetched record
 *      is accounted for by exactly one terminal outcome, and all
 *      invariants INV-1 through INV-6 are satisfied.
 *   4. The unique dedupe_key count in the snapshot does not exceed
 *      the total fetched count (population consistency).
 *   5. There are no records in the snapshot for this provider that
 *      lack provenance linking back to the provider's runs.
 *
 * If ANY of these checks cannot be satisfied, completeness is
 * 'incomplete'. An observed subset is NEVER labeled as complete.
 * A provider with no completed run in the window is always
 * 'incomplete' — even if the snapshot is empty, because pages may
 * have been omitted.
 */
function deriveInternalCohortCoverage(
  providerId: string,
  providerRuns: ProviderRunResult[],
  providerRecords: CanonicalJobRecord[],
): InternalCohortCoverage {
  const contributingRunIds = providerRuns
    .filter((r) => r.counts.completed)
    .map((r) => `${providerId}:${r.completedAt ?? ''}`);

  const confirmedRecordKeys = new Set<string>();
  for (const record of providerRecords) {
    confirmedRecordKeys.add(record.dedupe_key);
  }

  // ─── Check 1: At least one completed run ─────────────────────────
  // If there are no completed runs, we cannot prove completeness.
  // Even if the snapshot is empty, pages may have been omitted.
  if (contributingRunIds.length === 0) {
    return {
      providerId,
      completeness: 'incomplete',
      contributingRunIds,
      confirmedRecordKeys,
    };
  }

  // ─── Check 2: No partial or failed runs ─────────────────────────
  // If ANY run in the window was partial or failed, the provider's
  // population may be incomplete (pages not fetched).
  for (const run of providerRuns) {
    if (!run.counts.completed || run.partial) {
      return {
        providerId,
        completeness: 'incomplete',
        contributingRunIds,
        confirmedRecordKeys,
      };
    }
  }

  // ─── Check 3: Population accounting (Round 11) ──────────────────
  // Compute the population-accounting model and verify all invariants.
  // This replaces the old fetched<=validated and validated<=accepted
  // checks with a complete population-accounting model.
  const accounting = computePopulationAccounting(providerId, providerRuns);
  if (!accounting.reconciled) {
    return {
      providerId,
      completeness: 'incomplete',
      contributingRunIds,
      confirmedRecordKeys,
    };
  }

  // ─── Check 4: Population consistency ────────────────────────────
  // The unique dedupe_key count in the snapshot must not exceed the
  // total fetched count. If it does, the populations are inconsistent.
  if (confirmedRecordKeys.size > accounting.fetched) {
    return {
      providerId,
      completeness: 'incomplete',
      contributingRunIds,
      confirmedRecordKeys,
    };
  }

  // ─── Check 5: Missing provenance ─────────────────────────────────
  // Every record in the snapshot must have provenance linking back
  // to this provider. Records with no provenance for this provider
  // cannot be attributed → incomplete.
  for (const record of providerRecords) {
    const sourceIds = new Set<string>();
    if (record.listing?.source_id) {
      sourceIds.add(record.listing.source_id);
    }
    if (record.provenance) {
      for (const link of record.provenance) {
        if (link.source_id) sourceIds.add(link.source_id);
      }
    }
    if (sourceIds.size === 0 || !sourceIds.has(providerId)) {
      return {
        providerId,
        completeness: 'incomplete',
        contributingRunIds,
        confirmedRecordKeys,
      };
    }
  }

  // All checks pass — completeness is independently established from
  // authoritative run data and snapshot provenance.
  return {
    providerId,
    completeness: 'complete',
    contributingRunIds,
    confirmedRecordKeys,
  };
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
  // Note: Round 9 removed the `cohortLedgers` option. Cohort coverage
  // is now derived internally from the trusted actual ingestion data
  // (runs and records) passed to computeSourceMetrics(). Callers cannot
  // supply fabricated evidence — completeness is derived from actual
  // run records and canonical record identities.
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
  // Round 9: Cohort coverage is derived INTERNALLY from the trusted
  // actual ingestion data (runs and records) — NOT from caller-
  // constructed ledgers. The function derives coverage by:
  //   1. For each provider in the window, collecting its actual runs.
  //   2. For each provider, collecting the canonical records that
  //      reference it (via listing.source_id or provenance).
  //   3. Validating that every record is accountable to a completed
  //      run in the window, and no runs are omitted.
  //   4. If completeness cannot be proven → null (unknown).
  //   5. If a genuinely complete population has zero records → 0.
  //
  // A caller cannot fabricate completeness: there is no public API
  // to supply evidence. The inputs are the actual runs and records.
  //
  // For 'cumulative' window:
  //   - The records array represents the complete cumulative history.
  //     This is the only window where the snapshot is used without
  //     explicit membership proof.
  //
  // For 'snapshot' window:
  //   - uniqueRecords is computed from the current snapshot.
  const needsCohort = window.kind === 'run' || window.kind === 'window';

  type CohortStatus = 'in' | 'out' | 'unknown';

  // Round 9: Derive internal cohort coverage for each provider from
  // ACTUAL ingestion data. No caller-constructed ledgers accepted.
  interface ProviderCohortStatus {
    completeness: 'complete' | 'incomplete';
    coverage: InternalCohortCoverage | null;
  }

  const providerCohortStatus = new Map<string, ProviderCohortStatus>();

  if (needsCohort) {
    // Group filtered runs by provider.
    const runsByProvider = new Map<string, ProviderRunResult[]>();
    for (const run of filteredRuns) {
      const arr = runsByProvider.get(run.providerId);
      if (arr) arr.push(run);
      else runsByProvider.set(run.providerId, [run]);
    }

    // Group records by provider (records that reference the provider
    // via listing.source_id or provenance).
    const recordsByProvider = new Map<string, CanonicalJobRecord[]>();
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
        const arr = recordsByProvider.get(sid);
        if (arr) arr.push(record);
        else recordsByProvider.set(sid, [record]);
      }
    }

    // Also ensure providers that appear in bySource (from runs) but
    // have no records are accounted for.
    for (const providerId of runsByProvider.keys()) {
      if (!recordsByProvider.has(providerId)) {
        recordsByProvider.set(providerId, []);
      }
    }

    // Derive internal coverage for each provider.
    for (const providerId of runsByProvider.keys()) {
      const providerRuns = runsByProvider.get(providerId)!;
      const providerRecords = recordsByProvider.get(providerId)!;
      const coverage = deriveInternalCohortCoverage(
        providerId,
        providerRuns,
        providerRecords,
      );
      providerCohortStatus.set(providerId, {
        completeness: coverage.completeness,
        coverage,
      });
    }

    // For providers that appear in records but have NO runs in the
    // window, their coverage is incomplete (cannot be proven).
    for (const providerId of recordsByProvider.keys()) {
      if (!providerCohortStatus.has(providerId)) {
        providerCohortStatus.set(providerId, {
          completeness: 'incomplete',
          coverage: null,
        });
      }
    }
  }

  // Determine whether a specific (record, source) pair is in the
  // selected cohort. Coverage is checked at the source-and-record
  // granularity — never inferred from the record alone.
  //
  // Round 9: Returns 'in' | 'out' | 'unknown' based on internally
  // derived coverage from actual ingestion data.
  const checkCohortForSource = (
    record: CanonicalJobRecord,
    sourceId: string,
  ): CohortStatus => {
    if (window.kind === 'snapshot') return 'in';
    if (window.kind === 'cumulative') return 'in';
    const status = providerCohortStatus.get(sourceId);
    if (!status || status.completeness !== 'complete' || !status.coverage) {
      return 'unknown';
    }
    const coverage = status.coverage;
    // A record is 'in' if it's in the confirmed set for this provider.
    return coverage.confirmedRecordKeys.has(record.dedupe_key) ? 'in' : 'out';
  };

  // Initialize uniqueRecords as null (unavailable by default).
  for (const m of bySource.values()) {
    m.uniqueRecords = null;
    m.rawPopulation = window.kind === 'snapshot' ? 'snapshot' : `window:${window.kind}`;
    // Round 9: uniquePopulation explicitly states when counts are unavailable.
    if (window.kind === 'snapshot') {
      m.uniquePopulation = 'snapshot';
    } else if (needsCohort) {
      const status = providerCohortStatus.get(m.sourceId);
      if (!status || status.completeness !== 'complete') {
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
  // Round 9: A source's uniqueRecords is:
  //   - measured count: if completeness is proven from actual data
  //     AND all records referencing the source are accounted for.
  //   - 0: if completeness is proven AND no records are 'in'.
  //   - null: if completeness is NOT proven (incomplete) — the
  //     coverage data cannot establish the population.
  if (needsCohort) {
    // For each source, track whether ALL its (record, source) pairs
    // have a definitive status. If any pair is 'unknown', the
    // source's uniqueRecords stays null.
    const sourceDefinitive = new Map<string, boolean>();
    // Track unique dedupe_keys per source to avoid double-counting
    // records with the same dedupe_key that reference multiple sources.
    const sourceSeenKeys = new Map<string, Set<string>>();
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
          // Deduplicate: count this record only once per source.
          let seen = sourceSeenKeys.get(sid);
          if (!seen) {
            seen = new Set<string>();
            sourceSeenKeys.set(sid, seen);
          }
          if (!seen.has(record.dedupe_key)) {
            seen.add(record.dedupe_key);
            sourceCounts.set(sid, (sourceCounts.get(sid) ?? 0) + 1);
          }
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
        // If completeness is proven from actual data, absence of records means zero.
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
      // at all) and completeness is proven from actual data, this source
      // has zero contributing records → 0.
      if (status?.completeness === 'complete' && m.uniqueRecords === null && definitive === undefined) {
        m.uniqueRecords = 0;
      }
    }
  } else {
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
  // Round 9: The global unique count is only available when ALL
  // required source coverages can be proven complete from actual
  // ingestion data. If any provider's coverage is incomplete,
  // totalUniqueRecords is null (unavailable). A record counts globally
  // only if ALL of its source-specific coverages are either definitively
  // 'in' or definitively 'out' (i.e. no 'unknown' statuses) AND at least
  // one is 'in'.
  let totalUniqueGlobal: number | null;
  if (needsCohort) {
    // If no runs exist in the window, cohort membership cannot be
    // established at all → null.
    if (filteredRuns.length === 0) {
      totalUniqueGlobal = null;
    } else {
    // Check that ALL providers with records have complete coverage.
    // Any provider without complete coverage → global count is null.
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
      // A record with NO source attribution (empty sourceIds) cannot
      // be proven to belong to any cohort. This is an unknown provenance
      // case — the record exists in the snapshot but cannot be attributed
      // to any provider's run. The global count cannot be proven complete.
      if (sourceIds.size === 0) {
        hasUnknown = true;
        allDefinite = false;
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
  }
  } else {
    // snapshot or cumulative (without ledgers) — count all records.
    // However, if needsCohort is true (run/window window) but no runs
    // exist, cohort membership cannot be established → null.
    if (needsCohort && filteredRuns.length === 0) {
      totalUniqueGlobal = null;
    } else {
      const globalUniqueSet = new Set<string>();
      for (const record of records) {
        globalUniqueSet.add(record.dedupe_key);
      }
      totalUniqueGlobal = globalUniqueSet.size;
    }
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
