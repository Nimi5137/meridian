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
- observability is derived from the data model, not from ad-hoc instrumentation.

## Pipeline stages

```
                      ┌─────────────┐
  source adapter ───▶│  FETCH      │  (bounded: bytes, records, pages)
                      └──────┬──────┘
                             │ raw listing
                      ┌──────▼──────┐
                      │  PARSE      │  (adapter-specific field mapping)
                      └──────┬──────┘
                             │ flat record
                      ┌──────▼──────┐
                      │ NORMALIZE   │  src/lib/jobs/normalize.ts
                      └──────┬──────┘
                             │ NormalizedListing
                      ┌──────▼──────┐
                      │ DEDUPE      │  src/lib/jobs/dedupe.ts
                      └──────┬──────┘
                             │ match / merge
                      ┌──────▼──────┐
                      │ LIFECYCLE   │  src/lib/jobs/lifecycle.ts
                      └──────┬──────┘
                             │ JobRecord + status
                      ┌──────▼──────┐
                      │ STORE       │  RecordStore (persist)
                      └──────┬──────┘
                             │
              ┌──────────────┼───────────────┐
        ┌─────▼─────┐ ┌──────▼──────┐ ┌──────▼──────┐
        │ ENRICH    │ │ INDEX/SEARCH│ │ OBSERVE     │
        └───────────┘ └─────────────┘ └─────────────┘
```

The entry point is `processBatch` in `src/lib/jobs/pipeline.ts`, which runs a
batch of listings through normalize → dedupe → lifecycle → store and returns a
`PipelineSummary` (created/merged/updated/rejected counts). This is the unit the
worker drives.

## Module responsibilities

### `src/lib/jobs/normalize.ts`
Converts a flat, board-specific record into a `NormalizedListing`:
- **identity/provenance**: `source_id`, `source_job_id`, `canonical_url`, `original_url`
- **role**: `title`, `category`, `seniority`, `department`
- **location**: `country`, `region`, `city`, `postal`, `remote_eligibility`, `workplace_arrangement`, `location_text`
- **employment**: `employment_type`, `duration`, `hours`, `compensation`, `currency`, `salary_period`, `salary_frequency`, `benefits`
- **requirements**: `skills`, `experience`, `education`, `certifications`, `licenses`, `languages`, `other_requirements`, `preferred`
- **description**: `description_original`, `description_clean`
- **freshness**: `published_at`, `first_seen_at`, `last_fetched_at`, `last_verified_at`, `source_updated_at`

International normalization helpers cover countries, currencies, employment
categories, seniority, workplace arrangement, language names, and skill lists —
all **preserving originals** (never replacing source text with guesses).

### `src/lib/jobs/lifecycle.ts`
A pure, deterministic state machine. `evaluateLifecycle(state, event, options)`
takes the current `JobState` and an event and returns the next `JobState`.
Seven statuses and nine events. See FRESHNESS-AND-LIFECYCLE.md.

### `src/lib/jobs/dedupe.ts`
Deterministic multi-signal duplicate detection plus provenance merging.
`findDuplicate(existing, candidate)` combines signals (employer identity,
canonical URL, title, location, description similarity, dates) into a
`DuplicateDecision` with a confidence and a reason. `mergeProvenance` appends a
source link without dropping existing representations. See
NORMALIZATION-AND-DEDUPLICATION.md.

### `src/lib/jobs/enrichment.ts`
Evidence-bound structured extraction using the existing AI gateway (`Adapter`
from `@/lib/ai/service`). `enrichListing` / `enrichBatch`; `shouldEnrich` uses a
content hash to avoid re-paying for unchanged descriptions. Failed/invalid
responses degrade to a fabrication-free passthrough. See ENRICHMENT.md.

### `src/lib/jobs/pipeline.ts`
The stage orchestrator. `RecordStore` is the persistence interface
(`getBySourceJobId`, `getByCanonicalUrl`, `upsert`); `InMemoryRecordStore` is a
bounded reference implementation used by tests and the benchmark.
`processListing` resolves a canonical record, decides merge vs. create, applies
lifecycle, and persists. `recordKey(source_id::source_job_id)` is the
composite ingestion identity so the same board id under two sources stays
distinct.

### `src/lib/jobs/sources.ts`
The source-adapter registry. `SourceAdapter` defines `id`, `kind`,
`availability`, and `fetch(ctx)`. Adapters:
- five ATS adapters (`greenhouse`, `lever`, `lever_eu`, `ashby`,
  `smartrecruiters`) delegating to the existing `connectors.fetchBoard`;
- a generic `createJsonFeedAdapter` for config-driven, HTTPS-only public JSON feeds;
- `workday` registered as `not_implemented`, throwing `BlockedSourceError`.

### `src/lib/jobs/observability.ts`
Pure `computeMetrics(records, {now})` computing status counts, per-country and
per-source breakdowns, duplicate rate, enrichment success rate, average age, and
last-successful-crawl. `jobMetrics(db)` is a read-only query stub for the
Persistence layer. See OBSERVABILITY.md.

## Relationship to existing modules

| Existing module | Mission012 relationship |
|---|---|
| `connectors.ts` (`fetchBoard`) | Reused as the transport for ATS adapters; byte/record/page limits preserved. |
| `worker.ts` (`runIngestion`) | The batch driver; Mission012 adds lifecycle/dedup/enrichment at commit time. |
| `monitoring.ts` (`ingestionHealth`) | Extended by Mission012 observability metrics. |
| `search.ts` | Consumes `active=true`; Mission012 lifecycle statuses map onto this filter. |
| `match.ts` (**protected**) | Mission012 enrichment produces the evidence/requirements consumed by the Mission006 engine. Unmodified (SHA-256 preserved). |
| `src/lib/ai/service.ts` | The `Adapter` interface Mission012 enrichment injects against; no new mock providers. |

## Reuse of the existing durable queue

The existing `ingestion_tasks` table, `commit_ingestion_batch` RPC, and
lease-fencing (from prior missions) are the execution substrate. Mission012
does **not** replace them — it enriches what a batch commit records (lifecycle
status, dedupe/merge counts, freshness timestamps) and adds the observability
and provenance tables described in the proposed migration.

## Non-goals

- Not a generic job board; search/matching integration stays within the
  existing Mission006/007 contract.
- Not a live crawler override: no auth bypass, CAPTCHA solving, paywall
  bypass, or re-downloading unchanged data.
- Not a schema migration applied to a live database.
