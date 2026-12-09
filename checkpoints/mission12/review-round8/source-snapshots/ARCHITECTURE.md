# MISSION012 — Architecture

## Overview

Mission012 builds a **staged, resumable ingestion and enrichment pipeline** that
turns heterogeneous vacancy sources into normalized, deduplicated,
lifecycle-tracked, evidence-backed job records that the Mission006/007 matching
and search layer can consume.

The architecture is deliberately separated into independent stages so that:
- failures are isolated and retryable;
- memory is bounded (records are processed in bounded batches, never bulk-loaded);
- each stage is independently testable;
- observability is derived from recorded events, not from ad-hoc instrumentation
  or unrelated job timestamps.

## Pipeline stages

```
  source registry ───▶ claim task ───▶ FETCH ───▶ PARSE ───▶ NORMALIZE
  (validated reg)    (durable queue)   (adapter)            (mapping)
                                          │
                      ┌───────────────────▼────────────────────┐
                      │            PROCESS BATCH                │
                      │  DEDUPE → LIFECYCLE → ENRICH → RECORD   │
                      └───────────────────┬────────────────────┘
                                          │ buffered JobRecord[]
                      ┌───────────────────▼────────────────────┐
                      │  COMMIT (lease-fenced RPC)             │
                      │  commit_ingestion_records               │
                      │  jobs + provenance + enrichment (atomic)│
                      └───────────────────┬────────────────────┘
                                          │
              ┌───────────────────────────┼────────────────────────────┐
        ┌─────▼──────┐          ┌────────▼───────┐          ┌──────────▼───────┐
        │ ENRICH     │          │ INDEX/SEARCH   │          │ OBSERVE          │
        │ (job_enrich │         │ (active=true)  │          │ (events + metrics)│
        │  ments)     │          │                │          │                  │
        └────────────┘          └────────────────┘          └──────────────────┘
```

The entry point is `processBatch` in `src/lib/jobs/pipeline.ts`, which runs a
batch of listings through normalize → dedupe → lifecycle → enrich → record and
returns a `PipelineSummary` (created/merged/updated/rejected/enriched counts).
The durable worker drives it.

## Module responsibilities

### `src/lib/jobs/normalize.ts`
Converts a flat, board-specific record into a `NormalizedListing`:
- **identity/provenance**: `source_id`, `source_job_id`, `canonical_url`, `original_url`
- **role**: `title_original`, `title_normalized`, `occupation`, `seniority`, `department`
- **location**: `country`, `region`, `city`, `postal_code`, `remote_eligible`, `workplace`, `original`
- **employment**: `employment_type`, `contract_duration`, `working_hours`, `compensation`, `benefits`
- **requirements**: `skills`, `required_experience`, `education`, `certifications`, `licenses`, `languages`, `other_requirements`, `preferred_qualifications`
- **description**: `description_original`, `description_clean`
- **freshness**: `posted_at`, `discovered_at`, `last_fetched_at`, `last_verified_at`, `source_updated_at`

`normalizeListing` derives `last_verified_at` (verification evidence) and throws
`Invalid listing URL` on insecure URLs. International normalization helpers cover
countries, currencies, employment categories, seniority, workplace arrangement,
language names, and skill lists — all **preserving originals**.

### `src/lib/jobs/lifecycle.ts`
A pure, deterministic state machine. `evaluateLifecycle(state, event, options)`
takes the current `JobState` and an event and returns the next `JobState`.
`nextVerificationAt` uses `Date.parse(now)`; `SOURCE_RECOVERED` transitions to
`ACTIVE_UNVERIFIED`; `closeAfterMisses=3`, `staleAfterDays=14`. See
FRESHNESS-AND-LIFECYCLE.md.

### `src/lib/jobs/dedupe.ts`
Deterministic multi-signal duplicate detection plus provenance merging.
`findDuplicate(existing, candidate)` merges only when description similarity
`≥ threshold` **OR** (location matches AND a URL signal is present) — so
genuinely distinct vacancies that merely share employer+title are not merged,
while same-vacancy/different-URL records are. `mergeProvenance` appends a source
link without dropping existing representations. See
NORMALIZATION-AND-DEDUPLICATION.md.

### `src/lib/jobs/enrichment.ts`
Evidence-bound structured extraction using the existing AI gateway (`Adapter`
from `@/lib/ai/service`). `enrichListing` / `enrichBatch`; `shouldEnrich` uses a
content hash to avoid re-paying for unchanged descriptions and retries when a
prior enrichment was degraded. Failed/invalid responses degrade to a
fabrication-free passthrough (flagged `degraded`). Enrichment sits **after**
dedupe/lifecycle in the pipeline and is persisted **with** its job (see the
lease-fenced RPC). See ENRICHMENT.md.

### `src/lib/jobs/pipeline.ts`
The stage orchestrator. `RecordStore` is the persistence interface:
`getBySourceJobId`, `getByCanonicalUrl`, `findCandidates`, `findBySourceBoard`,
`upsert`, `upsertProvenance`. `InMemoryRecordStore` is a bounded, **indexed**
reference implementation (employer/title/country indexes) used by tests and the
benchmark. `processListing` resolves candidate canonicals (canonical URL,
ingestion identity, then indexed multi-signal lookup), decides merge vs. create,
applies lifecycle, and persists. `recordKey(source_id::source_job_id)` is the
composite ingestion identity. `CollectingRecordStore` buffers writes so the
worker commits them in one lease-fenced RPC call.

### `src/lib/jobs/store-supabase.ts` — persistent store
`SupabaseRecordStore` implements `RecordStore` against Meridian's job database
(the proposed schema: lifecycle columns, `job_source_links`, `job_enrichments`).

- **Fail closed**: every database operation inspects the returned error and
  throws a meaningful error on failure. A failed write never returns success, and
  a failed read never silently degrades to an empty candidate list or a null
  record. The original error message is preserved as diagnostic context.
- **Real foreign keys**: job upserts resolve the canonical `jobs.id` returned by
  the database (`upsert ... select('id')`), validate it is a present, well-formed
  UUID, and use that exact id for `job_source_links` and `job_enrichments`. A
  dedupe key is **never** used as a foreign-key substitute. Cross-source
  duplicates reference the single canonical job id.
- **Candidate lookup**: `findCandidates` excludes only statuses that cannot
  participate in deduplication (`CLOSED`/`EXPIRED`/`REJECTED`/`SOURCE_UNAVAILABLE`).
  `ACTIVE_VERIFIED`, `ACTIVE_UNVERIFIED`, and `STALE` records are all eligible.
  Indexed, bounded, deterministic ordering; missing filter values do not trigger a
  full-table scan.
- **Bounded source-board retrieval**: `findBySourceBoard` pages the DISTINCT
  canonical-ID view `job_source_board_canonical` (exact `source_id` + `board`
  scoping) using **true keyset pagination** on the unique canonical `job_id`,
  and fetches jobs in bounded batches — no N+1, no full-dataset load. The
  cursor is the highest canonical `job_id` yielded so far; each subsequent page
  filters `job_id` strictly greater than the cursor (PostgREST `.gt()`), so a
  concurrent insert or delete before the cursor cannot shift rows and cause a
  duplicate or skip within one crawl. No board-wide set of ids is retained, so
  memory is bounded by the page size. This is **keyset stability**, not a
  transactionally consistent snapshot (see INGESTION-AND-SCALING.md).

### `src/lib/jobs/source-registry.ts`
Operator-managed source registry: `SourceRegistration`, `validateSource`,
`SourceRegistry` (`register`/`get`/`find`/`list`/`enabled`), `buildRegistry`.
`find(source, board, company)` resolves a claimed task to a validated
registration. `ID_RE` allows colons for ATS composite ids.

### `src/lib/jobs/sources.ts`
The source-adapter registry. `SourceAdapter` defines `id`, `kind`,
`accessMethod`, `requiresAuthorization`, `fetch(ctx)`. Adapters:
- five ATS adapters (`greenhouse`, `lever`, `lever_eu`, `ashby`,
  `smartrecruiters`) delegating to the existing `connectors.fetchBoard`;
- a hardened `createJsonFeedAdapter` for config-driven, HTTPS-only public JSON
  feeds (SSRF guard, bounded streaming reads, redirect re-validation, injectable
  transport);
- `workday` registered as `not_implemented`, throwing `BlockedSourceError`.

### `src/lib/jobs/worker.ts` — durable worker
- `runIngestion` — the **legacy** bounded worker (unchanged) against
  `commit_ingestion_batch`.
- `runMission12Ingestion` — the **Mission012** worker: claim task → resolve the
  source through the registry → fetch via the adapter → normalize → dedupe →
  lifecycle → enrich → **lease-fenced commit** (`commit_ingestion_records`) →
  source health event → task completion. It preserves the durable queue, lease
  fencing, and retry guarantees. When a `registry` is supplied, each claimed
  `(source, board, company)` is resolved to a validated, enabled registration
  before any fetch; unknown sources, missing registrations, and unavailable
  adapters fail clearly. The injected `fetchListings` is a test fallback only.

### `src/lib/jobs/observability.ts`
`computeMetrics(records, { now, events })` is **event-based**: per-source
discovered/fetched/failed come from recorded events, and `last_successful_crawl`
comes **only** from `crawl_complete` events (never inferred from job timestamps).
Unavailable metrics are `null`, not fabricated zeros. `jobMetrics(db)` issues
real read-only per-status and backlog queries and returns `null` where the
proposed schema is not applied. See OBSERVABILITY.md.

## The lease-fenced commit RPC

`commit_ingestion_records(p_id, p_token, p_records)` is defined in the
**proposed** migration (`docs/mission12/proposed-migrations/`). It is the
Mission012 counterpart of `commit_ingestion_batch` and inherits its security
model (`security definer`, `search_path` locked, revoked from `public`, granted
to `service_role` only). It:

1. validates the task id + lease token against the currently claimed task
   (`status='running'`, `lease_token=p_token`) and rejects expired leases
   (`lease_until <= clock_timestamp()`);
2. validates **every** record before writing anything (no partial commit — the
   function body is atomic);
3. writes the entire batch transactionally: one `jobs` row per record (upsert on
   `(source, source_id)`, `RETURNING id`), the provenance links, and the
   enrichment row — all keyed on the **real canonical `jobs.id`**;
4. is idempotent (upserts on stable identities);
5. returns the exact committed-record count.

`record_source_ingestion_event(...)` records discrete fetch events and updates
the `job_boards` health rollup; consecutive-failure counters reset **only** on a
successful `crawl_complete`.

## Relationship to existing modules

| Existing module | Mission012 relationship |
|---|---|
| `connectors.ts` (`fetchBoard`) | Reused as the transport for ATS adapters; byte/record/page limits preserved. |
| `worker.ts` (`runIngestion`) | The legacy batch driver; preserved unchanged. Mission012 adds `runMission12Ingestion`. |
| `monitoring.ts` (`ingestionHealth`) | Extended by Mission012 observability metrics. |
| `search.ts` | Consumes `active=true`; Mission012 lifecycle statuses map onto this filter. |
| `match.ts` (**protected**) | Mission012 enrichment produces the evidence/requirements consumed by the Mission006 engine. Unmodified (SHA-256 preserved). |
| `src/lib/ai/service.ts` | The `Adapter` interface Mission012 enrichment injects against; no new mock providers. |

## Reuse of the existing durable queue

The existing `ingestion_tasks` table, `claim_ingestion_task`,
`finish_ingestion_task`, and lease-fencing (from prior missions) are the
execution substrate. Mission012 does **not** replace them — it adds
`commit_ingestion_records` (an extension of `commit_ingestion_batch`'s security
model) and the observability/provenance tables described in the proposed
migration.

## Implemented vs. deployment-blocked

| Component | Status |
|---|---|
| Pipeline (normalize/dedupe/lifecycle/enrich/record) | ✅ Implemented + tested |
| `SupabaseRecordStore` (fail-closed, real UUIDs, indexed) | ✅ Implemented + mock-tested |
| `runMission12Ingestion` worker | ✅ Implemented + mock-tested |
| `commit_ingestion_records` RPC (proposed SQL) | ✅ Defined in proposed migration; **BLOCKED** for live execution (governance review + migration application required) |
| Source registry + adapter resolution | ✅ Implemented + tested |
| Source health events (`record_source_ingestion_event`) | ✅ Defined in proposed migration; **BLOCKED** for live execution |
| Production entry point (`scripts/ingestion-worker.ts`) | ✅ Integrated (opt-in via `MISSION12_INGESTION=1`); legacy path preserved |
| Scheduler wiring | ⚠️ **BLOCKED** — the external scheduler must set `MISSION12_INGESTION=1` and supply `MISSION12_SOURCES_JSON`; no hosted/cron change is made in this environment |
| Live Supabase integration tests | ⚠️ **BLOCKED** — require the proposed migration to be applied (governance review) |

## Non-goals

- Not a generic job board; search/matching integration stays within the
  existing Mission006/007 contract.
- Not a live crawler override: no auth bypass, CAPTCHA solving, paywall
  bypass, or re-downloading unchanged data.
- Not a schema migration applied to a live database.
- No unauthenticated route for arbitrary crawling or source registration.
