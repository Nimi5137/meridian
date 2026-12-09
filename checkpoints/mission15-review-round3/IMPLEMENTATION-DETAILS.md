# Mission015 Round 3 — Implementation Details

## (2) Condition-Fulfilment Mechanism

**File:** `src/lib/jobs/mission15/guardrails.ts`

### New types and functions

- `ConditionFulfilment` — a verifiable record for a single condition on a
  CONDITIONAL grant. Fields: `providerId`, `dimension`, `condition`,
  `activity`, `fulfilledAt`, `expiresAt`, `evidence`.

- `FulfilmentStore` — a collection of fulfilment records keyed by
  `providerId|dimension|condition` (lowercased condition for matching).

- `createFulfilmentStore()` — creates an empty store.

- `recordFulfilment(store, fulfilment)` — records a fulfilment.

- `isConditionFulfilled(store, providerId, dimension, condition, activity, now?)` —
  checks whether a valid (non-expired) fulfilment exists for the exact
  provider, dimension, condition, and activity.

- `areConditionsFulfilled(store, providerId, dimension, conditions, activity, now?)` —
  checks all conditions, returning `{ fulfilled, missing }`.

- `revokeFulfilment(store, providerId, dimension)` — removes all
  fulfilments for a provider+dimension pair.

- `revokeAllFulfilments(store, providerId)` — removes all fulfilments for a
  provider.

### Modified `checkEligibility()`

The function now accepts an optional `fulfilment` store and `fulfilmentActivity`
string (plus optional `now` for expiry checks). When a CONDITIONAL grant is
encountered:

- If a fulfilment store is provided AND the activity matches, each condition
  is checked via `isConditionFulfilled()`.
- If no fulfilment store is provided, conditions are treated as unfulfilled
  (fail closed).
- Conditions that are not fulfilled are added to `unfulfilledConditions`.
- `eligible` is `grantsPermit && unfulfilledConditions.length === 0`.

### Modified `PermissionEnforcer`

- `check(activity, fulfilmentActivity?, now?)` — now checks revocations AND
  grant eligibility AND condition fulfilment.
- `guard(activity, operation, fulfilmentActivity?, now?)` — executes the
  operation ONLY if `decision.eligible` is true (which requires all
  conditions fulfilled). Returns `{ eligible, result, decision }`.

### Modified `applyGuardrail()`

Returns a `GuardrailResult` with a new `code` field:
- `ELIGIBLE` — all ALLOWED, no conditions.
- `CONDITIONAL` — CONDITIONAL grants with all conditions fulfilled.
- `CONDITIONAL_UNFULFILLED` — CONDITIONAL grants with unfulfilled conditions.
- `BLOCKED` — PROHIBITED/UNKNOWN grants or active revocations.

## (3) Full-Description Storage Enforcement

**File:** `src/lib/jobs/mission15/ingestion-boundary.ts`

### New `IngestionBoundaryOptions` fields

- `permissions?: PermissionProfile` — the provider's permission profile.
- `fulfilment?: FulfilmentStore` — condition fulfilment store.

### New method: `canStoreFullDescription()`

Returns `true` ONLY when:
- A permission profile is provided AND
- `full_description_storage` is ALLOWED, OR
- `full_description_storage` is CONDITIONAL and all conditions have valid
  fulfilment records for the 'ingestion' activity.

Fails closed: UNKNOWN, PROHIBITED, missing profile, or missing fulfilment all
return `false`.

### Modified `processOne()`

Before normalization, `canStoreFullDescription()` is checked. If `false`, the
description is set to `null` on the raw record: `raw = { ...raw, description: null }`.
This happens BEFORE `normalizeForMission15()`, so the stripped description
never reaches the canonical record, raw snapshot, quarantine, or dead-letter
queue.

### Orchestrator wiring

`ingestion-orchestrator.ts` now passes `permissions: registration.permissions`
and `fulfilment: fulfilmentStore` to the `IngestionBoundary` constructor.

## (4) Provenance-Aware Display

**File:** `src/lib/jobs/mission15/search-readiness.ts`

### Modified `isLegallyDisplayable()`

New signature: `isLegallyDisplayable(record, permissionBySource, isCommercialUse?, fulfilmentBySource?, fulfilmentActivity?)`.

- Collects ALL contributing source IDs from `record.listing.source_id` AND
  all `record.provenance` links.
- For EACH contributing source:
  - No profile → return false (fail closed).
  - `user_facing_display` PROHIBITED/UNKNOWN → return false.
  - `user_facing_display` CONDITIONAL → check fulfilment per source; if
    unfulfilled → return false.
  - If `isCommercialUse`: same checks for `commercial_use` dimension.
- Returns `true` only if ALL contributing sources pass.

### New helper: `contributingSources(record)`

Returns the set of all source IDs contributing to a record.

### Modified `filterSearchable()` and `searchRecords()`

Both now accept optional `fulfilmentBySource` and `fulfilmentActivity`
parameters, threaded through to `isLegallyDisplayable()`.

### Modified `SearchReadinessBoundary`

Constructor accepts optional `fulfilmentBySource` parameter.

## (5) Partial-Page Checkpoint Safety

**File:** `src/lib/jobs/mission15/ingestion-orchestrator.ts`

### Reordered checkpoint logic

The `page.partial` check now happens BEFORE the checkpoint save:

1. Feed page through `IngestionBoundary.processBatch()`.
2. Check `page.partial`:
   - If partial: set `partial = true`, set error, `break` (do NOT advance
     cursor or save checkpoint).
   - If not partial: advance `cursor = page.nextCursor.value`, set
     `exhausted`, update `processedThisRun`, save checkpoint.

### Cursor contract

- Successful page: advances cursor and saves checkpoint AFTER records
  persisted.
- Partial page: does NOT advance cursor. Next run resumes from last safely
  committed cursor.
- Failed page: does not advance cursor (exception → partial result).
- Retry: resumes from last safely committed cursor.
- `recordsProcessed` is cumulative, consistent with actual records processed.

## (6) Metrics Window Semantics

**File:** `src/lib/jobs/mission15/source-metrics.ts`

### New `MetricWindow` type

```typescript
type MetricWindow =
  | { kind: 'run'; runIndex?: number }
  | { kind: 'window'; start: string; end: string }
  | { kind: 'cumulative' }
  | { kind: 'snapshot' };
```

### New `ComputeSourceMetricsOptions`

```typescript
interface ComputeSourceMetricsOptions {
  window?: MetricWindow;
  now?: string;
}
```

Default window: `{ kind: 'cumulative' }` (all runs).

### Window semantics

- **run**: raw fetched = records from that single run. Unique = current
  snapshot associated with each source.
- **window**: raw fetched = records from runs completed within [start, end].
- **cumulative**: raw fetched = sum across ALL runs.
- **snapshot**: raw fetched is null (not available from snapshot alone).
  Duplicate rate is null (cannot compare raw vs unique).

### Corrections

- `totalRawFetched` is now `number | null` (null for snapshot window).
- `duplicateRate` on `SourceQualityMetric` is `number | null`.
- Duplicate rates are clamped to [0, 1] (never negative, never > 1).
- Freshness accumulated per contributing source (from provenance), not just
  the primary `listing.source_id`.
- `lastSuccessfulCrawl` keeps the LATEST timestamp across runs.
- Rates return null when denominator is 0.

### `filterRunsByWindow()` helper

Filters runs by the specified window before computing metrics.

## (7) Multi-Provider Benchmark Permission Profiles

**File:** `scripts/mission15-benchmark.ts`

### Search permission map

Now builds permission profiles for EVERY provider:
- Single-provider mode: `['benchmark']`.
- Multi-provider mode: `['provider-a', 'provider-b', 'provider-c', 'provider-d', 'provider-e']`.

Each profile has `user_facing_display: ALLOWED` so `isLegallyDisplayable()`
does not fail closed.

### Boundary permissions

The `IngestionBoundary` in the benchmark now receives a permissive profile
with `full_description_storage: ALLOWED` so descriptions are not stripped
during benchmark ingestion.

### Result

Multi-provider search now returns 100 results (was 0 in Round 2).
