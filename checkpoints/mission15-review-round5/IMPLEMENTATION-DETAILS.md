# Mission015 Round 5 — Implementation Details

## Defect #1: Conditional Grants with Zero Conditions

### `validateConditions(conditions: string[] | null | undefined): string[]`

Validates the conditions array of a CONDITIONAL grant. Returns a list of error strings; empty array means valid.

Checks performed:
1. `null`/`undefined` → "conditions array is missing"
2. Not an array → "conditions must be an array"
3. Empty array → "conditions array is empty — CONDITIONAL grant must have at least one condition"
4. Non-string entries → "condition at index {i} is not a string"
5. Whitespace-only entries → "condition at index {i} is empty or whitespace-only"
6. Duplicate entries (case-insensitive) → "duplicate condition: \"{trimmed}\""

### `areConditionsFulfilled(store, providerId, dimension, conditions, activity, now)`

Rewritten to return `{ fulfilled: boolean; missing: string[]; errors: string[] }`.

- Validates conditions FIRST. If invalid → `{ fulfilled: false, missing: conditions ?? [], errors }`.
- If valid, checks each condition against the fulfilment store.
- Returns `{ fulfilled: missing.length === 0, missing, errors }`.

Signature changed: `conditions: string[] | null` (accepts null for type compatibility).

### `checkEligibility(profile, activity, fulfilment, fulfilmentActivity, now)`

For CONDITIONAL grants:
- Calls `validateConditions(grant.conditions)` first.
- If errors exist: blocks the dimension, adds errors to `unfulfilledConditions` as `${dim}: ${err}`, and continues.
- If valid: proceeds with normal fulfilment checking.

## Defect #2: Recursive Description Sanitization

### `sanitizeDescription(raw: RawFetchedRecord): void`

- Sets `raw.description = null` if present.
- If `raw.raw` is an object, calls `sanitizeRecursive(raw.raw, new WeakSet())`.

### `sanitizeRecursive(obj: unknown, visited: WeakSet<object>): void`

- Cycle guard: returns early if `obj` is already in `visited`.
- Array: iterates and recurses on each element.
- Object: iterates `Object.keys()`, for each key:
  - If lowercased key contains "description" → sets `record[key] = null`.
  - Else if value is a non-null object → recurses.

This strips: `description`, `job_description`, `jobDescription`, `description_html`, `descriptionHtml`, `full_description`, `fullDescription`, `responsibilities_description`, `requirements_description`, and any other variant.

## Defect #3: Metric Cohort Membership

### `ComputeSourceMetricsOptions`

Added: `cohortMembership?: Map<string, string[]>`

Maps `dedupe_key` → array of run IDs (format: `providerId:completedAt`).

### `SourceQualityMetric` changes

- `uniqueRecords: number | null` (was `number`)
- Added `rawPopulation: string` — describes the raw count population.
- Added `uniquePopulation: string` — describes the unique count population.
- Added `uniqueAvailable: boolean` — whether unique counts are available.

### `DatasetQualityMetric` changes

- `totalUniqueRecords: number | null` (was `number`)

### Cohort logic in `computeSourceMetrics()`

```
needsCohort = window.kind === 'run' || window.kind === 'window'

inCohort(record):
  snapshot → true
  cumulative without cohortMembership → true (assumes complete history)
  with cohortMembership → record.dedupe_key in map AND runIds intersect cohortRunIds

If needsCohort && !cohortMembership:
  uniqueRecords = null for all sources
  totalUniqueRecords = null
Else:
  uniqueRecords counted from records where inCohort(record) = true
  Source IDs: listing.source_id + all provenance source_ids
```

### Duplicate rate

- Null when `uniqueRecords === null` (cohort unavailable).
- Null when `uniqueRecords > rawFetched` (disjoint populations).
- Otherwise: `(rawFetched - uniqueRecords) / rawFetched`.

## Defect #4: Authoritative Revocation

### `OrchestratorOptions`

`revocationState: RevocationState` — changed from optional (`revocationState?: RevocationState`) to required.

### `runProvider()` in `IngestionOrchestrator`

- Removed: `const revocation = this.opts.revocationState ?? createRevocationState();`
- Changed to: `const revocation = this.opts.revocationState;`

### `isLegallyDisplayable()` in `search-readiness.ts`

- Requires `revocationBySource` parameter.
- If `revocationBySource` is missing → return false (fail closed).
- For each contributing source: if no revocation state entry → return false (fail closed).
- Checks `revokedDimensions` for `user_facing_display` (always) and `commercial_use` (when `isCommercialUse = true`).

## Test Infrastructure

### `emptyRevocation()` helper

Added to 5 test files to create empty revocation maps for display checks:

```typescript
function emptyRevocation(sources: string[] = []): Map<string, RevocationState> {
  return new Map(sources.map((s) => [s, createRevocationState()]));
}
```

### Orchestrator test updates

All `new IngestionOrchestrator({...})` calls in test files now include `revocationState: createRevocationState()`.

### Cohort test updates

Tests using `run` or `window` windows now provide `cohortMembership` maps mapping record `dedupe_key` to run IDs matching `providerId:completedAt`.
