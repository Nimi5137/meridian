# Mission015 Round 7 — Executive Report

## Date
2026-12-07

## Context

Mission015 Review Correction Round 7 addresses three defects identified
during the Round 6 review that was NOT accepted. This round fixes only
those three defects and does NOT start Mission016.

## Defects Fixed

### Defect 1 — Cohort completeness contract (not merely map presence)

**Problem:** Round 6 introduced composite `(sourceId, dedupeKey)`
membership, but a supplied map was treated as complete. Missing entries
became zero counts, and the finalization logic converted `null` to `0`
whenever a map existed. Missing membership information was incorrectly
treated as proof of zero participation.

**Fix:** Introduced an explicit, verifiable cohort-completeness contract.

**Files changed:** `src/lib/jobs/mission15/source-metrics.ts`

**Key changes:**
- `SourceCohortMembership` changed from `Map<string,string[]>` to an
  interface with `entries: Map<string,string[]>` and `isComplete: boolean`
- Added `validateCohortMembership()` — validates composite key format,
  source IDs, dedupe keys, run ID format, run ID provider matching,
  and duplicate/ambiguous run IDs
- Replaced boolean `inCohortForSource()` with three-state
  `checkCohortForSource()` returning 'in' | 'out' | 'unknown'
- Removed blanket `null → 0` finalization
- Per-source counting: only definitive counts when ALL (record, source)
  pairs are either 'in' or 'out'. Any 'unknown' → null
- Global unique count: null if any record has 'unknown' status
- Population labels explicitly state 'unavailable' when completeness
  is not proven
- A provider with no run in the selected window reports 0 ONLY if
  `isComplete` is true. Otherwise reports null.

**Distinguished outcomes:**
- Known complete membership, no matching record: **0**
- Known complete membership, matching records: **measured count**
- Missing/partial/malformed/ambiguous membership: **null**

**Tests:** 16 adversarial tests covering all required scenarios:
complete map with known zero, partial map missing one record, partial
map missing one provider, provider with no run + complete evidence,
provider with no run + no completeness, invalid run IDs, wrong provider
membership, multi-provider record with one participating, ambiguous
entries, global unique count availability, population labels.

### Defect 2 — Revocation validation must be genuinely trusted

**Problem:** Round 6's `validateRevocationState()` had a tautological
version check (comparing `state.version` to itself). Future timestamps
were accepted. `PermissionEnforcer` retained a default empty revocation
state. Display/search paths accepted caller-supplied maps without
proving provenance.

**Fix:** Made revocation validation genuinely independent and trusted.

**Files changed:** `src/lib/jobs/mission15/guardrails.ts`,
`src/lib/jobs/mission15/ingestion-orchestrator.ts`

**Key changes:**
- Added `EXPECTED_REVOCATION_VERSION = 'v1'` constant — independently
  configured, NOT derived from the state's own version field
- `validateRevocationState()` now takes 3 arguments (state, expectedProviderId,
  nowMs) — the version is compared against the independent constant,
  making tautological comparison impossible
- Rejects future timestamps (`loadedAt > nowMs`)
- Rejects invalid timestamps
- Rejects stale timestamps (10-minute window)
- Validates permission dimensions in `revokedDimensions` against
  `ALL_PERMISSION_DIMENSIONS` — rejects unknown dimensions
- `PermissionEnforcer` constructor: removed default empty revocation
  state — revocation is now a REQUIRED parameter
- Orchestrator updated to use new 3-argument signature

**Trust model limitations:**
- The in-memory `RevocationRepository` interface does NOT provide
  cryptographic authenticity. A caller who constructs a `RevocationState`
  directly can set any `version`, `loadedAt`, or `providerId` fields.
  The validation checks FORMAT and CONSISTENCY, not authenticity.
- True trust requires a server-side boundary (e.g., a Supabase query
  or signed blob) that the client cannot forge. Since no durable
  implementation exists without a migration/hosted DB change,
  operations requiring revocation verification remain BLOCKED when
  no repository is configured.
- `NoopRevocationRepository` explicitly throws, blocking operations
  rather than accepting a forged empty state.

**Tests:** 23 adversarial tests covering: missing repository,
unavailable repository, thrown errors, malformed state, wrong provider,
wrong version, future timestamp, stale timestamp, invalid permission
dimension, revoked ALLOWED, revoked CONDITIONAL, display/search with
untrusted state, clean state from valid repository, PermissionEnforcer
requires explicit revocation.

### Defect 3 — Migration reconciliation evidence

**Problem:** Round 6's migration report claimed the 40-vs-50 discrepancy
was RESOLVED because `f739...` and `a70...` differ only by digest
algorithm. This is incorrect as a resolution — it explains two valid
digests of the same 40 files, but does NOT account for the historical
50-migration baseline (`666b7a52...`) or the Round 4 `c7bd...` value.

**Fix:** Reopened all inventories, compared exact filename-to-SHA256
mappings, recomputed all digests independently.

**Findings:**
- All 40 per-file SHA256 hashes are IDENTICAL across pre-Mission007
  baseline, Round 4, Round 5, Round 6, and Round 7
- All 40 filenames are identical — no renames detected
- `a70a42b4...` (Method A) — REPRODUCED and VERIFIED
- `f7395af0...` (Method B) — REPRODUCED and VERIFIED
- `c7bd356b...` (Round 4 EXECUTIVE-REPORT) — NOT reproducible by any
  standard method. Status: UNRESOLVED (documentation error)
- `666b7a52...` (historical 50-migration baseline) — NOT reproducible
  from current workspace. Status: UNRESOLVED (unrecoverable)
- **The 40-vs-50 discrepancy remains UNRESOLVED.** Round 6's claim
  of resolution is RETRACTED.

**Files:** `checkpoints/mission15-review-round7/MIGRATION-INVENTORY.txt`,
`checkpoints/mission15-review-round7/MIGRATION-BASELINE-PRE-MISSION007.txt`,
`checkpoints/mission15-review-round7/MIGRATION-COMPARISON-REPORT.md`

## Validation Results

| Validation | Result |
|-----------|--------|
| `tsc --noEmit` | Exit 0, no errors |
| ESLint | Exit 0, 0 errors, 41 warnings |
| Vitest (full) | Exit 0, 1418/1418 tests passed, 102 test files |
| Mission006 regression (`match.test.ts`) | Exit 0, 2/2 tests passed |
| Next.js production build | Exit 0, all routes built |
| npm audit | Exit 1 (NOT clean): 1 critical (cross-spawn, dev-only), 1 low (minimatch, dev-only) — disclosed |
| Dependency tree | Exit 0, 1004 lines |
| Benchmark | 10000 raw_fetched, 1988 distinct_canonicals, 1351 multi_provider_canonicals, 17513 records/sec, 571ms, 40.4MB heap |
| Protected hash (match.ts) | EXACT MATCH: `f2c038d0...` |
| Migration inventory | 40 files, all hashes identical across rounds |

## Known Disclosed Vulnerabilities

- **cross-spawn@7.0.6** (critical, dev-only via eslint) — NOT fixed,
  disclosed
- **minimatch@11.0.9** (low, dev-only) — NOT fixed, disclosed

These remain disclosed per constraints. npm audit is NOT labeled clean.

## Evidence Package

Located at `checkpoints/mission15-review-round7/` with ZIP at
`checkpoints/mission15-review-round7-evidence.zip`.
