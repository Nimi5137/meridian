# Mission015 Round 7 — Changed Files Inventory

## Source Files Modified

| File | Change | Description |
|------|--------|-------------|
| `src/lib/jobs/mission15/source-metrics.ts` | Modified | **Defect 1:** Replaced `SourceCohortMembership = Map<string,string[]>` with `SourceCohortMembership` interface containing `entries: Map<string,string[]>` and `isComplete: boolean`. Added `validateCohortMembership()` function. Rewrote Step 2 cohort counting to use three-state `checkCohortForSource()` ('in'/'out'/'unknown'). Removed the blanket `null → 0` finalization. Added counting for snapshot/cumulative windows without cohort. Updated Step 5 global unique count to require complete cohort (null if any 'unknown' status). Updated population labels to explicitly state 'unavailable' when completeness is not proven. |
| `src/lib/jobs/mission15/guardrails.ts` | Modified | **Defect 2:** Added `EXPECTED_REVOCATION_VERSION` constant (independently configured, not from state). Added `isValidPermissionDimension()` helper. Rewrote `validateRevocationState()` to: use independent version constant (fixing tautological comparison), reject future timestamps, reject invalid permission dimensions, validate dimension values against `ALL_PERMISSION_DIMENSIONS`. Removed default empty revocation from `PermissionEnforcer` constructor (now required parameter). |
| `src/lib/jobs/mission15/ingestion-orchestrator.ts` | Modified | **Defect 2:** Updated `validateRevocationState()` call to use new 3-argument signature (removed tautological `revocation.version` parameter). |

## Test Files Modified

| File | Change | Description |
|------|--------|-------------|
| `tests/mission15-metrics-windows.test.ts` | Modified | Updated cohort membership to new `SourceCohortMembership` interface format (`{ entries: Map, isComplete: true }`). |
| `tests/mission15-round4-adversarial.test.ts` | Modified | Updated cohort membership to new format. |
| `tests/mission15-round5-adversarial.test.ts` | Modified | Updated all cohort membership to new format. |
| `tests/mission15-round6-adversarial.test.ts` | Modified | Updated cohort membership to new format. Updated `validateRevocationState()` calls to 3-argument signature. Fixed version mismatch test to use wrong version in state. |
| `tests/mission15-checkpoint-safety.test.ts` | Modified | (No changes needed — uses `revocationRepository` mock from Round 6.) |
| `tests/mission15-orchestrator-accounting.test.ts` | Modified | (No changes needed — uses `revocationRepository` mock from Round 6.) |
| `tests/mission15-orchestrator.test.ts` | Modified | (No changes needed — uses `revocationRepository` mock from Round 6.) |

## Test Files Created

| File | Description |
|------|-------------|
| `tests/mission15-round7-adversarial.test.ts` | 39 tests covering Defect 1 (cohort completeness: 16 tests) and Defect 2 (trusted revocation: 23 tests). |

## Files NOT Modified

- `src/lib/jobs/match.ts` — Protected Mission006 engine, SHA256 verified unchanged.
- `supabase/migrations/*.sql` — All 40 migration files unmodified.
- All other Mission015 source files.
