# Mission015 Round 5 — Changed Files

## Source Files Modified

| File | Change |
|------|--------|
| `src/lib/jobs/mission15/guardrails.ts` | Added `validateConditions()`; rewrote `areConditionsFulfilled()` to return `{ fulfilled, missing, errors }` and fail closed on invalid conditions arrays; updated `checkEligibility()` to block CONDITIONAL dimensions with empty/invalid conditions; `areConditionsFulfilled` signature accepts `string[] | null`. |
| `src/lib/jobs/mission15/ingestion-boundary.ts` | Replaced shallow `sanitizeDescription()` with recursive `sanitizeRecursive()` using WeakSet cycle guard; strips every key whose lowercased name contains "description" at any nesting depth; traverses arrays and arbitrarily nested objects. |
| `src/lib/jobs/mission15/source-metrics.ts` | Added `cohortMembership?: Map<string, string[]>` to `ComputeSourceMetricsOptions`; changed `uniqueRecords` to `number | null` on `SourceQualityMetric` and `DatasetQualityMetric.totalUniqueRecords` to `number | null`; added `rawPopulation`, `uniquePopulation`, `uniqueAvailable` fields; unique counts computed ONLY from in-cohort records for run/window; null when cohort cannot be established; duplicate rate null when unique is null or unique > raw; unique counting now includes `listing.source_id` in addition to provenance. |
| `src/lib/jobs/mission15/ingestion-orchestrator.ts` | Changed `OrchestratorOptions.revocationState` from optional to required; removed silent `?? createRevocationState()` fallback; removed unused `createRevocationState` import. |
| `src/lib/jobs/mission15/search-readiness.ts` | `isLegallyDisplayable()` now requires `revocationBySource` — missing revocation or missing per-source revocation state fails closed (returns false). |

## Test Files Added/Modified

| File | Change |
|------|--------|
| `tests/mission15-round5-adversarial.test.ts` | **NEW** — 36 tests covering all 4 Round 5 defects (conditional fail-closed, recursive sanitization, cohort membership, authoritative revocation). |
| `tests/mission15-condition-fulfilment.test.ts` | Updated empty-string condition test to expect validation error message. |
| `tests/mission15-metrics-windows.test.ts` | Updated run-window and time-window tests to provide `cohortMembership`; added cohort-aware assertions. |
| `tests/mission15-provenance-display.test.ts` | Added `emptyRevocation()` helper and passed revocation maps to all display checks. |
| `tests/mission15-search-permissions.test.ts` | Added `emptyRevocation()` helper and passed revocation maps to all display checks. |
| `tests/mission15-search-readiness.test.ts` | Added `emptyRevocation()` helper and passed revocation maps to all display checks. |
| `tests/mission15-round4-adversarial.test.ts` | Added `emptyRevocation()` helper; updated run-window test to provide `cohortMembership`; added revocation maps to all display checks. |
| `tests/mission15-checkpoint-safety.test.ts` | Added `revocationState: createRevocationState()` to all `IngestionOrchestrator` constructions. |
| `tests/mission15-orchestrator.test.ts` | Added `revocationState: createRevocationState()` to `makeOrchestrator()`. |
| `tests/mission15-orchestrator-accounting.test.ts` | Added `revocationState: createRevocationState()` to `makeOpts()`. |

## Files NOT Modified (Protected)

- `src/lib/jobs/match.ts` — Mission006 engine, SHA256 verified unchanged.
- `supabase/` — SQL migrations, 40 files, unmodified.
