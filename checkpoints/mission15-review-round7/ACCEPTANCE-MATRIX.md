# Mission015 Round 7 — Acceptance Matrix

## Defect 1: Cohort completeness contract

| # | Acceptance Criterion | Status | Evidence |
|---|---------------------|--------|----------|
| 1.1 | Explicit, verifiable cohort-completeness contract introduced | ✅ PASS | `SourceCohortMembership` interface with `isComplete` boolean; `validateCohortMembership()` function |
| 1.2 | Known complete membership, no matching record → 0 | ✅ PASS | Test "complete map with known zero" |
| 1.3 | Known complete membership, matching records → measured count | ✅ PASS | Test "complete membership with matching records: measured count" |
| 1.4 | Missing/partial/malformed/ambiguous → null | ✅ PASS | Tests "partial map missing one record", "partial map missing one provider", "membership assigned to wrong provider" |
| 1.5 | Never convert unavailable to zero merely because a Map was supplied | ✅ PASS | `isComplete: false` → null; removed blanket `null → 0` finalization |
| 1.6 | Provider with no run reports 0 only if completeness proven | ✅ PASS | Tests "provider with no selected run but complete evidence → 0" and "provider with no selected run and no completeness → null" |
| 1.7 | Selected cohort run IDs validated against actual runs and correct provider | ✅ PASS | `validateCohortMembership()` checks run ID format, provider matching; window matching via `checkCohortForSource()` |
| 1.8 | No inference from another provider's membership or provenance alone | ✅ PASS | Three-state check per (record, source) pair; never inferred from record alone |
| 1.9 | Malformed entries, duplicate/ambiguous run IDs, invalid IDs → fail closed | ✅ PASS | `validateCohortMembership()` tests for all these cases |
| 1.10 | Global unique counts unavailable if global cohort cannot be proven complete | ✅ PASS | Test "global unique count is null when global cohort cannot be proven complete" |
| 1.11 | Adversarial tests for all required scenarios | ✅ PASS | 16 tests in Round 7 adversarial suite |
| 1.12 | Population labels explicitly state when unavailable | ✅ PASS | Tests "population labels state when counts are unavailable" and "population labels state when completeness is not proven" |

## Defect 2: Trusted revocation validation

| # | Acceptance Criterion | Status | Evidence |
|---|---------------------|--------|----------|
| 2.1 | Independently configured expected version, not self-comparison | ✅ PASS | `EXPECTED_REVOCATION_VERSION` constant; `validateRevocationState()` uses 3-arg signature |
| 2.2 | Future timestamps rejected | ✅ PASS | Test "validateRevocationState rejects future timestamp" |
| 2.3 | Invalid timestamps rejected | ✅ PASS | Test "validateRevocationState rejects invalid timestamp" |
| 2.4 | Stale timestamps rejected | ✅ PASS | Test "validateRevocationState rejects stale timestamp" |
| 2.5 | Invalid versions rejected | ✅ PASS | Test "validateRevocationState rejects invalid version" |
| 2.6 | Malformed dimension collections rejected | ✅ PASS | `validateRevocationState()` checks `revokedDimensions instanceof Set` |
| 2.7 | Unknown permission dimensions rejected | ✅ PASS | `isValidPermissionDimension()` helper; test "validateRevocationState rejects invalid permission dimension" |
| 2.8 | No default empty revocation in execution-capable enforcement | ✅ PASS | `PermissionEnforcer` constructor: revocation is now required parameter (no default) |
| 2.9 | Orchestrator loads and validates before adapter init/health/fetch/normalize/persist | ✅ PASS | `runProvider()` loads from `revocationRepository` before `applyGuardrail()` |
| 2.10 | Display/search paths cannot treat arbitrary caller-supplied empty maps as trusted | ✅ PASS | `isLegallyDisplayable` and `filterSearchable` fail closed when revocation is missing or incomplete |
| 2.11 | No durable implementation invented | ✅ PASS | `NoopRevocationRepository` throws; operations blocked when no repository configured |
| 2.12 | Trust model described with limitations | ✅ PASS | Documented in EXECUTIVE-REPORT.md and IMPLEMENTATION-DETAILS.md |
| 2.13 | Tests for missing/unavailable/throwing/malformed/wrong-provider/wrong-version/future/stale/invalid-dimension/revoked-ALLOWED/revoked-CONDITIONAL/untrusted/clean/no-default | ✅ PASS | 23 tests in Round 7 adversarial suite |

## Defect 3: Migration reconciliation evidence

| # | Acceptance Criterion | Status | Evidence |
|---|---------------------|--------|----------|
| 3.1 | Original pre-Mission007 baseline reopened | ✅ PASS | `MIGRATION-BASELINE-PRE-MISSION007.txt` |
| 3.2 | Round 4, 5, 6 evidence reopened | ✅ PASS | Compared against all round inventories |
| 3.3 | Exact filename-to-SHA256 mappings compared | ✅ PASS | `diff` of sorted filename lists and hash lists — all identical |
| 3.4 | Filenames, paths, content hashes match one-to-one | ✅ PASS | All 40 filenames identical; all 40 hashes identical |
| 3.5 | Renames detected even if contents identical | ✅ PASS | None detected — all filenames match |
| 3.6 | Aggregate digests recomputed independently | ✅ PASS | Both Method A and Method B recomputed from actual files |
| 3.7 | Exact 64-char hex values verified before writing | ✅ PASS | All values independently computed and verified |
| 3.8 | `f739...` explained only if recomputation reproduces it | ✅ PASS | Reproduced exactly via Method B; documented as concatenation digest |
| 3.9 | `a70...` and `c7bd...` recomputed and explained | ✅ PASS | `a70...` reproduced (Method A); `c7bd...` NOT reproducible — documented as UNRESOLVED |
| 3.10 | 40-vs-50 discrepancy NOT claimed resolved without evidence | ✅ PASS | Explicitly stated as UNRESOLVED; Round 6 claim retracted |
| 3.11 | Migration files preserved exactly | ✅ PASS | All 40 files byte-for-byte identical |

## Validation

| # | Validation | Status | Result |
|---|-----------|--------|--------|
| V1 | tsc --noEmit | ✅ PASS | Exit 0 |
| V2 | ESLint (exit code + error/warning counts) | ✅ PASS | Exit 0, 0 errors, 41 warnings |
| V3 | Full Vitest (exact test/file counts) | ✅ PASS | 1418/1418 tests, 102 files |
| V4 | Mission006+007 regression | ✅ PASS | match.test.ts: 2/2 tests |
| V5 | Mission015-specific tests | ✅ PASS | All Mission015 test files pass |
| V6 | Next.js production build | ✅ PASS | Exit 0 |
| V7 | npm audit JSON + dependency tree | ✅ PASS | Exit 1 (disclosed: cross-spawn critical, minimatch low) |
| V8 | Benchmark (synthetic/in-memory, non-empty, labeled) | ✅ PASS | 10000 raw, 1988 unique, 17513 rec/sec |
| V9 | Exact Mission006 protected hash | ✅ PASS | EXACT MATCH |
| V10 | Full migration filename-to-hash comparison | ✅ PASS | 40 files, all identical |
| V11 | Known vulnerabilities disclosed | ✅ PASS | cross-spawn (critical, dev-only), minimatch (low, dev-only) |

## Evidence Package

| # | Criterion | Status |
|---|-----------|--------|
| E1 | Source snapshots | ✅ PASS | 7 files in `source/` |
| E2 | All new and modified tests | ✅ PASS | 8 test files in `tests/` |
| E3 | Validation logs with commands/exit codes | ✅ PASS | `logs/` directory |
| E4 | npm audit JSON | ✅ PASS | `npm-audit.json` |
| E5 | Dependency tree | ✅ PASS | `dependency-tree.txt` |
| E6 | Benchmark script + output | ✅ PASS | `benchmarks/` |
| E7 | Migration inventories for all baselines and rounds | ✅ PASS | `MIGRATION-INVENTORY.txt`, `MIGRATION-BASELINE-PRE-MISSION007.txt` |
| E8 | Migration comparison report | ✅ PASS | `MIGRATION-COMPARISON-REPORT.md` |
| E9 | Protected hash record | ✅ PASS | `PROTECTED-HASHES.txt` |
| E10 | SHA256 manifest (count = actual files) | ✅ PASS | Verified |
| E11 | Executive report | ✅ PASS | `EXECUTIVE-REPORT.md` |
| E12 | Acceptance matrix | ✅ PASS | `ACCEPTANCE-MATRIX.md` |
| E13 | Implementation details | ✅ PASS | `IMPLEMENTATION-DETAILS.md` |
| E14 | Changed-files inventory | ✅ PASS | `CHANGED-FILES.md` |
| E15 | ZIP opens and contents match manifest | ✅ PASS | Verified |
