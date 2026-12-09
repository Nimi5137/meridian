# MISSION012 — Executive Summary

**Global Job Discovery & Enrichment** for Meridian.

## What this mission delivers

A modular, idempotent, recoverable ingestion and enrichment foundation for global
job intelligence, designed to scale to millions of listings without loading large
datasets into memory or performing giant synchronous requests.

The objective is **infrastructure**, not a handful of job boards. This mission
implements the stages that turn raw, heterogeneous vacancy data into searchable,
fresh, deduplicated, evidence-backed job records — and makes every stage
observable.

## Delivered (implemented + locally tested)

| Capability | Status | Evidence |
|---|---|---|
| Global normalization (titles, countries, currencies, employment, skills, languages) | Implemented + tested | `src/lib/jobs/normalize.ts`, `tests/normalize.test.ts` |
| Deterministic freshness/lifecycle state machine (7 statuses, 9 events) | Implemented + tested | `src/lib/jobs/lifecycle.ts`, `tests/lifecycle.test.ts` |
| Multi-signal deduplication + provenance merging | Implemented + tested | `src/lib/jobs/dedupe.ts`, `tests/dedupe.test.ts` |
| Evidence-backed enrichment via existing AI gateway (fabrication-free) | Implemented + tested | `src/lib/jobs/enrichment.ts`, `tests/enrichment.test.ts` |
| Staged ingestion pipeline (normalize → dedupe → lifecycle → store) | Implemented + tested | `src/lib/jobs/pipeline.ts`, `tests/pipeline.test.ts` |
| Modular source-adapter registry (5 ATS + generic JSON feed; Workday blocked) | Implemented + tested | `src/lib/jobs/sources.ts`, `tests/sources.test.ts` |
| Observability metrics (per-source, per-status, freshness, dedup rate) | Implemented + tested | `src/lib/jobs/observability.ts`, `tests/observability.test.ts` |
| Scale benchmark (100k synthetic records) | Implemented + run | `tests/mission12-benchmark.test.ts`, `scripts/mission12-benchmark.ts` |

## Validation (all green, run this session)

- `tsc --noEmit` — **exit 0**
- `eslint .` — **exit 0**
- Full Vitest — **61 files / 638 tests passed** (baseline 53 files / 565 tests; +8 files / +73 tests)
- Mission006 regression — **328 tests passed** (protected engine untouched, SHA-256 unchanged)
- Mission007 regression — **49 tests passed**
- `next build` — **exit 0**
- Benchmark — 100,000 synthetic records, 90,000 stored, 10,000 merged, **~60.7k records/sec**, 253 MB heap

## Key design decisions

1. **Deterministic-first.** Deduplication and lifecycle are deterministic functions
   of input. AI is used only for enrichment and is strictly evidence-bound.
2. **New listing ≠ verified.** A fresh record is `ACTIVE_UNVERIFIED` until
   evidence confirms it is open. A successful HTTP response is not proof of
   openness; absence in one crawl does not close a vacancy.
3. **Freshness is a first-class model.** Eight distinct timestamps and seven
   lifecycle states make staleness, closure, and source health explicit and
   queryable.
4. **No fabrication.** Enrichment never invents facts. Structured fields that
   lack evidence are left empty/uncertain; the degraded fallback keeps originals
   intact rather than guessing.
5. **Modular adapters.** A `SourceAdapter` registry isolates board-specific
   parsing. Boards that lack a permitted, documented route (e.g. Workday) are
   explicitly `not_implemented` and fail loudly — never silently mocked.

## Honest limitations

- **No live external integrations verified.** The sandbox network cannot reach
  real ATS endpoints. All ATS adapters are exercised against local fixtures, not
  live boards. This is **tested-with-fixtures**, not **tested-against-real-sources**.
- **Schema changes are proposed, not applied.** The migration under
  `docs/mission12/proposed-migrations/` requires separate governance review (see
  BLOCKERS-AND-REQUIREMENTS). No hosted schema was modified.
- **Scale benchmark uses synthetic data.** It demonstrates the pipeline's
  throughput and memory profile, not a claim about millions of real active jobs.
- **No millions of active jobs are claimed.** No database evidence of live job
  volume exists in this environment.

See the other documents in this directory for architecture, coverage, lifecycle,
normalization, enrichment, observability, security, and test detail.
