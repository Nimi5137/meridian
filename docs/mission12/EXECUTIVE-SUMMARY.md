# MISSION012 — Executive Summary

**Global Job Discovery & Enrichment** for Meridian.

## What this mission delivers

A modular, idempotent, recoverable ingestion and enrichment foundation for global
job intelligence, designed to scale to millions of listings without loading large
datasets into memory or performing giant synchronous requests.

The objective is **infrastructure**, not a handful of job boards. This mission
implements the stages that turn raw, heterogeneous vacancy data into searchable,
fresh, deduplicated, evidence-backed job records — and makes every stage
observable. Correction round 2 connects the in-memory modules to Meridian's
**real persistent** job-ingestion infrastructure (Supabase store, durable
lease-fenced worker, source registry, observability) and makes persistence
correctness genuine.

## Delivered (implemented + locally tested)

| Capability | Status | Evidence |
|---|---|---|
| Global normalization (titles, countries, currencies, employment, skills, languages) | Implemented + tested | `src/lib/jobs/normalize.ts`, `tests/normalize.test.ts` |
| Deterministic freshness/lifecycle state machine (7 statuses, 9 events) | Implemented + tested | `src/lib/jobs/lifecycle.ts`, `tests/lifecycle.test.ts` |
| Multi-signal deduplication + provenance merging (corroboration rule) | Implemented + tested | `src/lib/jobs/dedupe.ts`, `tests/dedupe.test.ts` |
| Evidence-backed enrichment via existing AI gateway (fabrication-free, change-aware) | Implemented + tested | `src/lib/jobs/enrichment.ts`, `tests/enrichment.test.ts` |
| Staged ingestion pipeline (normalize → dedupe → lifecycle → enrich → record) | Implemented + tested | `src/lib/jobs/pipeline.ts`, `tests/pipeline.test.ts` |
| Modular source-adapter registry (5 ATS + hardened JSON feed + Workable public-jobs adapter; Workday blocked) | Implemented + fixture-tested; Workable is disabled until written commercial approval | `src/lib/jobs/sources.ts`, `src/lib/jobs/global-provider-adapters.ts`, `tests/workable-public-jobs-adapter.test.ts` |
| Operator source registry (validate, register, resolve) | Implemented + tested | `src/lib/jobs/source-registry.ts`, `tests/mission12-source-registry.test.ts` |
| **Persistent Supabase store** (fail-closed, real UUID FKs, indexed candidate lookup, bounded source-board pagination) | Implemented + mock-tested | `src/lib/jobs/store-supabase.ts`, `tests/mission12-store.test.ts` |
| **Durable Mission012 worker** (`runMission12Ingestion`: claim → registry → adapter → pipeline → lease-fenced commit → health event) | Implemented + mock-tested | `src/lib/jobs/worker.ts`, `tests/mission12-worker.test.ts` |
| **Lease-fenced `commit_ingestion_records` RPC** (transactional, idempotent, real UUID FKs, exact count) | Defined in proposed migration; **BLOCKED** for live exec | `docs/mission12/proposed-migrations/`, `tests/mission12-rpc.test.ts` |
| Source health events (`record_source_ingestion_event`) | Defined in proposed migration; **BLOCKED** for live exec | `docs/mission12/proposed-migrations/` |
| Observability metrics (event-based, no fabricated zeros) | Implemented + tested | `src/lib/jobs/observability.ts`, `tests/observability.test.ts` |
| Scale benchmark (100k synthetic records) | Implemented + run | `tests/mission12-benchmark.test.ts`, `scripts/mission12-benchmark.ts` |

## Validation (all green, run this session)

- `tsc --noEmit` — **exit 0**
- `eslint .` — **exit 0** (0 errors, 2 intentional `_record` warnings)
- Full Vitest — **68 files / 727 tests passed**
- Mission006 regression — **328 tests passed** (protected engine untouched, SHA-256 unchanged)
- Mission007 regression — **47 tests passed** (+ `match.test.ts` 2)
- `next build` — **exit 0**
- Benchmark — 100,000 synthetic records, 90,000 stored, 10,000 merged, **~28k records/sec**, 284 MB heap

## Key design decisions

1. **Deterministic-first.** Deduplication and lifecycle are deterministic functions
   of input. AI is used only for enrichment and is strictly evidence-bound.
2. **New listing ≠ verified.** A fresh record is `ACTIVE_UNVERIFIED` until
   evidence confirms it is open. A successful HTTP response is not proof of
   openness; absence in one crawl does not close a vacancy.
3. **Freshness is a first-class model.** Lifecycle states and timestamps make
   staleness, closure, and source health explicit and queryable.
4. **No fabrication.** Enrichment never invents facts. Structured fields that
   lack evidence are left empty/uncertain; the degraded fallback keeps originals
   intact rather than guessing.
5. **Modular adapters.** A `SourceAdapter` registry isolates board-specific
   parsing. Boards that lack a permitted, documented route (e.g. Workday) are
   explicitly `not_implemented` and fail loudly — never silently mocked.
6. **Fail-closed persistence.** Every database operation throws on failure; no
   silent empty candidate lists or success-after-failed-write. Foreign keys use
   the real `jobs.id`, never a dedupe key.
7. **Lease fencing is the only write path.** The worker commits buffered records
   through `commit_ingestion_records`; a lost lease prevents the commit and a
   retry is safe (idempotent upserts).

## Honest limitations

- **No live external integrations verified.** The sandbox network cannot reach
  real ATS endpoints. All ATS adapters are exercised against local fixtures, not
  live boards. This is **tested-with-fixtures**, not **tested-against-real-sources**.
- **Schema changes are proposed, not applied.** The migration under
  `docs/mission12/proposed-migrations/` (including the `commit_ingestion_records`
  and `record_source_ingestion_event` RPCs) requires separate governance review
  (see BLOCKERS-AND-REQUIREMENTS). **Live RPC execution is BLOCKED** until the
  migration is applied. No hosted schema was modified.
- **The Mission012 worker is integrated but not yet operational in production.**
  `scripts/ingestion-worker.ts` runs it when `MISSION12_INGESTION=1`; no scheduler
  currently sets that flag or supplies `MISSION12_SOURCES_JSON`. The legacy
  `runIngestion` path is the default and is preserved.
- **Scale benchmark uses synthetic data.** It demonstrates the pipeline's
  throughput and memory profile, not a claim about millions of real active jobs.
- **No millions of active jobs are claimed.** No database evidence of live job
  volume exists in this environment.

See the other documents in this directory for architecture, coverage, lifecycle,
normalization, enrichment, observability, security, and test detail.
