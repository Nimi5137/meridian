# Mission015 — Implementation Details

**Review Round 1 — 2026-12-07**

## File inventory

### Newly created source files (14)

All under `src/lib/jobs/mission15/`:

| File | Workstream | Purpose |
|------|-----------|---------|
| `permissions.ts` | A | Ten permission dimensions, grants, profiles, validation |
| `guardrails.ts` | A | Eligibility check, activity presets, guardrail application |
| `provider-registry.ts` | A/J | Provider registration, capabilities, validation |
| `adapter-contract.ts` | B | `JobDataAdapter` contract, fetch categories, error classification |
| `job-model.ts` | C | `CanonicalJobRecord`, lifecycle statuses, completeness/quality |
| `normalize-pipeline.ts` | D | Mission015 normalization wrappers |
| `dedupe-layer.ts` | E | Layered dedupe (exact, deterministic, probabilistic) |
| `lifecycle-state.ts` | F | Lifecycle state machine, transition validation |
| `persistence-boundary.ts` | G | `JobRepository` interface, `InMemoryJobRepository` |
| `ingestion-boundary.ts` | G | Validate→normalize→classify→dedupe→lifecycle→persist |
| `ingestion-orchestrator.ts` | G | Bounded ingestion orchestrator |
| `source-metrics.ts` | H | Quality/freshness metrics, cost model |
| `search-readiness.ts` | I | Search eligibility, keyset pagination, cursors |
| `index.ts` | — | Barrel export |

### Newly created test files (14)

All under `tests/`:

| File | Tests | Purpose |
|------|-------|---------|
| `mission15-permissions.test.ts` | 9 | Permission model |
| `mission15-guardrails.test.ts` | 18 | Guardrails + deep-linking |
| `mission15-provider-registry.test.ts` | 12 | Registry |
| `mission15-adapter-contract.test.ts` | 8 | Adapter contract |
| `mission15-job-model.test.ts` | 9 | Job model |
| `mission15-normalize.test.ts` | 19 | Normalization |
| `mission15-dedupe-layer.test.ts` | 13 | Dedupe layer |
| `mission15-dedupe-metrics.test.ts` | 9 | Metric invariants (NEW Round 1) |
| `mission15-lifecycle.test.ts` | 20 | Lifecycle |
| `mission15-persistence.test.ts` | 13 | Persistence |
| `mission15-ingestion-boundary.test.ts` | 15 | Ingestion boundary |
| `mission15-orchestrator.test.ts` | 12 | Orchestrator |
| `mission15-source-metrics.test.ts` | 10 | Source metrics |
| `mission15-search-readiness.test.ts` | 17 | Search readiness |
| `mission15-fixture-adapter.ts` | — | Shared test helper (not a test file) |

### Modified files (Round 1 corrections)

| File | Change |
|------|--------|
| `src/lib/jobs/mission15/permissions.ts` | Added `deep_linking` dimension (10th) |
| `src/lib/jobs/mission15/guardrails.ts` | Added `ACTIVITY_PRESETS.deepLink` |
| `src/lib/jobs/mission15/provider-registry.ts` | Added `canDeepLink` capability + validation |
| `src/lib/jobs/mission15/source-metrics.ts` | Fixed `uniqueRecords` to derive from provenance |
| `scripts/mission15-benchmark.ts` | Rewrote generator (clean location, per-record employer, capacity invariant) |
| `tests/mission15-permissions.test.ts` | Updated to expect 10 dimensions |
| `tests/mission15-guardrails.test.ts` | Added 7 deep-linking tests |
| `tests/mission15-provider-registry.test.ts` | Added `canDeepLink: false` to inline capability |
| `tests/mission15-source-metrics.test.ts` | Fixed tests for corrected `uniqueRecords` semantics |
| `checkpoints/mission15/README.md` | Fixed incorrect protected hash |
| `checkpoints/mission15/logs/protected-hash.log` | Rewrote with canonical hash, removed typo claim |

### Deleted files

None.

### Untracked in Git

The entire repository is largely untracked (the base commit `99017ee`
does not contain `src/`, `tests/`, `scripts/`, `docs/`, `checkpoints/`,
`supabase/`, etc.). All Mission015 files are untracked. This is
consistent with the repository's incomplete Git tracking.

## Reused existing abstractions (not duplicated)

| Module | Reused by Mission015 |
|--------|---------------------|
| `src/lib/jobs/normalize.ts` | `NormalizedListing`, `normalizeListing`, normalizers |
| `src/lib/jobs/sources.ts` | `SourceAdapter`, `FetchResult`, `FetchContext` |
| `src/lib/jobs/source-registry.ts` | `SourceRegistration`, `SourceRegistry` |
| `src/lib/jobs/pipeline.ts` | `RecordStore`, in-memory stores |
| `src/lib/jobs/dedupe.ts` | `canonicalKey`, `findDuplicate`, `mergeProvenance` |
| `src/lib/jobs/lifecycle.ts` | `evaluateLifecycle` (reference) |
| `src/lib/jobs/observability.ts` | `computeMetrics` (reference) |
| `src/lib/jobs/worker.ts` | `runMission12Ingestion` (reference) |

## Key implementation details

### Permission model (10 dimensions)

`PERMISSION_DIMENSIONS` in `permissions.ts` is the single source of truth.
`buildProfile` fills missing dimensions with UNKNOWN (fail closed).
`validateProfile` checks all 10 dimensions are present with valid statuses.

### Dedupe key

`canonicalKey(listing)` = `employer|title|country-city`. Used by
`ingestion-boundary.ts` to look up existing canonical records.

### Ingestion boundary

`IngestionBoundary.processBatch` processes each record through:
1. Validate (`validateRawRecord`)
2. Normalize (`normalizeForMission15`)
3. Classify (lookup by dedupe key)
4. Dedupe (layered, with same-identity skip)
5. Lifecycle (`evaluateLifecycleM15`)
6. Persist (`repository.upsertJob`)
7. Quarantine (dead-letter for invalid)

Per-record isolation: one bad record never aborts the batch.

### Orchestrator

`IngestionOrchestrator.runProvider`:
1. Guardrail check (fetch + storeMetadata)
2. Operational readiness check
3. Adapter init + health check
4. Checkpoint load (resume)
5. Paginated fetch loop with retry
6. Boundary processing per page
7. Checkpoint save per page
8. Error classification (retryable vs non-retryable)

`runProviders` enforces bounded concurrency with per-provider isolation.

### Search readiness

`searchRecords` applies: filter (searchable + legally displayable) →
field filters → free-text → sort → keyset pagination. Cursor encoding
is JSON+base64url, fail-closed on invalid cursors.

### Source metrics

`computeSourceMetrics` derives `uniqueRecords` from actual canonical
records' provenance (not `accepted + merged`). `estimateCost` returns
null totals when pricing is unknown (never invents zero).
