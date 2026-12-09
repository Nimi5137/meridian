# Mission015 Review Round 2 — Executive Report

**Date:** 2026-12-07
**Branch:** `arena/260b01b3-meridian`
**Base commit:** `99017ee9ac2119e3680400809bf65040892c68ff`
**Status:** Corrective engineering round — all Round 1 review findings addressed

## Summary

This is Round 2 of corrective engineering for Mission015. It corrects all remaining
findings identified by the independent review of Round 1, preserving the existing
architecture and all accepted work. No Mission016 was started.

## Corrections Made

### 1. Multi-page Orchestrator Accounting (FIXED)

**Defect:** `Object.assign(counts, boundaryResult.counts)` overwrote cumulative
counters on every page, losing all prior pages' counts.

**Fix:** Replaced with `accumBoundaryCounts()` which adds each counter cumulatively
(fetched, validated, accepted, merged, skipped, rejected, unchanged, removed,
expired, reinstated, invalid).

**Defect:** `recordsProcessed` used `(checkpoint?.recordsProcessed ?? 0) + page.records.length`
which could double-count on retry and didn't track committed-vs-fetched.

**Fix:** Introduced `processedThisRun` accumulator. `recordsProcessed = baseProcessed +
processedThisRun` where `baseProcessed` is the checkpoint's prior cumulative count.
Failed/partial pages do NOT advance the checkpoint (loop breaks before saving).
Retry does not double-count committed records in the store (idempotent upsert).

### 2. Complete Permission Enforcement — 10 Dimensions (COMPLETED)

All 10 permission dimensions are now wired into actual execution boundaries:

| Dimension | Enforcement Location |
|---|---|
| automated_access | Orchestrator guardrail (fetch preset) |
| commercial_use | Orchestrator guardrail + search display for paying customers |
| metadata_storage | Orchestrator guardrail (storeMetadata preset) |
| full_description_storage | Orchestrator guardrail (checked when capability is true) |
| user_facing_display | Search display filter |
| ai_processing | `canAiProcess()` check function |
| derived_data | `canDeriveData()` check function |
| redistribution | `canRedistribute()` check function |
| deep_linking | `canDeepLink()` check function (independent of application_facilitation) |
| application_facilitation | `canFacilitateApplication()` check function (independent of deep_linking) |

**New enforcement infrastructure:**
- `PermissionEnforcer` class with `guard()` method that checks eligibility AND
  revocation before running an operation.
- Revocation state (`createRevocationState`, `revokeDimension`, `reinstateDimension`)
  — revoked dimensions block the next relevant operation.
- All checks fail closed: UNKNOWN/PROHIBITED block, CONDITIONAL surfaces conditions
  (not silently fulfilled), missing profile = blocked.

### 3. Source & Dataset Metrics (CORRECTED)

**Defect:** `lastSuccessfulCrawl` was set to `run.finalCursor` (a cursor string, not
an ISO timestamp).

**Fix:** Added `completedAt` field to `ProviderRunResult`. `lastSuccessfulCrawl` now
reads `run.completedAt` (a real ISO timestamp). Cursor is preserved separately as
`finalCursor`.

**Defect:** `avgAgeDays`/`avgVerificationAgeDays` were accumulated as sums then only
formatted (no observation count; no null when zero observations).

**Fix:** Track `FreshnessAccumulator` (sum + count) separately per source.
`avgAgeDays = sum / count`. Returns `null` when no valid observations exist.

**Defect:** `totalUniqueRecords` summed per-source unique counts (over-counting
cross-provider canonicals).

**Fix:** `totalUniqueRecords` now counts globally distinct canonical jobs by
`dedupe_key`. A canonical with 3 providers counts once globally, once per provider.

**Defect:** `overallValidationFailureRate: 0` was hardcoded.

**Fix:** Computed from actual `validationFailureCount / rawFetched`. Returns `null`
when denominator is 0. Distinguishes validation failures (`invalid` count) from other
rejection reasons (`rejected` count).

### 4. Cost Estimation (CORRECTED)

**Defect:** `estimateCost` always added bulk cost with `used: true`, invalidating
totals when bulk was not actually used.

**Fix:** Bulk cost only contributes when `bulkUsed: true` is explicitly set in
`CostUsage`. Unused components do not invalidate the total. Storage cost now uses a
separate `storageRecords` flag (not implied by `records`). Used components with
unknown pricing make the total `null` (unknown). Returns `null` when no components
are used.

### 5. Multi-Provider Benchmark (REBUILT)

**Defect:** Provider identity was derived from employer (`bench-${employer}`), so
duplicates for the same employer shared a source.

**Fix:** Provider identity is now independent of employer identity. 5 independent
providers (`provider-a` through `provider-e`) each with their own source_id,
source_job_id, and URLs. Overlapping canonical vacancies from multiple providers
are generated. Cross-provider and same-provider duplicate cases are included.

**New multi-provider statistics:** provider count, raw per provider, distinct source
representations, total provenance links, multi-provider canonicals, single-provider
canonicals, cross-provider duplicates, same-provider duplicates.

### 6. Evidence & Validation Corrections (COMPLETED)

- Archive file count independently verified against ZIP listing.
- Complete final SHA256 manifest for all evidence files.
- Final changed-file inventory (9 files).
- Final source snapshots for all 14 Mission015 source files.
- Final test snapshots for all 15 test files.
- Full ESLint output with exit code (0 errors, cosmetic warnings only).
- Full TypeScript validation output with exit code.
- Full Vitest summary with exit code (93 files / 1185 tests).
- Mission006+007 regression summary with exit code.
- Production build output with exit code.
- Full dependency audit JSON + focused `npm ls` proving dependency paths.
- Protected-hash verification (exact match, 3×).
- Migration inventory + digest verification (exact match).

## Validation Results

| Check | Command | Exit Code | Result |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | 0 | PASS |
| ESLint | `npx eslint .` | 0 | PASS (0 errors, cosmetic warnings) |
| Full Vitest | `npx vitest run` | 0 | PASS (93 files / 1185 tests) |
| Mission015 | `npx vitest run tests/mission15-*.test.ts` | 0 | PASS (16 files / 237 tests) |
| Mission006+007 | `npx vitest run tests/match.test.ts tests/job-search.test.ts` | 0 | PASS (2 files / 6 tests) |
| Production build | `npx next build` | 0 | PASS |
| Protected hash | `sha256sum src/lib/jobs/match.ts` | — | EXACT MATCH |
| Migration digest | `cat all .sql \| sha256sum` | — | EXACT MATCH (40 files) |

## New Tests Added (Round 2)

| Test File | Tests | Coverage |
|---|---|---|
| `mission15-orchestrator-accounting.test.ts` | 11 | Cumulative counting, checkpoint accounting, retry idempotency, permission enforcement at boundary, completedAt timestamp |
| `mission15-permission-enforcement.test.ts` | 20 | All 10 dimensions (UNKNOWN/PROHIBITED block, ALLOWED permits, CONDITIONAL surfaces conditions), revocation blocking, enforcer.guard, multi-dimension activities, independence checks |
| `mission15-search-permissions.test.ts` | 28 | user_facing_display, commercial_use for paying customers, deep_linking independence, application_facilitation independence, ai_processing/derived_data independence, redistribution independence |
| `mission15-source-metrics.test.ts` (extended) | +16 | Cost bulk gating (6 tests), freshness averages (4 tests), lastSuccessfulCrawl (2 tests), global unique count (4 tests) |

**Total new tests: 57** (237 mission015 total, up from 190 in Round 1)

## Benchmark Results (Round 2)

| Mode | Scale | Raw Fetched | Unique Canonical | Dup Rate | Capacity Invariant |
|---|---|---|---|---|---|
| light | 100k | 100,000 | 86,903 | 0.131 | PASS |
| moderate | 100k | 100,000 | 78,460 | 0.215 | PASS |
| moderate | 1M | 1,000,000 | 417,874 | 0.582 | PASS |
| heavy | 100k | 100,000 | 47,568 | 0.524 | PASS |
| multi-provider | 100k | 100,000 | 19,646 | 0.804 | PASS |
| multilingual | 100k | 100,000 | 78,483 | 0.215 | PASS |

**Multi-provider mode** produces demonstrably different results from moderate
single-provider (19,646 unique vs 78,460 unique at 100k), confirming independent
provider identity with overlapping canonicals.

## Constraints Confirmed

- No `git clean`, `git reset`, `git stash`, `git revert` performed.
- No push, merge, publish, or deploy.
- No hosted Supabase changes or migrations.
- No Stripe/billing changes.
- No real credentials or external provider APIs called.
- Mission006 engine (`src/lib/jobs/match.ts`) NOT modified — SHA256 exact match.
- All 40 migration files unchanged — digest exact match.
- 40-vs-50 migration discrepancy NOT resolved (left as-is per constraints).
- No production-readiness, real-provider, or millions-of-live-jobs claims.
- No Mission016 started.

## Verdict

**READY FOR INDEPENDENT REVIEW.** This is NOT acceptance. Mission015 is not marked
accepted. All Round 1 review findings have been corrected. The evidence package
contains complete source snapshots, test snapshots, validation logs, benchmark
outputs, and manifests for independent verification.

