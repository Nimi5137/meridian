# Mission015 Review Round 8 — Executive Report

**Date:** 2026-12-07
**Branch:** `arena/260b01b3-meridian`
**Mission:** Round 8 — fix the four defects that caused Round 7 to be rejected.

---

## Summary

Round 8 addresses the four defects identified in the Round 7 rejection:

1. **Defect 1 — Cohort completeness derived, not asserted:** Replaced the caller-
   forgeable `SourceCohortMembership.isComplete` boolean with a verifiable
   completeness contract derived from an internally-constructed
   `CohortCoverageLedger`. Completeness is checked against actual expected
   population + completed runs, not a caller-supplied boolean.

2. **Defect 2 — Remove all caller-forgeable revocation trust paths:** Added a
   runtime-branded `TrustedRevocationSnapshot` (module-private symbol brand)
   that can ONLY be created by `loadTrustedRevocation()`. `PermissionEnforcer`
   now requires a trusted snapshot and throws on plain `RevocationState`.
   All display/search functions require trusted snapshots and fail closed.

3. **Defect 3 — Correct migration evidence transcription:** Recomputed the
   migration digest directly from the 40 migration files using the exact
   documented command. All 40 per-file SHA256 hashes match the pre-Mission007
   baseline. The 40-vs-50 discrepancy remains UNRESOLVED.

4. **Defect 4 — Full Mission006+Mission007 regression:** Ran the full
   12-file/377-test regression suite. All 377 tests pass.

## Validation Results

| Validation | Result |
|---|---|
| `tsc --noEmit` | Exit 0, 0 errors |
| ESLint | Exit 0, 0 errors, 48 warnings |
| Full Vitest | 1417/1417 tests, 102 files, exit 0 |
| Mission006+007 Regression | 377/377 tests, 12 files, exit 0 |
| Next.js Production Build | Exit 0 |
| npm audit | Exit 1, 2 vulnerabilities (cross-spawn critical dev-only, minimatch low dev-only) |
| Synthetic Benchmark | Exit 0, non-empty results (synthetic/in-memory) |
| Protected hash (match.ts) | `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` — verified unchanged |
| Migration digest | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` — recomputed, matches baseline |

## Key Implementation Details

### Defect 1 — CohortCoverageLedger

- **File:** `src/lib/jobs/mission15/source-metrics.ts`
- **New interface:** `CohortCoverageLedger` with `providerId`, `window`,
  `expectedRecordKeys`, `completedRunIds`, `coverageEntries`.
- **New function:** `deriveCohortCompleteness(ledger)` — checks internal
  consistency: structural validation, all coverage keys in expectedRecordKeys,
  all expected keys have coverage, all run IDs in completedRunIds, no duplicate
  run IDs, run ID providers match ledger.providerId.
- **New option:** `ComputeSourceMetricsOptions.cohortLedgers?: Map<string,
  CohortCoverageLedger>` (keyed by providerId).
- **Step 2:** Window kind must match between ledger and metrics window. Ledger's
  completedRunIds must be a subset AND superset of filtered runs for the
  provider (all filtered runs accounted for).
- **Distinguish:** complete+zero → `0`; complete+matching → measured count;
  missing/partial/inconsistent/malformed/unverifiable → `null`.

### Defect 2 — Trusted Revocation

- **File:** `src/lib/jobs/mission15/guardrails.ts`
- **New interface:** `TrustedRevocationSnapshot` — branded with module-private
  `TRUSTED_REVOCATION_BRAND` symbol (set via `Object.defineProperty`,
  non-enumerable).
- **New function:** `loadTrustedRevocation(repo, providerId, nowMs?)` — the ONLY
  way to create a trusted snapshot. Loads, validates, brands.
- **New function:** `isTrustedRevocationSnapshot(value)` — runtime brand check.
- **PermissionEnforcer:** Constructor requires `TrustedRevocationSnapshot`,
  throws on non-trusted.
- **File:** `src/lib/jobs/mission15/ingestion-orchestrator.ts` — calls
  `loadTrustedRevocation()`, fails closed `BLOCKED_REVOCATION`.
- **File:** `src/lib/jobs/mission15/search-readiness.ts` — all functions
  accept `TrustedRevocationSnapshot`, runtime brand check, fail closed.

### Defect 3 — Migration Digest

- Recomputed `cat $(ls supabase/migrations/*.sql | sort) | sha256sum`.
- Digest: `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`
- All 40 per-file hashes verified against pre-Mission007 baseline.
- 40-vs-50 discrepancy: UNRESOLVED.

### Defect 4 — Regression

- 12 files, 377 tests, all passed.
- Files: match.test.ts, mission06-adversarial-suite.test.ts,
  mission06-bare-skill-conflicts.test.ts, mission06-canonical-contradiction.test.ts,
  mission06-context-separation.test.ts, mission06-evidence-guard.test.ts,
  mission06-negation-contractions.test.ts, mission06-requirement-extraction.test.ts,
  mission06-round3-skill-and-negation-scope.test.ts,
  mission06-round4-skill-level-attitude-compound.test.ts,
  mission06-round5-years-predicate-context.test.ts, mission07-integration.test.ts.

## Constraints Honored

- No Supabase migration files modified, created, deleted, renamed, or reordered.
- No hosted database operations, `supabase db push`, or migration application.
- No Stripe/billing/subscriptions/deployment/production changes.
- No real API calls or credentials.
- No push/merge/publish.
- `src/lib/jobs/match.ts` SHA256 unchanged: `f2c038d0...`.
- No fake durable revocation repository. No public helper to mint trusted
  snapshots. Ingestion and display requiring revocation verification remain
  blocked until a genuine authoritative repository is available.

## Evidence Package

- Location: `checkpoints/mission15-review-round8/`
- 31 files total, SHA256 manifest covers all files except itself.
- ZIP: `checkpoints/mission15-review-round8-evidence.zip`
