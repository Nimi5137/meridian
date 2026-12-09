# Mission015 Review Round 2 — Implementation Details

**Date:** 2026-12-07

## 1. Orchestrator Cumulative Accounting

### Problem
`Object.assign(counts, boundaryResult.counts)` overwrote cumulative counters on
every page. After processing 3 pages, only the last page's counts were visible.

### Solution
Added `accumBoundaryCounts(target, source)` function that adds each counter:
```
target.fetched += source.fetched;
target.validated += source.validated;
// ... (all 11 counters)
```

### recordsProcessed Fix
- Added `processedThisRun` accumulator (reset to 0 at start of each `runProvider` call).
- After each successfully processed page: `processedThisRun += page.records.length`.
- Checkpoint: `recordsProcessed = (checkpoint?.recordsProcessed ?? 0) + processedThisRun`.
- Failed/partial pages: the loop breaks before saving the checkpoint, so the
  checkpoint retains the last successfully processed page's cumulative count.
- Retry: the store is idempotent (upsert by dedupe_key), so re-fetching the same
  records does not create duplicate canonicals.

## 2. completedAt Timestamp

Added `completedAt: string | null` to `ProviderRunResult`:
- `null` for blocked, disabled, unhealthy, cancelled, and errored runs.
- Real ISO timestamp (`new Date().toISOString()`) for successful completions only.
- This enables `lastSuccessfulCrawl` to be a real timestamp, not a cursor string.

## 3. Permission Enforcement

### PermissionEnforcer
```typescript
class PermissionEnforcer {
  constructor(profile, revocation = createRevocationState())
  check(activity): EligibilityDecision  // checks grants + revocations
  guard(activity, operation): { eligible, result, decision }  // runs or skips
}
```

### Revocation
- `createRevocationState()` creates an empty revocation set.
- `revokeDimension(state, dim)` adds a dimension to the revoked set.
- `reinstateDimension(state, dim)` removes a dimension from the revoked set.
- Revocation is checked INDEPENDENTLY of grants: a dimension that is ALLOWED but
  currently revoked blocks the activity.

### Orchestrator Guardrail
The orchestrator now checks:
1. `ACTIVITY_PRESETS.fetch` (automated_access)
2. `ACTIVITY_PRESETS.storeMetadata` (metadata_storage)
3. `ACTIVITY_PRESETS.commercialUse` (commercial_use)
4. `ACTIVITY_PRESETS.storeDescriptions` (full_description_storage) — ONLY when
   `registration.capabilities.storage.canStoreFullDescription` is true.

This ensures the orchestrator does not:
- Run commercial-product ingestion without `commercial_use`.
- Persist full descriptions without `full_description_storage` (when the provider
  capability indicates it can store full descriptions).

### Search/Display
- `isLegallyDisplayable(record, perms, isCommercialUse)` checks:
  - `user_facing_display` (always)
  - `commercial_use` (only when `isCommercialUse = true`)
- `filterSearchable` and `searchRecords` accept `isCommercialUse` parameter.
- `SearchReadinessBoundary` accepts `isCommercialUse` in its constructor.

### Check Functions
Each of the remaining dimensions has a dedicated check function that fails closed:
- `canDeepLink(record, perms)` — checks `deep_linking`
- `canFacilitateApplication(record, perms)` — checks `application_facilitation`
- `canAiProcess(record, perms)` — checks `ai_processing`
- `canDeriveData(record, perms)` — checks `derived_data`
- `canRedistribute(record, perms)` — checks `redistribution`

All check functions return `false` when the profile is missing (fail closed).

## 4. Source Metrics Corrections

### Freshness
- `FreshnessAccumulator` tracks `{ sum, count }` separately per source.
- `avgAgeDays = sum / count` (arithmetic average).
- `avgVerificationAgeDays = sum / count` (arithmetic average).
- Both return `null` when `count === 0` (no valid observations).
- Invalid observations (non-finite, negative age) are skipped without incrementing count.

### lastSuccessfulCrawl
- Reads `run.completedAt` (real ISO timestamp).
- Set to `null` when the run did not complete successfully.
- Cursor (`run.finalCursor`) is preserved separately and NOT used as a timestamp.

### Global Unique Count
- `totalUniqueRecords` counts distinct `dedupe_key` values across ALL records.
- A canonical with 3 providers counts ONCE globally.
- Per-source `uniqueRecords` counts distinct canonicals associated with that source
  (a canonical with 2 providers counts once for each provider).

### Validation & Rejection Rates
- `validationFailureRate = validationFailureCount / rawFetched`
  - `validationFailureCount` = sum of `run.counts.invalid` (records that failed validation).
- `rejectionRate = rejectedCount / rawFetched`
  - `rejectedCount` = sum of `run.counts.rejected` (all rejected records).
- Both return `null` when `rawFetched === 0` (unavailable, not zero).
- `overallValidationFailureRate` and `overallRejectionRate` are dataset-level aggregates.

## 5. Cost Estimation

### CostUsage
```typescript
interface CostUsage {
  requests?: number;        // number of requests made
  credits?: number;         // number of credits consumed
  bulkUsed?: boolean;       // whether a bulk-download operation occurred
  records?: number;         // number of records processed
  storageRecords?: number;  // number of records stored (separate from processed)
  aiRecords?: number;       // number of AI records enriched
  searches?: number;        // number of search queries performed
}
```

### Rules
1. Only components that are ACTUALLY used (a count is provided, or `bulkUsed` is true)
   contribute to the total.
2. A used component with `null` pricing makes the total `null` (unknown).
3. An unused component is reported as `null` in `perComponent` but does NOT nullify
   the total.
4. If no components were used, the total is `null` (unknown).
5. Storage is a separate flag (`storageRecords`), not implied by `records`.

## 6. Multi-Provider Benchmark

### Provider Identity
- 5 independent providers: `provider-a`, `provider-b`, `provider-c`, `provider-d`, `provider-e`.
- Provider ID is assigned per-record, independent of employer.
- Each record has provider-specific `sourceJobId`, `canonicalUrl`, and `originalUrl`.

### Duplicate Generation
- 60% chance: cross-provider duplicate (pick existing canonical, assign different provider).
- 20% chance: same-provider duplicate (pick existing canonical, assign same provider, different source_job_id).
- 20% chance: new canonical (new employer/title/location combination).

### Multi-Provider Statistics
- `providerCount`: number of distinct providers.
- `rawPerProvider`: raw representations per provider.
- `distinctSourceReps`: distinct source_id + source_job_id pairs.
- `totalProvenanceLinks`: sum of provenance links across all canonical records.
- `multiProviderCanonicals`: canonicals with >1 distinct provider.
- `singleProviderCanonicals`: canonicals with exactly 1 provider.
- `crossProviderDuplicates`: same as `multiProviderCanonicals`.
- `sameProviderDuplicates`: canonicals where the same provider reported it multiple times.

### Grouping
Records are grouped by `(providerId, employer)` for batch processing, so `meta.source`
and `meta.company` are correct per record group.
