# Mission015 Round 3 — Acceptance Matrix

Each Round 3 requirement is mapped to its implementation and test coverage.

## (2) Condition-fulfilment mechanism

| Requirement | Implementation | Tests |
|-------------|---------------|-------|
| Every conditional grant preserves conditions | `PermissionGrant.conditions` field (unchanged) | `mission15-condition-fulfilment.test.ts` |
| Each condition has a verifiable fulfilment record | `ConditionFulfilment` type, `recordFulfilment()` | `mission15-condition-fulfilment.test.ts` |
| Unfulfilled condition blocks the operation | `checkEligibility()` returns `eligible: false` when conditions unfulfilled | `mission15-condition-fulfilment.test.ts` |
| Fulfilment tied to provider/dimension/activity | `ConditionFulfilment` fields + `isConditionFulfilled()` | `mission15-condition-fulfilment.test.ts` |
| Revocation overrides fulfilment | `revokeFulfilment()`, `revokeAllFulfilments()` | `mission15-condition-fulfilment.test.ts` |
| Expired/revoked fulfilment blocks | `expiresAt` check in `isConditionFulfilled()` | `mission15-condition-fulfilment.test.ts` |
| Unknown/ambiguous conditions fail closed | Empty/whitespace conditions checked | `mission15-condition-fulfilment.test.ts` |
| `PermissionEnforcer.guard()` not execute on `eligible` alone | `guard()` calls `check()` which checks fulfilment | `mission15-condition-fulfilment.test.ts` |
| Adversarial tests (10 dimensions) | All 10 adversarial scenarios | `mission15-condition-fulfilment.test.ts` (21 tests) |

## (3) Full-description storage enforcement

| Requirement | Implementation | Tests |
|-------------|---------------|-------|
| Never persist full description when not permitted | `canStoreFullDescription()` in `ingestion-boundary.ts` | `mission15-description-storage.test.ts` |
| UNKNOWN/PROHIBITED block | `canStoreFullDescription()` returns false | `mission15-description-storage.test.ts` |
| CONDITIONAL requires fulfilled conditions | `areConditionsFulfilled()` check | `mission15-description-storage.test.ts` |
| Provider capability false → strip before normalization | `raw.description = null` before `normalizeForMission15()` | `mission15-description-storage.test.ts` |
| Metadata-only still works | Metadata fields preserved when description stripped | `mission15-description-storage.test.ts` |
| No description leakage in raw/quarantine/dead-letter | Strip happens before normalize/persist | `mission15-description-storage.test.ts` |
| Tests proving prohibited descriptions absent | Canonical/raw/dead-letter assertions | `mission15-description-storage.test.ts` (12 tests) |

## (4) Provenance-aware display

| Requirement | Implementation | Tests |
|-------------|---------------|-------|
| Determine every contributing source | `contributingSources()` helper | `mission15-provenance-display.test.ts` |
| Check permission profile per provenance link | `isLegallyDisplayable()` iterates all sources | `mission15-provenance-display.test.ts` |
| Don't display restricted source because another permitted | Any blocked source → not displayable | `mission15-provenance-display.test.ts` |
| Preserve provider-specific URLs | Provenance links unchanged | `mission15-provenance-display.test.ts` |
| Fail-closed for unattributable fields | No profile → return false | `mission15-provenance-display.test.ts` |
| Commercial-use + user-facing-display independent | Separate dimension checks | `mission15-provenance-display.test.ts` |
| CONDITIONAL fulfilment per provider | `areConditionsFulfilled()` per source | `mission15-provenance-display.test.ts` |
| Revocation affects next display | Profile swap blocks display | `mission15-provenance-display.test.ts` |
| 7 test scenarios | All 7 + extra | `mission15-provenance-display.test.ts` (14 tests) |

## (5) Partial-page checkpoint safety

| Requirement | Implementation | Tests |
|-------------|---------------|-------|
| Correct ordering (partial check before checkpoint) | `page.partial` checked before `saveCheckpoint()` | `mission15-checkpoint-safety.test.ts` |
| Partial page must not advance checkpoint | Break before cursor advance | `mission15-checkpoint-safety.test.ts` |
| Failed page must not advance | Exception → partial, no cursor advance | `mission15-checkpoint-safety.test.ts` |
| Successful page advances only after records persisted | Checkpoint saved after `processBatch()` | `mission15-checkpoint-safety.test.ts` |
| Retry resumes from last committed cursor | `getCheckpoint()` loads prior cursor | `mission15-checkpoint-safety.test.ts` |
| Consistency with recordsProcessed | Checkpoint `recordsProcessed` matches actual | `mission15-checkpoint-safety.test.ts` |
| Partial records not lost | Records stored even when cursor not advanced | `mission15-checkpoint-safety.test.ts` |
| Idempotency | Re-processing same page → unchanged, not double-count | `mission15-checkpoint-safety.test.ts` |
| 7 tests | All 7 | `mission15-checkpoint-safety.test.ts` (8 tests) |

## (6) Metrics windows

| Requirement | Implementation | Tests |
|-------------|---------------|-------|
| Explicit run-level/time-window/current-snapshot windows | `MetricWindow` type (run/window/cumulative/snapshot) | `mission15-metrics-windows.test.ts` |
| Duplicate rates compare raw vs unique from same population | Window filters both raw and unique | `mission15-metrics-windows.test.ts` |
| No historical-cumulative vs current-snapshot mixing | `snapshot` window returns null rawFetched | `mission15-metrics-windows.test.ts` |
| Per-source unique counts consistent window semantics | Same window for raw and unique | `mission15-metrics-windows.test.ts` |
| No negative dup counts or rates > 1 | Clamped to [0, 1] | `mission15-metrics-windows.test.ts` |
| Null when data unavailable | null for empty/zero denominator | `mission15-metrics-windows.test.ts` |
| Freshness for every contributing provider | Provenance-aware freshness accumulation | `mission15-metrics-windows.test.ts` |
| Merged canonical freshness not assigned exclusively | Each source gets merged record's freshness | `mission15-metrics-windows.test.ts` |
| lastSuccessfulCrawl = latest actual timestamp | Max `completedAt` across runs | `mission15-metrics-windows.test.ts` |
| Preserve observation counts | Sum/count accumulators unchanged | `mission15-metrics-windows.test.ts` |
| Tests for multiple scenarios | 21 tests covering all cases | `mission15-metrics-windows.test.ts` (21 tests) |

## (7) Multi-provider benchmark

| Requirement | Implementation | Tests |
|-------------|---------------|-------|
| Valid permission profiles for every provider | `allProviderIds` array in benchmark | `mission15-benchmark.ts` (benchmark output) |
| Multi-provider search returns non-zero results | 100 results confirmed | Benchmark output |
| Store original provider identity in canonical pool | Provenance links preserved | Benchmark output |
| Controlled cross-provider + same-provider duplicates | `computeMultiProviderStats()` | Benchmark output |
| Proportions match scenario | 15,063 cross-provider dups | Benchmark output |
| Unambiguous dup-representation definitions | Documented in benchmark | Benchmark script |
| Distinguish canonical/provider/dup-representation counts | `computeMultiProviderStats()` | Benchmark output |
| Verify provenance links | 100,000 provenance links | Benchmark output |
| Repeated imports no duplicate provenance links | Merge preserves existing links | `mission15-dedupe-metrics.test.ts` |
| Retain capacity invariant | ≤ 518,400 asserted | All benchmark outputs |
| Re-run all modes | 5 modes run | All benchmark outputs |
| Label synthetic in-memory | Header note in benchmark | All benchmark outputs |

## (8) Full regression

| Requirement | Result |
|-------------|--------|
| Mission006+007 regression | 3 files / 21 tests PASS |
| Full project suite | 98 files / 1267 tests PASS |
| Dependency evidence | `dependency-audit.json` + `package.json` included |
| `npm audit` exit code | Exit 1 (2 vulns, both dev-only transitive) |
| Focused dependency-tree | cross-spawn@7.0.6 via eslint; minimatch@11.0.9 via @typescript-eslint/typescript-estree |
| Prod/dev distinction | Both are dev-only transitive |
| Not calling audit "passing" | Documented as exit 1 with 2 vulnerabilities |
| Not claiming critical fixed | cross-spawn@7.0.6 is in vulnerable range |

## (9) Evidence package

| Requirement | Status |
|-------------|--------|
| Complete SHA256 manifest (every file except manifest) | 28 entries |
| No unmanifested/duplicate snapshots | Verified |
| Exact entry count | 28 files, 28 entries |
| Categories sum to count | source(6) + tests(9) + benchmarks(6) + logs(3) + docs(4) = 28 |
| All changed source+test snapshots | Included |
| Full validation logs with exit codes | `logs/validation.log` |
| Benchmark generator + outputs | `benchmarks/` |
| Full audit JSON + package.json | `logs/` |
| Protected hash + migration digest verification | EXACT MATCH |
| Changed-file inventory | `CHANGED-FILES.txt` |
| Baseline/final manifests | `BASELINE-MANIFEST.txt` + `EVIDENCE-SHA256.txt` |
| ZIP integrity + every SHA256 verified locally | Verified |
| Uploaded to Dropbox | `/Meridian/Backups/Mission015-Review-Round3/` |
| Remote SHA256 limitation stated | Documented |

## (10) Validation

| Validation | Result |
|-----------|--------|
| `npx tsc --noEmit` | Exit 0 |
| `npx eslint .` | Exit 0 |
| Full Vitest | 98 files / 1267 tests PASS |
| Full Mission015 | 22 files / 347 tests PASS |
| Mission006+007 regression | 3 files / 21 tests PASS |
| `npx next build` | Exit 0 |
| All benchmark modes | 5 modes PASS |

## (11) Handoff

All defects corrected, exact tests/validation documented, regression count
confirmed, benchmark outputs captured, archive entry count verified, manifest
entries confirmed, local ZIP SHA256 computed, Dropbox paths/revs verified,
remaining audit findings documented, protected hash + 40 migrations unchanged
confirmed, and no hosted DB/migration/Stripe/deploy/push/merge occurred.
