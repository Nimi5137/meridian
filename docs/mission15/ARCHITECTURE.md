# Mission015 — Architecture

## Overview

Mission015 builds reusable, vendor-neutral infrastructure for Meridian's
global job-data acquisition. It is designed for future multi-provider,
multilingual, millions-of-records scale while reusing the existing
`src/lib/jobs/` foundation (normalize, sources, source-registry, worker,
pipeline, dedupe, lifecycle, observability) rather than duplicating it.

## Module map

All Mission015 code lives under `src/lib/jobs/mission15/`:

| Module | Workstream | Purpose |
|--------|-----------|---------|
| `permissions.ts` | A, J | Legal-permission model: 9 dimensions, 4 statuses, fail-closed |
| `guardrails.ts` | J | Reusable eligibility check per permission dimension |
| `provider-registry.ts` | A | Canonical provider registry (config, not credentials) |
| `adapter-contract.ts` | B | Strongly-typed provider-neutral adapter contract |
| `job-model.ts` | C | Canonical job data model with semantic presence |
| `normalize-pipeline.ts` | D | Deterministic normalization (text, dates, requirements) |
| `dedupe-layer.ts` | E | Layered deduplication (exact, deterministic, probabilistic) |
| `lifecycle-state.ts` | F | Lifecycle state machine with explicit transitions |
| `persistence-boundary.ts` | G | `JobRepository` interface + in-memory test double |
| `ingestion-boundary.ts` | G | Single validated ingestion boundary |
| `ingestion-orchestrator.ts` | G | Bounded ingestion orchestrator |
| `source-metrics.ts` | H | Quality/freshness metrics + extensible cost model |
| `search-readiness.ts` | I | Search-readiness architecture |

## Data flow

```
Provider Registry (permissions + config)
        │
        ▼
Guardrails (eligibility check per activity)
        │
        ▼
Adapter Contract (fetch / health / delete / checkpoint)
        │
        ▼
Ingestion Boundary (validate → normalize → classify → dedupe → lifecycle → persist)
        │
        ▼
JobRepository (persistence boundary)
        │
        ▼
Source Metrics + Search Readiness
```

## Key design principles

1. **Fail closed.** UNKNOWN permission ≠ permitted. An adapter that is
   technically functional is blocked if the legal basis is absent.

2. **Separation of config and credentials.** The provider registry stores
   metadata and permission profiles. Credentials are injected at runtime
   from environment variables; their names are recorded, never their
   values.

3. **Adapters never write.** All adapter output flows through the
   `IngestionBoundary`, which is the single validated persistence
   boundary. Adapters are data sources, not writers.

4. **Provenance preservation.** Every merge appends source
   representations; no representation is discarded. Withdrawn
   representations are retained (withdrawn=true).

5. **Idempotency.** Re-running an ingestion yields the same store state.
   Checkpoints make resumption safe.

6. **Honest metrics.** Metrics that cannot be determined are null, not
   zero. Duplicate rate uses the correct denominator (raw fetched vs
   unique canonical).

## Integration boundary with Mission012

Mission015 reuses the existing `NormalizedListing` model, the
`canonicalKey`/`findDuplicate`/`mergeProvenance` dedupe primitives, and
the `NormalizeMeta`/`RawListing` normalizer inputs from Mission012. It
does NOT modify Mission012's adapters, worker, or contracts (Phase 3
protection). The Mission015 lifecycle vocabulary (DISCOVERED/ACTIVE/
UPDATED/UNCHANGED/EXPIRED/REMOVED/REINSTATED/REJECTED_INVALID) is
distinct from Mission012's `JobStatus`; a mapping layer would be needed
for integration, documented in `LIMITATIONS.md`.

## Production persistence status

**BLOCKED pending DB governance.** The existing 40-migration schema does
not provide the columns/tables the Mission015 canonical model requires
(lifecycle_status vocabulary, provenance table with withdrawal flags,
checkpoints table, dead_letter table). The proposed Mission012 migration
defines some of these but is NOT APPLIED (it lives outside
`supabase/migrations/`, and the 40-vs-50 migration discrepancy is
unresolved). No new migration was created or applied. The
`JobRepository` interface is implemented against an isolated local test
double (`InMemoryJobRepository`) for testing; a Supabase-backed
implementation requires a governed migration first.
