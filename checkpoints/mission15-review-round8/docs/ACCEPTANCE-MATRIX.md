# Mission015 Review Round 8 — Acceptance Matrix

**Date:** 2026-12-07

## Defect 1 — Cohort completeness derived, not asserted

| Criterion | Status | Evidence |
|---|---|---|
| `SourceCohortMembership.isComplete` boolean removed | ✅ | `source-metrics.ts` — no `isComplete` field |
| Completeness contract from internally-constructed ledger | ✅ | `CohortCoverageLedger` interface + `deriveCohortCompleteness()` |
| Exact provider/source identified | ✅ | `ledger.providerId` field |
| Selected run or time window identified | ✅ | `ledger.window` field |
| Record population identified | ✅ | `ledger.expectedRecordKeys` |
| Coverage scope identified | ✅ | `ledger.coverageEntries` |
| Complete+zero → `0` | ✅ | Test scenario 7 |
| Complete+matching → measured count | ✅ | Test scenario 8 |
| Missing/partial/inconsistent/malformed/unverifiable → `null` | ✅ | Test scenarios 1, 2, 3, 5, 6, 9 |
| No cross-provider inference | ✅ | Per-provider ledgers, no cross-provider checks |
| Mismatched provider IDs rejected | ✅ | Test scenario 2 + run ID provider check in `deriveCohortCompleteness` |
| Mismatched run IDs rejected | ✅ | Test scenario 6 |
| Mismatched window boundaries rejected | ✅ | Window kind match check in `computeSourceMetrics` |
| Mismatched population identifiers rejected | ✅ | Coverage key validation in `deriveCohortCompleteness` |
| Duplicates rejected | ✅ | Test scenario 5 + duplicate run ID check |
| Missing coverage rejected | ✅ | Test scenario 9 |
| Inconsistent totals rejected | ✅ | Test scenario 6 |
| No caller-created boolean produces valid contract | ✅ | `isComplete` field removed entirely |
| No copied public metadata object produces valid contract | ✅ | Ledger requires `expectedRecordKeys` + `completedRunIds` + `coverageEntries` |
| Architecture cannot prove completeness → `null` | ✅ | Missing/incomplete ledger → null |
| 10 adversarial scenarios tested | ✅ | `mission15-round7-adversarial.test.ts` — 10 D1 scenarios + additional tests |

## Defect 2 — Remove caller-forgeable revocation trust paths

| Criterion | Status | Evidence |
|---|---|---|
| (A) PermissionEnforcer: no default empty revocation state | ✅ | Constructor requires `TrustedRevocationSnapshot`, no default |
| (A) Ordinary `RevocationState` not trusted on format alone | ✅ | Runtime brand check throws on non-trusted |
| (A) Require trusted snapshot or fail-closed | ✅ | Throws if not trusted |
| (B) Module-private runtime brand/token | ✅ | `TRUSTED_REVOCATION_BRAND = Symbol(...)` module-private |
| (B) Issued only by trusted loader | ✅ | `loadTrustedRevocation()` is the only creator |
| (B) Execution functions accept only trusted snapshot | ✅ | `PermissionEnforcer`, `applyGuardrail`, search functions |
| (B) No public helper to mint trusted snapshots | ✅ | Brand symbol is module-private, `Object.defineProperty` |
| (B) Block operation if no authoritative repository | ✅ | `ingestion-orchestrator.ts` fails closed `BLOCKED_REVOCATION` |
| (B) No fake durable impl, no mock as authoritative, no migration | ✅ | No new repository or migration added |
| (C) Display/search: all paths inspected | ✅ | `search-readiness.ts` all functions accept `TrustedRevocationSnapshot` |
| (C) Remove/harden arbitrary `Map<string, RevocationState>` | ✅ | All `Map<string, TrustedRevocationSnapshot>` |
| (C) Require trusted snapshots or fail closed | ✅ | `isLegallyDisplayable` fails closed if any source lacks trusted snapshot |
| (C) Validate all contributing source IDs independently | ✅ | Per-source brand check |
| (C) Missing/stale/invalid/wrong-provider/revoked blocks | ✅ | `validateRevocationState` checks all conditions |
| (C) No operation before revocation gate succeeds | ✅ | `ingestion-orchestrator.ts` gate before execution |
| 12+ adversarial scenarios tested | ✅ | `mission15-round7-adversarial.test.ts` D2 section (20+ tests) |
| No authorized durable revocation source → report blocked | ✅ | Explicitly reported: ingestion and display requiring revocation verification remain blocked |

## Defect 3 — Correct migration evidence transcription

| Criterion | Status | Evidence |
|---|---|---|
| Digest recomputed from 40 migration files | ✅ | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |
| Exact documented command used | ✅ | `cat $(ls supabase/migrations/*.sql | sort) \| sha256sum` |
| Full 64-char hex verified | ✅ | Matches baseline |
| Exact filename-to-SHA256 mappings compared | ✅ | All 40 per-file hashes match baseline |
| Not sorted hash sets | ✅ | Per-file comparison, not sorted hash set |
| Verified against pre-Mission007 baseline | ✅ | All 40 hashes match |
| Verified against Round 4-7 inventories | ✅ | Baseline inventory matches |
| 40-vs-50 UNRESOLVED | ✅ | Explicitly stated as UNRESOLVED |
| No migration file changes | ✅ | 40 files, all hashes match baseline |

## Defect 4 — Full Mission006+Mission007 regression

| Criterion | Status | Evidence |
|---|---|---|
| Full established suite located | ✅ | 12 files in `tests/` |
| Full suite run (not reduced) | ✅ | All 12 files run together |
| Exact files reported | ✅ | Listed in report and regression log |
| Test count reported | ✅ | 377 tests |
| Command reported | ✅ | `npx vitest run <12 files>` |
| Exit code reported | ✅ | 0 |
| No reduced command labeled full | ✅ | Actual full suite |

## Full Validation

| Validation | Status | Exit Code |
|---|---|---|
| tsc `--noEmit` | ✅ Clean | 0 |
| ESLint | ✅ 0 errors, 48 warnings | 0 |
| Full Vitest | ✅ 1417/1417 | 0 |
| Mission015-specific tests | ✅ All pass | 0 |
| Mission006+007 regression | ✅ 377/377 | 0 |
| Next.js production build | ✅ | 0 |
| npm audit | ⚠️ 2 vulns (disclosed) | 1 |
| Dependency tree prod vs dev | ✅ Saved | 0 |
| Synthetic benchmark | ✅ Non-empty results | 0 |
| Protected Mission006 hash | ✅ Unchanged | — |
| Migration filename-to-hash | ✅ All 40 match | — |
| Cross-spawn critical disclosed | ✅ | — |
| Minimatch low disclosed | ✅ | — |
| npm audit not claimed clean | ✅ | — |
