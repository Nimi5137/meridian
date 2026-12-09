# Mission015 Review Round 8 — Implementation Details

**Date:** 2026-12-07

## Files Changed

### Source Files

1. **`src/lib/jobs/mission15/source-metrics.ts`** — Defect 1
   - Removed `SourceCohortMembership` interface and `validateCohortMembership()`.
   - Added `CohortCoverageLedger` interface with fields:
     - `providerId: string` — exact provider/source
     - `window: MetricWindow` — selected run or time window
     - `expectedRecordKeys: Set<string>` — record population
     - `completedRunIds: Set<string>` — completed runs in window
     - `coverageEntries: Map<string, string[]>` — coverage scope
   - Added `deriveCohortCompleteness(ledger)` → `{ isComplete: boolean, error: string | null }`.
     Internal checks: structural validation, all coverage keys in expectedRecordKeys,
     all expected keys have coverage entries, all run IDs in completedRunIds, no
     duplicate run IDs, run ID providers match ledger.providerId.
   - Changed `ComputeSourceMetricsOptions.cohortMembership` → `cohortLedgers?: Map<string, CohortCoverageLedger>`.
   - Step 2 rewritten: per-provider `providerCohortStatus` map with 'complete'/'incomplete'/'invalid'/'missing'.
   - Added window kind match check (ledger.window.kind === window.kind).
   - Added subset check: ledger.completedRunIds ⊆ filtered runs.
   - Added superset check: all filtered runs for provider ⊆ ledger.completedRunIds.
   - Step 5: global unique count requires ALL providers' ledgers complete.
   - `checkCohortForSource()` returns 'in'|'out'|'unknown'.

2. **`src/lib/jobs/mission15/guardrails.ts`** — Defect 2
   - Added `TrustedRevocationSnapshot` interface (branded with module-private symbol).
   - Added `TRUSTED_REVOCATION_BRAND = Symbol('trusted-revocation-snapshot')` (module-private).
   - Added `loadTrustedRevocation(repo, providerId, nowMs?)` — loads, validates, brands via
     `Object.defineProperty` with non-enumerable symbol property.
   - Added `isTrustedRevocationSnapshot(value)` — runtime brand check.
   - `PermissionEnforcer` constructor: requires `TrustedRevocationSnapshot`, throws on non-trusted.
   - `applyGuardrail()` accepts `TrustedRevocationSnapshot`, checks brand.

3. **`src/lib/jobs/mission15/ingestion-orchestrator.ts`** — Defect 2
   - Calls `loadTrustedRevocation(revocationRepo, registration.id, Date.now())`.
   - Fails closed `BLOCKED_REVOCATION` on missing repo or error.

4. **`src/lib/jobs/mission15/search-readiness.ts`** — Defect 2
   - All functions accept `TrustedRevocationSnapshot`.
   - `isLegallyDisplayable()` fails closed if `revocationBySource` missing or any source lacks trusted snapshot.

### Test Files

5. **`tests/mission15-metrics-windows.test.ts`** — Rewritten for `CohortCoverageLedger`/`cohortLedgers` API.
6. **`tests/mission15-provenance-display.test.ts`** — Fixed: async `emptyRevocation`, unique `_rev` variable names, `TrustedRevocationSnapshot` types.
7. **`tests/mission15-condition-fulfilment.test.ts`** — Fixed: async callbacks, `TrustedRevocationSnapshot` types.
8. **`tests/mission15-permission-enforcement.test.ts`** — Fixed: async callbacks, `trustedRevocation()` helper.
9. **`tests/mission15-round4-adversarial.test.ts`** — Fixed: `cohortLedgers` API, `TrustedRevocationSnapshot` types, async callbacks, `CohortCoverageLedger` import.
10. **`tests/mission15-round5-adversarial.test.ts`** — Fixed: `cohortLedgers` API, `TrustedRevocationSnapshot` types, async callbacks.
11. **`tests/mission15-round6-adversarial.test.ts`** — Fixed: `cohortLedgers` API, `TrustedRevocationSnapshot` types, async callbacks, per-provider ledgers.
12. **`tests/mission15-round7-adversarial.test.ts`** — Fully rewritten for new `CohortCoverageLedger`/`cohortLedgers` API + 10 Defect 1 adversarial scenarios + Defect 2 trusted revocation tests.
13. **`tests/mission15-search-permissions.test.ts`** — Fixed: `TrustedRevocationSnapshot` types, async `emptyRevocation`.
14. **`tests/mission15-search-readiness.test.ts`** — Fixed: `TrustedRevocationSnapshot` types, async callbacks.

## Key Technical Decisions

### Brand Symbol Implementation

The `TrustedRevocationSnapshot` brand is a module-private `Symbol`. The brand is
set via `Object.defineProperty` with `enumerable: false`, making it invisible to
`Object.keys()` and `JSON.stringify()`. The `isTrustedRevocationSnapshot()` check
accesses the symbol property directly. This prevents callers from creating a
valid-looking trusted snapshot by copying fields or setting properties.

### Window Kind Matching

The ledger's `window.kind` must exactly match the metrics `window.kind`. A ledger
for a 'window' type when metrics uses 'run' is rejected as invalid. This prevents
coverage evidence from being applied to the wrong temporal scope.

### Run ID Subset + Superset Checks

- **Subset:** Every run ID in the ledger's `completedRunIds` must exist in the
  filtered runs. A ledger claiming a run that wasn't in the selected window is
  invalid.
- **Superset:** Every filtered run for the provider must be accounted for in the
  ledger's `completedRunIds`. A ledger omitting a completed run is incomplete.

### Completeness Derivation

`deriveCohortCompleteness()` checks the ledger's evidence against itself:
1. Structural validation (providerId, window, sets, map).
2. All coverage keys are in expectedRecordKeys.
3. All expectedRecordKeys have coverage entries.
4. All run IDs in coverage are in completedRunIds.
5. No duplicate run IDs.
6. Run ID providers match ledger.providerId.

If any check fails, `isComplete` is `false` with an error message.

## Known Limitations

- **Revocation verification blocked:** No genuine authoritative durable revocation
  repository exists in this workspace. Ingestion and display operations requiring
  revocation verification remain blocked until such a repository is available.
  No fake durable implementation was created, and no mock was treated as authoritative.
- **40-vs-50 migration discrepancy:** UNRESOLVED. The 40-file inventory is
  verified and reproducible. The 50-file baseline from earlier rounds could not
  be independently verified from the current workspace.
- **npm audit:** Exit code 1 with 2 vulnerabilities (cross-spawn critical
  dev-only, minimatch low dev-only). Both are in dev dependencies and do not
  affect production. Disclosed, not concealed.
