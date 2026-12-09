# Mission015 Round 6 — Changed Files Inventory

## Source Files Modified

| File | Change | Description |
|------|--------|-------------|
| `src/lib/jobs/mission15/source-metrics.ts` | Modified | Added `sourceCohortKey()` function, `SourceCohortMembership` type, `inCohortForSource()` composite-key logic in Step 2 and Step 5. Added record-derived source entries in `bySource` for non-snapshot windows. Added finalization of `uniqueRecords` to 0 when cohort membership is available. |
| `src/lib/jobs/mission15/guardrails.ts` | Modified | Extended `RevocationState` with `version`, `loadedAt`, `providerId` metadata. Added `RevocationRepository` interface. Added `NoopRevocationRepository` class. Added `validateRevocationState()` function. Added `MAX_REVOCATION_STALENESS_MS` constant. Added `'BLOCKED_REVOCATION'` to `GuardrailResult.code` union. Updated `createRevocationState()` to accept providerId and version parameters. |
| `src/lib/jobs/mission15/ingestion-orchestrator.ts` | Modified | Replaced `revocationState` constructor property with optional `revocationRepository`. Added revocation repository loading and validation gate before any adapter operation. Loads revocation state from repository, validates provider ID, version, and freshness. Blocks with `BLOCKED_REVOCATION` code on missing/unavailable/throwing/malformed/stale repository. |

## Test Files Modified

| File | Change | Description |
|------|--------|-------------|
| `tests/mission15-metrics-windows.test.ts` | Modified | Updated cohort membership keys to use `sourceCohortKey()` composite format. |
| `tests/mission15-round4-adversarial.test.ts` | Modified | Updated cohort membership key to use `sourceCohortKey()` composite format. |
| `tests/mission15-round5-adversarial.test.ts` | Modified | Updated all cohort membership keys to use `sourceCohortKey()` composite format. |
| `tests/mission15-checkpoint-safety.test.ts` | Modified | Replaced `revocationState: createRevocationState()` with `revocationRepository` mock. |
| `tests/mission15-orchestrator-accounting.test.ts` | Modified | Replaced `revocationState: createRevocationState()` with `revocationRepository` mock. |
| `tests/mission15-orchestrator.test.ts` | Modified | Replaced `revocationState: createRevocationState()` with `revocationRepository` mock. |

## Test Files Created

| File | Description |
|------|-------------|
| `tests/mission15-round6-adversarial.test.ts` | 26 tests covering Defect 1 (source-specific cohort membership: 10 tests) and Defect 2 (authoritative revocation: 16 tests). |

## Files NOT Modified

- `src/lib/jobs/match.ts` — Protected Mission006 engine, SHA256 verified unchanged.
- `supabase/migrations/*.sql` — All 40 migration files unmodified.
- All other Mission015 source files.
