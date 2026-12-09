# Mission015 Round 6 — Executive Report

## Context

Mission015 Review Correction Round 6 addresses three defects identified
during the Round 5 review that was NOT accepted. This round fixes only
those three defects and does NOT start Mission016.

## Defects Fixed

### Defect 1 — Source-specific cohort membership

**Problem:** The previous implementation keyed cohort membership by
`dedupe_key` alone, meaning a canonical record's participation in
Provider A's run could incorrectly imply participation in Provider B's
run merely because B appeared in the record's provenance.

**Fix:** Replaced `Map<dedupe_key, runIds>` with composite
`(sourceId, dedupeKey)` membership via the new `sourceCohortKey()`
function. A canonical record contributes to a provider's unique count
ONLY if that provider's representation is in the selected run/window.
Provider A participation never implies Provider B participation.

**Files changed:** `src/lib/jobs/mission15/source-metrics.ts`

**Key changes:**
- Added `sourceCohortKey(sourceId, dedupeKey)` → `${sourceId}::${dedupeKey}`
- Added `SourceCohortMembership = Map<string, string[]>` type
- Replaced `inCohort(record)` with `inCohortForSource(record, sourceId)`
- Step 2: per-source counting now checks composite keys
- Step 5: global unique count checks per-source membership
- Added record-derived source entries in `bySource` for non-snapshot
  windows (so providers in provenance but not in runs get 0, not missing)
- Finalize `uniqueRecords` to 0 when cohort membership is available
  but no records contributed

**Tests:** 10 adversarial tests covering: composite key format, A
participates/B in provenance but not participating, both A+B participate
same record, A in one run B in excluded run, missing membership →
unavailable, no overcounting, population labels, snapshot and cumulative
windows.

### Defect 2 — Authoritative revocation repository

**Problem:** The orchestrator accepted a caller-supplied `revocationState`
constructor property. An empty state provided by the caller could be
accepted as proof that nothing had been revoked, without any loading
from an authoritative source.

**Fix:** Implemented explicit `RevocationRepository` interface analogous
to `FulfilmentRepository`. The orchestrator now loads revocation state
from the configured repository BEFORE any adapter initialization,
health check, fetch, or persistence.

**Files changed:** `src/lib/jobs/mission15/guardrails.ts`,
`src/lib/jobs/mission15/ingestion-orchestrator.ts`

**Key changes:**
- `RevocationState` extended with `version`, `loadedAt`, `providerId`
  metadata fields
- `RevocationRepository` interface with `loadRevocationState(providerId)`
- `NoopRevocationRepository` class that throws (used when no durable
  implementation exists — operations are explicitly blocked)
- `validateRevocationState()` function: validates provider ID, version,
  freshness (10-minute staleness window)
- `MAX_REVOCATION_STALENESS_MS = 10 * 60 * 1000` (10 minutes)
- Orchestrator: loads revocation state from repository, validates it,
  blocks with `BLOCKED_REVOCATION` code on: missing repository,
  repository throws, malformed state, wrong provider, wrong version,
  stale state
- `'BLOCKED_REVOCATION'` added to `GuardrailResult.code` union
- Caller-supplied empty state is NOT accepted as proof

**Tests:** 16 adversarial tests covering: missing revocation, no entry
for source, clean state allows, revocation overrides ALLOWED, revocation
overrides fulfilled CONDITIONAL, filterSearchable with/without revocation,
multi-source requirement, repository interface, NoopRevocationRepository
throws, provider mismatch, version mismatch, stale state, valid state.

### Defect 3 — Migration provenance comparison

**Problem:** The Round 3 protected value `f7395af0...` was documented
as a 50-file inventory, while the actual count was 40 files. This
discrepancy was not reconciled.

**Fix:** Retrieved prior-round evidence and performed per-file SHA256
comparison across all inventories.

**Findings:**
- All 40 per-file SHA256 hashes are IDENTICAL across pre-Mission007
  baseline, Round 4, Round 5, and Round 6
- No additions, deletions, renames, or content changes
- The `f7395af0...` value is NOT a 50-file inventory — it is the
  **concatenation digest** (Method B) of the same 40 files, computed
  as `find ... | sort | xargs cat | sha256sum`
- The `a70a42b4...` value is the **sorted sha256sum digest** (Method A)
  of the same 40 files, computed as `find ... | sort | xargs sha256sum | sha256sum`
- Both are valid digests of the same 40 files using different algorithms
- The 40-vs-50 discrepancy is RESOLVED — it was a digest-algorithm
  difference, not a file-count difference
- Round 4 EXECUTIVE-REPORT.md cited `c7bd356b...` which matches neither
  method — documented as a documentation error in that report

**Files:** `checkpoints/mission15-review-round6/MIGRATION-INVENTORY.txt`,
`checkpoints/mission15-review-round6/MIGRATION-COMPARISON-REPORT.md`

## Validation Results

| Validation | Result |
|-----------|--------|
| `tsc --noEmit` | Exit 0, no errors |
| ESLint | Exit 0, 0 errors, 41 warnings |
| Vitest (full) | Exit 0, 1379/1379 tests passed, 101 test files |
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

Located at `checkpoints/mission15-review-round6/` with ZIP at
`checkpoints/mission15-review-round6-evidence.zip`.
