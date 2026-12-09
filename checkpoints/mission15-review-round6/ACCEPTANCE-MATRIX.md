# Mission015 Round 6 — Acceptance Matrix

## Defect 1: Source-specific cohort membership

| # | Acceptance Criterion | Status | Evidence |
|---|---------------------|--------|----------|
| 1.1 | Cohort membership uses composite (sourceId, dedupeKey) keys | ✅ PASS | `sourceCohortKey()` in `source-metrics.ts`, tests assert composite key format |
| 1.2 | A record contributes to a provider's unique count only if THAT provider's representation is in the selected run/window | ✅ PASS | `inCohortForSource()` checks composite keys; test "Provider A participates; B in provenance but not in run" |
| 1.3 | Provider A participation never implies Provider B participation | ✅ PASS | Test "Provider A participates; B in provenance but not in run — B gets no unique count" |
| 1.4 | Multi-provider records counted once per participating provider | ✅ PASS | Test "Both A and B participate in the same canonical record — each gets one unique count" |
| 1.5 | A in one run, B in excluded run — B gets no count | ✅ PASS | Test "A participates in selected run; B participates in excluded run" |
| 1.6 | Missing/incomplete/malformed membership → null unique counts | ✅ PASS | Test "Missing source-specific membership produces unavailable metrics" |
| 1.7 | No overcounting for multiple provenance links from same provider | ✅ PASS | Test "A canonical record with multiple provenance links is not overcounted" |
| 1.8 | Labels accurately describe raw/unique populations | ✅ PASS | Tests for population labels (raw/unique available, unavailable) |
| 1.9 | Snapshot and cumulative windows work without cohort membership | ✅ PASS | Tests for snapshot and cumulative windows |

## Defect 2: Authoritative revocation repository

| # | Acceptance Criterion | Status | Evidence |
|---|---------------------|--------|----------|
| 2.1 | Explicit `RevocationRepository`/provider interface exists | ✅ PASS | `RevocationRepository` interface in `guardrails.ts` |
| 2.2 | Orchestrator loads revocation state from repository BEFORE adapter init/health check/fetch/persistence | ✅ PASS | `runProvider()` loads from `revocationRepository` before `applyGuardrail` |
| 2.3 | Absent repository → block operation | ✅ PASS | Code returns `BLOCKED_REVOCATION` when `revocationRepository` is undefined |
| 2.4 | Unavailable/throwing repository → block operation | ✅ PASS | Try/catch around `loadRevocationState()`, returns `BLOCKED_REVOCATION` |
| 2.5 | Malformed state → block operation | ✅ PASS | `validateRevocationState()` checks revokedDimensions, version, loadedAt, providerId |
| 2.6 | Stale state → block execution | ✅ PASS | 10-minute freshness window; test "validateRevocationState rejects stale state" |
| 2.7 | Caller-supplied empty state NOT accepted as proof | ✅ PASS | `revocationState` removed from `OrchestratorOptions`; only repository accepted |
| 2.8 | Provider ID validated | ✅ PASS | `validateRevocationState()` checks `state.providerId === expectedProviderId` |
| 2.9 | All required permission dimensions validated | ✅ PASS | Revocation overrides ALLOWED and CONDITIONAL grants |
| 2.10 | Revocation overrides ALLOWED grants | ✅ PASS | Test "Revocation overrides ALLOWED grants" |
| 2.11 | Revocation overrides fulfilled CONDITIONAL grants | ✅ PASS | Test "Revocation overrides fulfilled CONDITIONAL grants" |
| 2.12 | Display/search paths load from trusted source | ✅ PASS | `isLegallyDisplayable` and `filterSearchable` accept revocation map; fail closed when missing |
| 2.13 | No adapter initializes or fetches before revocation gate succeeds | ✅ PASS | Revocation loading and validation occur before `applyGuardrail` and any adapter call |
| 2.14 | Version mechanism exists | ✅ PASS | `version` field in `RevocationState`, validated by `validateRevocationState()` |
| 2.15 | Tests for missing/unavailable/throwing/malformed/stale/wrong-provider/revoked-dimensions/clean | ✅ PASS | 16 tests in Round 6 adversarial suite |

## Defect 3: Migration provenance comparison

| # | Acceptance Criterion | Status | Evidence |
|---|---------------------|--------|----------|
| 3.1 | Prior-round evidence retrieved | ✅ PASS | Pre-Mission007 baseline, Round 4, Round 5 inventories |
| 3.2 | Exact sorted filenames compared | ✅ PASS | All 40 filenames identical |
| 3.3 | Individual SHA256 compared | ✅ PASS | All 40 per-file hashes IDENTICAL across all inventories |
| 3.4 | Additions identified | ✅ PASS | None found |
| 3.5 | Deletions identified | ✅ PASS | None found |
| 3.6 | Renames identified | ✅ PASS | None found |
| 3.7 | Content changes identified | ✅ PASS | None found |
| 3.8 | Line-ending/path-ordering/digest-algorithm differences identified | ✅ PASS | LF line endings confirmed; path sorting confirmed; two digest algorithms documented |
| 3.9 | Aggregates recomputed with documented deterministic method | ✅ PASS | Both Method A and Method B documented and computed |
| 3.10 | `f739...` NOT described as 50-file unless inventory proves it | ✅ PASS | Documented as Method B concatenation digest of 40 files |
| 3.11 | Round 4 executive report not inferred as sole explanation | ✅ PASS | Per-file comparison performed independently; documentation error documented |
| 3.12 | If prior inventory unrecoverable, state unresolved | N/A | Prior inventory was recoverable |
| 3.13 | All migration files preserved exactly | ✅ PASS | All 40 files byte-for-byte identical |

## Validation

| # | Validation | Status | Result |
|---|-----------|--------|--------|
| V1 | tsc --noEmit | ✅ PASS | Exit 0 |
| V2 | ESLint (exit code + warning count) | ✅ PASS | Exit 0, 0 errors, 41 warnings |
| V3 | Full Vitest (exact test/file counts) | ✅ PASS | 1379/1379 tests, 101 files |
| V4 | Mission006+007 regression | ✅ PASS | match.test.ts: 2/2 tests |
| V5 | Mission015 tests | ✅ PASS | All Mission015 test files pass |
| V6 | Next.js production build | ✅ PASS | Exit 0 |
| V7 | npm audit JSON + dependency tree | ✅ PASS | Exit 1 (disclosed: cross-spawn critical, minimatch low) |
| V8 | Benchmark (synthetic/in-memory, non-empty, labeled) | ✅ PASS | 10000 raw, 1988 unique, 17513 rec/sec |
| V9 | Exact Mission006 protected hash | ✅ PASS | EXACT MATCH |
| V10 | Full migration inventory and comparison | ✅ PASS | 40 files, all identical |
| V11 | Known vulnerabilities disclosed | ✅ PASS | cross-spawn (critical, dev-only), minimatch (low, dev-only) |

## Evidence Package

| # | Criterion | Status |
|---|-----------|--------|
| E1 | Source snapshots | ✅ PASS | 7 files in `source/` |
| E2 | All tests | ✅ PASS | 7 test files in `tests/` |
| E3 | Validation logs with commands/exit codes | ✅ PASS | `logs/` directory |
| E4 | npm audit JSON | ✅ PASS | `npm-audit.json` |
| E5 | Dependency tree | ✅ PASS | `dependency-tree.txt` |
| E6 | Benchmark script + output | ✅ PASS | `benchmarks/` |
| E7 | Migration inventories/comparison report | ✅ PASS | `MIGRATION-INVENTORY.txt`, `MIGRATION-COMPARISON-REPORT.md` |
| E8 | Protected hash record | ✅ PASS | `PROTECTED-HASHES.txt` |
| E9 | SHA256 manifest (count = actual files) | ✅ PASS | 31 entries covering 31 files |
| E10 | Executive report | ✅ PASS | `EXECUTIVE-REPORT.md` |
| E11 | Acceptance matrix | ✅ PASS | `ACCEPTANCE-MATRIX.md` |
| E12 | Implementation details | ✅ PASS | `IMPLEMENTATION-DETAILS.md` |
| E13 | Changed-files inventory | ✅ PASS | `CHANGED-FILES.md` |
| E14 | ZIP opens and contents match manifest | ✅ PASS | Verified |
