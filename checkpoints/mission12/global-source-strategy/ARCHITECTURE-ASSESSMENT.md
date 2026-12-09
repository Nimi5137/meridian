# Architecture Assessment — Mission012 Global Source Strategy

**Research date:** 2026-11-21 (UTC). Assessment performed by **direct inspection of the repository** (not only prior reports). READ-ONLY — no code modified.

## 1. Files reviewed

`src/lib/jobs/normalize.ts` (527 lines), `lifecycle.ts` (303), `dedupe.ts` (220), `enrichment.ts` (228), `pipeline.ts` (880), `sources.ts` (359), `source-registry.ts` (181), `store-supabase.ts` (695), `worker.ts` (316), `observability.ts` (313), `connectors.ts` (39), `scripts/ingestion-worker.ts` (134), `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`, `supabase/migrations/20261121161753_durable_ingestion_queue.sql`, and the `supabase/migrations/` baseline (40 files).

## 2. What is already implemented

| Component | File | Status | Notes |
|-----------|------|--------|-------|
| Normalization | `normalize.ts` | Implemented | Dependency-free; standardizes **format**, not a fixed catalogue; country/region/industry pass through (global coverage not capped); preserves original facts. |
| Deduplication | `dedupe.ts` | Implemented | Deterministic multi-signal (canonical URL, title, location, description Jaccard, posted date); conservative; merge provenance preserves all representations. |
| Lifecycle | `lifecycle.ts` | Implemented | State machine (7 statuses); adaptive verification; close-after-misses; outage handling; never mass-expires; never resets age. |
| Enrichment | `enrichment.ts` | Implemented | Evidence-backed structured extraction via injected AI adapter; **content-hash-gated** re-enrichment (cost-aware); degraded/fabrication-free fallback. |
| Pipeline | `pipeline.ts` | Implemented | normalize → dedupe → lifecycle → enrichment → record; idempotent upserts; lease-fenced commits; merge-before-yield stream safety. |
| Store | `store-supabase.ts` | Implemented | `SupabaseRecordStore`; **true keyset pagination** `findBySourceBoard()` (round 8): cursor `job_id > last`, ascending, ≤500/page, bounded batches, `gt()` typing. |
| Source registry | `source-registry.ts` | Implemented | Operator-managed; validation, scheduling (`intervalMinutes`), rate limits; `find()` resolves claimed tasks to registrations. |
| Source adapters | `sources.ts` | Partially implemented | **5 ATS adapters** (greenhouse, lever, lever_eu, ashby, smartrecruiters) + **generic public JSON-feed** adapter (SSRF guard, byte/record limits) + `workday` blocked/not-implemented. |
| Connectors | `connectors.ts` | Implemented | `fetchBoard` for the 5 ATS sources; bounded (bytes, pages, jobs). |
| Worker | `worker.ts` | Implemented | Durable-queue claim → registry resolve → adapter fetch → pipeline → lease-fenced commit → health event; Mission012 path. |
| Ingestion entry | `scripts/ingestion-worker.ts` | Implemented | Legacy + opt-in Mission012 path via `MISSION12_INGESTION=1`; registry from `MISSION12_SOURCES_JSON`; enrichment wiring with explicit warning if unconfigured. |
| Observability | `observability.ts` | Implemented | `computeMetrics` (records + event log); `jobMetrics` (live read-only counts); per-source health. |
| Proposed schema | `20261122000000_job_lifecycle_and_discovery.sql` | Proposed (NOT applied) | Lifecycle columns, `job_source_links`, `job_source_board_canonical` view, indexes, `commit_ingestion_records` RPC. |

## 3. Assessment vs. the global acquisition strategy

### Strengths (the engine is functionally complete)
- The **data model and pipeline** are production-quality: normalization is coverage-agnostic, dedupe is conservative and provenance-preserving, lifecycle is deterministic and safe, enrichment is cost-gated, the store uses true keyset pagination, and commits are lease-fenced and idempotent.
- The **source registry + adapter pattern** is exactly the extension point the global strategy needs: new sources can be added **without touching the pipeline** by registering an adapter + a `SourceRegistration`.

### Gaps for global acquisition

1. **Source breadth (the dominant gap).** Only **5 ATS adapters + 1 feed pattern** are registered. Missing: Workable, Recruitee, Personio, Teamtailor (documented keyless feeds), Workday/Oracle (undocumented), and **all licensed distribution APIs** (Adzuna, Reed, USAJOBS, etc.), plus **regional boards** and **Nordic official APIs**.
2. **No board-token discovery layer.** The strategy's highest-leverage asset — enumerating employer ATS boards at scale — does **not exist**. Current adapters require a known board token.
3. **Not operationally verified.** The pipeline has **only** run against local fixtures and in-memory stores. **No real production listings have been collected or maintained.** The 100k benchmark is **synthetic**.
4. **Enrichment requires a configured AI provider**; otherwise it logs a warning and persists jobs **without** enrichment.
5. **Proposed schema is unapplied.** The lifecycle/discovery schema is documentation only; the hosted DB is the pre-Mission012 baseline. (Also an unresolved 40-vs-50 migration-file discrepancy noted in the migration header.)

### Distinguishing implemented vs. operationally-verified connectors

- **Implemented connector ≠ connector that collected real listings.** The 5 ATS connectors are **implemented and tested**, but **no real board has been crawled in production**. This is the key caveat for any claim about real-world listing availability.

### What requires a proposed schema change
- The lifecycle/discovery schema (status, `job_source_links`, view, indexes) — **proposed, unapplied, needs governance review**.

### What requires external credentials or approval
- Licensed distribution APIs (Adzuna licence, Jooble/Talent.com/ZipRecruiter approval, Reed key); AI provider; partner programs (StepStone, Seek, JobStreet, iCIMS, Jobvite).

### What requires new infrastructure
- Board-token discovery worker + registry; worker horizontal scaling; search engine (Typesense/Meilisearch or Postgres FTS); object storage; monitoring for freshness SLAs and source concentration.

### What is missing entirely
- Source breadth (above); board discovery; regional adapters; operational runbook for real crawls, rate-limit/backoff, provider approval tracking; proven production listing collection.

## 4. Verdict

Meridian's **ingestion engine is functionally complete for the data model**. The gap to global acquisition is **source breadth, board discovery, operational verification, and search/infra scale** — **not** the pipeline logic. The strategy's Phase A (board-token discovery + missing adapters + licensed distribution-API adapters) directly addresses these gaps using the existing extension points.

## 5. Synthetic-benchmark caveat

**A synthetic benchmark is NOT evidence of real-world listing availability.** The ~28k records/second benchmark measures ingestion throughput on synthetic data, not the availability, freshness, or legality of real listings from any provider.
