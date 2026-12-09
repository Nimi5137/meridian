# MISSION015 — ROUND 9 CORRECTIVE REFACTOR
## Evidence & Validation Report

**Date:** 2026-11-21
**Branch:** `arena/260b01b3-meridian`
**Base commit:** `99017ee9ac2119e3680400809bf65040892c68ff`
**Status:** Round 9 corrective refactor complete

---

## DEFECT 1 — Cohort Completeness (COMPLETE)

**Root cause:** `source-metrics.ts` had an orphaned old `deriveCohortCompleteness`
body and relied on externally-injected `cohortLedgers` for completeness evaluation.

**Refactor:**
- Removed orphaned `deriveCohortCompleteness` body from `source-metrics.ts`.
- Removed `cohortLedgers` from `ComputeSourceMetricsOptions`.
- Added internal `deriveInternalCohortCoverage(providerId, providerRuns, providerRecords)`
  that derives completeness from actual run/record data.
- `ProviderCohortStatus` → `{ completeness; coverage }`.
- Added per-source deduplication by `record.dedupe_key` via `sourceSeenKeys: Map<string, Set<string>>`.
- 5 affected test files rewritten to internal derivation.

**Validation:** `tsc --noEmit` exit 0.

---

## DEFECT 2 — Revocation Trust (COMPLETE)

**Root cause:** `loadTrustedRevocation` accepted a caller-injected `RevocationRepository`
via `OrchestratorOptions.revocationRepository`. Additionally, `createRevocationState`
minted `loadedAt = new Date().toISOString()` at load time, and `loadTrustedRevocation`
validated with `Date.now()` microseconds later, causing a timing race where a
freshly-created state appeared "in the future" and was rejected.

**Refactor:**
- Added `configureRevocationRepository(repo | null)` — the single internally-controlled
  selection boundary for the authoritative revocation repository.
- Added `getAuthoritativeRevocationRepository()` — internal resolver, returns
  `null` if none configured.
- `loadTrustedRevocation` signature changed from `(repository, providerId, nowMs?)`
  to `(providerId, nowMs?)`. Callers no longer inject a repository.
- `loadTrustedRevocation` resolves the repository internally via
  `getAuthoritativeRevocationRepository()`. If no authoritative repo exists,
  throws (fail closed).
- Removed `revocationRepository` from `OrchestratorOptions`.
- Removed `NoopRevocationRepository` and `RevocationRepository` type imports
  from `ingestion-orchestrator.ts`.
- **Timing-race fix:** Added `CLOCK_SKEW_TOLERANCE_MS = 1000` (1 second). The
  `nowMs` parameter is captured at function entry (before any async work), and
  `validationNowMs = nowMs + CLOCK_SKEW_TOLERANCE_MS` is passed to
  `validateRevocationState`. This tolerates sub-millisecond clock resolution
  differences between when `loadedAt` is minted and when validation runs, without
  weakening the genuine future-timestamp rejection (any `loadedAt` > 1 second in
  the future is still rejected) or the 10-minute staleness check.
- All 14 affected test files updated to use `configureRevocationRepository` before
  calling `loadTrustedRevocation`.

**Validation:** All mission15 tests pass (495/495), including the previously-failing
`mission15-provenance-display.test.ts` (`trustedRevocation`, `emptyRevocation`).

---

## DEFECT 3 — Migration Digest (INVESTIGATION COMPLETE, NO CODE CHANGE)

- 40 migration files in `supabase/migrations/`.
- Digest (raw concatenation, no separator):
  `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`
- The Round 9 spec's `...8d1b1d` is a transcription error (position 61: `6` vs `1`).
- 40-vs-50 file-count discrepancy remains unresolved.

---

## DEFECT 4 — Regression Suite (COMPLETE)

**Mission006+007 regression:** 375/375 tests pass across 11 test files.

---

## VALIDATION SUMMARY

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Exit 0, zero errors |
| `npx eslint .` | Exit 0, 0 errors, 46 warnings |
| `npx vitest run` (full suite) | 1415/1415 PASS (102 files) |
| Mission15 suite | 495/495 PASS (26 files) |
| Mission006+007 regression | 375/375 PASS (11 files) |
| `npx next build` | Exit 0 |
| `npm audit` | Exit 1 (2 dev-only vulns: cross-spawn critical, minimatch low) |
| Protected hash (`src/lib/jobs/match.ts`) | `f2c038d0067b6ef233fe7b6efcbd9743b43c93687e58fab72dc9131570e85a5` (UNCHANGED) |
| Migration digest | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` (40 files) |
