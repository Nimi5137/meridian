# Mission015 Round 4 — Acceptance Matrix

## Workstream 1: Conditional Permission Fulfilment

| Requirement | Status | Test | Location |
|-------------|--------|------|----------|
| Orchestrator receives fulfilment via explicit dependency/repository interface | ✅ | 6a | guardrails.ts, ingestion-orchestrator.ts |
| Validate every record (provider ID, dimension, condition, activity, evidence, timestamps) | ✅ | 1a-1e | guardrails.ts validateFulfilment() |
| Invalid/ambiguous condition text fails closed | ✅ | 1c, 1e | guardrails.ts isConditionFulfilled() |
| Empty condition never fulfilable | ✅ | 1h | guardrails.ts isConditionFulfilled() |
| Fulfilment not valid across activities/providers | ✅ | 1d, 1i | guardrails.ts isConditionFulfilled() |
| Revocation wired into actual orchestration and display | ✅ | 1j, 1m, 3g | guardrails.ts, search-readiness.ts |
| No caller-supplied boolean as proof | ✅ | 1k | guardrails.ts NoopFulfilmentRepository |
| Distinct states ALLOWED/CONDITIONAL fulfilled/CONDITIONAL unfulfilled/PROHIBITED/UNKNOWN/revoked | ✅ | 1j | guardrails.ts applyGuardrail() |
| 10 adversarial test categories | ✅ | 1a-1o (15 tests) | mission15-round4-adversarial.test.ts |
| Integration test: valid persisted fulfilment loads into runProvider() | ✅ | 6a | mission15-round4-adversarial.test.ts |

## Workstream 2: Description Restrictions

| Requirement | Status | Test | Location |
|-------------|--------|------|----------|
| Single sanitization step on raw record receipt BEFORE validation/normalization/quarantine/dead-letter/snapshots | ✅ | 2a-2j | ingestion-boundary.ts sanitizeDescription() |
| Strip description from top-level, nested raw payloads, duplicated fields, validation-error payloads, quarantine/dead-letter, raw snapshots, canonical records | ✅ | 2a, 2b, 2h | ingestion-boundary.ts sanitizeDescription() |
| Pass provider's actual storage capability into boundary | ✅ | 2c, 2d | ingestion-boundary.ts canStoreFullDescription() |
| ALLOWED legal permission must NOT override capability=false | ✅ | 2d | ingestion-boundary.ts canStoreFullDescription() |
| Fail closed if legal permission or capability absent | ✅ | 2e, 2f | ingestion-boundary.ts canStoreFullDescription() |
| Conditional storage requires valid fulfilment | ✅ | 2g | ingestion-boundary.ts canStoreFullDescription() |
| No exception path quarantines unsanitized object | ✅ | 2h | ingestion-boundary.ts quarantine() |
| No sanitized-copy-but-unsanitized-reference | ✅ | 2i | ingestion-boundary.ts sanitizeDescription() mutates original |
| Adversarial tests inspect actual repository and dead-letter contents | ✅ | 2c-2j (10 tests) | mission15-round4-adversarial.test.ts |

## Workstream 3: Paid-Product Display Fail Closed

| Requirement | Status | Test | Location |
|-------------|--------|------|----------|
| Product-facing search/display requires BOTH user_facing_display AND commercial_use | ✅ | 3c | search-readiness.ts isLegallyDisplayable() |
| Safe default for commercial-use checking | ✅ | 3a | search-readiness.ts isCommercialUse=true default |
| Non-commercial/internal path must be explicit, not default-arg selectable | ✅ | 3b | search-readiness.ts isCommercialUse=false explicit |
| Check every contributing source | ✅ | 3d, 3j | search-readiness.ts isLegallyDisplayable() |
| Merged data cannot bypass restricted contributor | ✅ | 3d | search-readiness.ts isLegallyDisplayable() |
| Wire revocation into display check | ✅ | 3g | search-readiness.ts isLegallyDisplayable() |
| Conditional/commercial-use grants require valid fulfilment | ✅ | 3i | search-readiness.ts isLegallyDisplayable() |
| Tests calling public search functions with NO optional args proving UNKNOWN/PROHIBITED commercial_use blocks | ✅ | 3a, 3e, 3f, 3h | mission15-round4-adversarial.test.ts |
| Merged-record test with one provider allowing display but prohibiting commercial use | ✅ | 3d | mission15-round4-adversarial.test.ts |

## Workstream 4: Metric Population Semantics

| Requirement | Status | Test | Location |
|-------------|--------|------|----------|
| Every metric identifies population and time window | ✅ | 4f | source-metrics.ts MetricWindow |
| Raw and unique counts same cohort | ✅ | 4c, 4f | source-metrics.ts computeSourceMetrics() |
| If repository cannot establish canonical membership, duplicate rate = null/unavailable (no clamping) | ✅ | 4b | source-metrics.ts duplicateRate = null |
| No historical-cumulative vs current-snapshot comparison | ✅ | 4d | source-metrics.ts window filtering |
| Distinguish raw fetched / accepted / distinct canonical / current active snapshot / provider-specific provenance | ✅ | 4a, 4g | source-metrics.ts SourceQualityMetric |
| Multi-provider canonicals counted consistently | ✅ | 4g | source-metrics.ts globalUniqueSet |
| Real current-time default | ✅ | 4a | source-metrics.ts now = new Date().toISOString() |
| Validate timestamp inputs | ✅ | 4e | source-metrics.ts window validation |
| 7 adversarial test scenarios | ✅ | 4a-4h (8 tests) | mission15-round4-adversarial.test.ts |

## Workstream 5: Multi-Provider Benchmark

| Requirement | Status | Test | Location |
|-------------|--------|------|----------|
| Store original provider ID in every canonical-pool entry | ✅ | 5a | scripts/mission15-benchmark-round4.ts |
| Generate same-provider and cross-provider duplicates deliberately and independently | ✅ | 5a | scripts/mission15-benchmark-round4.ts generateRecords() |
| Report separately raw reps / distinct canonicals / distinct provider-source reps / multi-provider canonicals / excess same-provider reps / total provenance links | ✅ | 5a | scripts/mission15-benchmark-round4.ts computeMultiProviderMetrics() |
| Define each metric mathematically in output | ✅ | 5a | scripts/mission15-benchmark-round4.ts definitions object |
| Assert categories satisfy intended scenario | ✅ | 5a | scripts/mission15-benchmark-round4.ts |
| Search results non-zero | ✅ | 5b | mission15-round4-adversarial.test.ts |
| Every synthetic provider has explicit permission profile | ✅ | 5c | scripts/mission15-benchmark-round4.ts |
| Results labeled synthetic and in-memory | ✅ | note field | scripts/mission15-benchmark-round4.ts |
| No benchmark throughput as production performance | ✅ | note field | scripts/mission15-benchmark-round4.ts |

## Workstream 6: Full Accepted Regression Gate

| Requirement | Status | Evidence |
|-------------|--------|----------|
| Identify exact accepted Mission006+007 regression set | ✅ | 14 files identified |
| Run FULL set (not just job-search/jobs/match) | ✅ | 14 files / 396 tests PASS |
| Preserve match.ts SHA256 | ✅ | f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5 (EXACT MATCH) |
| Full Vitest suite | ✅ | 99 files / 1317 tests PASS |
| tsc/eslint/next build | ✅ | All exit 0 |
| npm audit --json with full JSON and exit code | ✅ | Exit 1 (1 critical, 1 low, both dev-only) |
| Package.json + dependency-tree evidence | ✅ | Included in package |
| Do NOT call audit clean while cross-spawn critical remains | ✅ | Audit reported as exit 1 |

## Workstream 7: Verifiable Evidence Package

| Requirement | Status |
|-------------|--------|
| New dir checkpoints/mission15-review-round4/ | ✅ |
| Complete changed source snapshots | ✅ (5 source files) |
| All new/modified tests | ✅ (8 test files) |
| Benchmark generator + outputs | ✅ |
| Full validation logs with exit codes | ✅ |
| Full npm audit JSON | ✅ |
| Package.json + dependency tree | ✅ |
| Protected hash verification | ✅ |
| Migration digest verification | ✅ |
| Changed-file inventory | ✅ |
| Baseline+final manifests | ✅ |
| Executive report | ✅ |
| Acceptance matrix | ✅ |
| Implementation details | ✅ |
| Actual SHA256 manifest (one entry per file except itself) | ✅ (33 entries / 33 files) |
| Verify every entry against file bytes | ✅ |
| No unmanifested/duplicate/absolute-path/stale files | ✅ |
| File count == manifest count | ✅ (33 == 33) |
| NO self-referential hash in ZIP | ✅ |
| Final ZIP SHA256 + byte size in separate handoff report OUTSIDE archive | ✅ |
