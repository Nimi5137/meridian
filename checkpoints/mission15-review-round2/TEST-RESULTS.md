# Mission015 Review Round 2 — Test Results

**Date:** 2026-12-07

## Summary

| Suite | Files | Tests | Exit Code | Status |
|---|---|---|---|---|
| Full Vitest | 93 | 1185 | 0 | PASS |
| Mission015 | 16 | 237 | 0 | PASS |
| Mission006+007 | 2 | 6 | 0 | PASS |

## Mission015 Test Files

| Test File | Tests | Round 2 Change |
|---|---|---|
| `mission15-orchestrator-accounting.test.ts` | 11 | NEW — cumulative counting, checkpoint accounting, retry idempotency, permission enforcement, completedAt |
| `mission15-permission-enforcement.test.ts` | 20 | NEW — all 10 dimensions, UNKNOWN/PROHIBITED/ALLOWED/CONDITIONAL, revocation, enforcer.guard, independence |
| `mission15-search-permissions.test.ts` | 28 | NEW — user_facing_display, commercial_use, deep_linking, application_facilitation, ai_processing, derived_data, redistribution |
| `mission15-source-metrics.test.ts` | 26 | EXTENDED — +16 tests for cost bulk gating, freshness averages, lastSuccessfulCrawl, global unique count, validation rates |
| `mission15-dedupe-metrics.test.ts` | 9 | Unchanged |
| `mission15-search-readiness.test.ts` | — | Unchanged |
| `mission15-ingestion-boundary.test.ts` | — | Unchanged |
| `mission15-permissions.test.ts` | — | Unchanged |
| `mission15-adapter-contract.test.ts` | 8 | Unchanged |
| `mission15-provider-registry.test.ts` | 12 | Unchanged |
| `mission15-dedupe-layer.test.ts` | 13 | Unchanged |
| `mission15-persistence.test.ts` | 13 | Unchanged |
| `mission15-lifecycle.test.ts` | 20 | Unchanged |
| `mission15-job-model.test.ts` | 9 | Unchanged |

**Total Mission015 tests: 237** (up from 190 in Round 1, +47 new tests)

## New Test Coverage (Round 2)

### Orchestrator Accounting (11 tests)
- Counts accumulate cumulatively across 3+ pages (not overwritten)
- recordsProcessed increases cumulatively after each page
- Resume preserves prior cumulative count
- Failed page does not advance checkpoint
- Retry does not double-count committed records in the store
- Permission enforcement at boundary (commercial_use blocks, full_description_storage blocks, all satisfied permits)
- completedAt on successful completion
- completedAt null on blocked run
- completedAt null on partial run

### Permission Enforcement (20 tests)
- Each dimension blocks when UNKNOWN (10 dimensions × 1 test)
- Each dimension blocks when PROHIBITED (10 dimensions × 1 test)
- Each dimension permits when ALLOWED (10 dimensions × 1 test)
- CONDITIONAL permits but surfaces conditions
- isDimensionBlocked returns true for UNKNOWN and PROHIBITED
- isDimensionPermitted returns true only for ALLOWED/CONDITIONAL
- Revocation blocks operation
- Reinstated dimension permits again
- Revocation of one dimension does not block another
- guard runs operation when eligible
- guard skips operation when blocked
- guard skips operation when revoked
- Ingestion requires all dimensions
- deep_linking independent of application_facilitation
- application_facilitation independent of deep_linking
- ai_processing and derived_data independent
- applyGuardrail ELIGIBLE/BLOCKED/CONDITIONAL
- Fail closed on missing profile entries

### Search Permissions (28 tests)
- user_facing_display blocks when PROHIBITED/UNKNOWN
- user_facing_display permits when ALLOWED
- Fail closed on missing profile
- commercial_use blocks commercial display when PROHIBITED/UNKNOWN
- commercial_use permits when ALLOWED
- Non-commercial display does NOT check commercial_use
- Commercial display requires BOTH user_facing_display AND commercial_use
- filterSearchable excludes/includes for commercial use
- canDeepLink blocks/permits/fails closed
- canDeepLink independent of application_facilitation
- canFacilitateApplication blocks/permits/fails closed
- canFacilitateApplication independent of deep_linking
- canAiProcess blocks/permits/independent of derived_data
- canDeriveData blocks/permits/independent of ai_processing
- canRedistribute blocks/permits/fails closed
- buildProfile integration

### Source Metrics Extensions (16 new tests)
- Cost bulk gating (6 tests): no bulk, bulk used, unknown pricing, unused component, no components, used component unknown
- Freshness averages (4 tests): arithmetic average, null when no observations, verification age average, null when no verification
- lastSuccessfulCrawl (2 tests): real ISO timestamp, null when incomplete
- Global unique count (4 tests): cross-provider distinct, validation rate, null when no observations, rejection rate

## Validation Logs

Full validation logs are in `logs/validation.log` and `logs/dependency-audit.log`.

## Regression Tests

Mission006 (`match.test.ts`) and Mission007 (`job-search.test.ts`) regression
tests pass with exit code 0. The Mission006 engine (`src/lib/jobs/match.ts`) was
NOT modified (SHA256 exact match verified).
