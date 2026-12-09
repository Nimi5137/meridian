# Mission015 Review Round 2 — Source Index

**Date:** 2026-12-07

## Changed Source Files

| File | Change | Description |
|---|---|---|
| `src/lib/jobs/mission15/ingestion-orchestrator.ts` | Modified | Cumulative counter accumulation (`accumBoundaryCounts`), correct `recordsProcessed` accounting, `completedAt` timestamp, commercial_use + full_description_storage guardrail wiring |
| `src/lib/jobs/mission15/source-metrics.ts` | Rewritten | Real averages for freshness, observation counts, null-when-empty, `lastSuccessfulCrawl` from `completedAt`, global unique count, computed validation/rejection rates, cost estimation bulk gating, storage separation |
| `src/lib/jobs/mission15/guardrails.ts` | Extended | `PermissionEnforcer` class, `RevocationState`, `revokeDimension`, `reinstateDimension` |
| `src/lib/jobs/mission15/search-readiness.ts` | Extended | `commercial_use` check for paying customers, `canDeepLink`, `canFacilitateApplication`, `canAiProcess`, `canDeriveData`, `canRedistribute` functions |
| `scripts/mission15-benchmark.ts` | Rewritten | Independent provider identity, cross/same-provider duplicates, multi-provider statistics |

## Protected Files (NOT modified)

| File | SHA256 | Status |
|---|---|---|
| `src/lib/jobs/match.ts` | `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` | UNCHANGED — exact match verified |

## Migration Files (NOT modified)

| Location | Count | Digest | Status |
|---|---|---|---|
| `supabase/migrations/` | 40 | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` | UNCHANGED — exact match verified |

## Source Snapshots

All 14 Mission015 source files are snapshotted in `source/`:

1. `ingestion-orchestrator.ts`
2. `source-metrics.ts`
3. `guardrails.ts`
4. `search-readiness.ts`
5. `ingestion-boundary.ts`
6. `persistence-boundary.ts`
7. `permissions.ts`
8. `provider-registry.ts`
9. `adapter-contract.ts`
10. `job-model.ts`
11. `normalize-pipeline.ts`
12. `dedupe-layer.ts`
13. `lifecycle-state.ts`
14. `index.ts`

## Test Snapshots

All 15 Mission015 test files are snapshotted in `tests/`:

1. `mission15-orchestrator-accounting.test.ts` (NEW in Round 2)
2. `mission15-permission-enforcement.test.ts` (NEW in Round 2)
3. `mission15-search-permissions.test.ts` (NEW in Round 2)
4. `mission15-source-metrics.test.ts` (extended in Round 2)
5. `mission15-dedupe-metrics.test.ts`
6. `mission15-search-readiness.test.ts`
7. `mission15-ingestion-boundary.test.ts`
8. `mission15-permissions.test.ts`
9. `mission15-adapter-contract.test.ts`
10. `mission15-provider-registry.test.ts`
11. `mission15-dedupe-layer.test.ts`
12. `mission15-persistence.test.ts`
13. `mission15-lifecycle.test.ts`
14. `mission15-job-model.test.ts`
15. `mission15-fixture-adapter.ts`
