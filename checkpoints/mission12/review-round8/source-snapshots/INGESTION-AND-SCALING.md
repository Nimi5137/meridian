# MISSION012 — Ingestion & Scaling

## Goals

Efficient bulk ingestion that can handle millions of listings without giant
synchronous requests, without loading large datasets into memory, and with
recoverable, idempotent, backpressured operation.

## Stage separation

Each stage is an independent, composable function:

```
claim → registry resolve → fetch → parse → normalize → dedupe → lifecycle →
enrich → buffer → lease-fenced commit (jobs + provenance + enrichment) → health event
```

No stage holds the full dataset in memory. Batch boundaries keep working sets
bounded; the `RecordStore` is the only shared state.

## Bounded processing

- **Fetch bounds** (inherited from `connectors.fetchBoard`): response capped at
  8 MiB, buffer capped at 32 MiB, at most 10,000 jobs and 200 pages per call.
- **Batch commits**: the worker commits buffered records in batches of 100 via
  the lease-fenced `commit_ingestion_records` RPC (an extension of
  `commit_ingestion_batch`'s security model).
- **Claims**: the worker claims a bounded number of tasks per run (max 10) to
  provide natural backpressure.
- **Adaptive verification**: `nextVerificationAt` schedules cheap frequent
  checks for fresh/volatile listings and longer intervals for stable ones, so
  steady-state re-check load stays bounded.
- **Source-board retrieval**: `findBySourceBoard` pages the DISTINCT
  canonical-ID view `job_source_board_canonical` (500 canonical IDs/page) using
  **true keyset pagination** and fetches jobs in bounded batches (100/batch) —
  no N+1, no full-dataset load, supports boards larger than a single page.

  **Keyset cursor semantics.** Pages are ordered by the unique canonical
  `job_id` ascending; every page after the first filters `job_id` strictly
  greater than the last job id yielded (PostgREST `.gt()`). This moving cursor
  is immune to the row shifting that OFFSET/RANGE pagination suffers under
  concurrent changes: an insert or delete before the cursor cannot cause a
  canonical to be yielded twice or skipped in one crawl.

  **Concurrency policy (per-row keyset, NOT a snapshot).** Records inserted
  **after** the cursor (`job_id` sorts greater than the cursor) are picked up
  in the **current** crawl; records inserted **before** the cursor are deferred
  to the **next** crawl. Deletes before the cursor affect only already-passed
  rows; deletes after the cursor simply make a not-yet-read canonical absent.
  Keyset pagination provides **keyset stability** (no offset shift) but does
  **not** provide a transactionally consistent snapshot — each page is read at
  its own time, so a row may be inserted and deleted between page requests
  without the crawl observing a consistent point-in-time view. Snapshot
  isolation is NOT implemented and NOT claimed.

## Pagination & cursors

Source adapters that paginate yield pages lazily; the fetch transport caps page
count (200) and total records (10,000) per run. Incremental sync uses the
source's own update signals (`published_at`, `updated_at`, `source_updated_at`)
rather than re-scanning from page one.

## Idempotency & crash recovery

- **Idempotent identity**: `recordKey(source_id::source_job_id)` is the
  composite ingestion identity. Re-running a batch for the same listing
  re-applies lifecycle to the same record rather than creating duplicates.
- **Lease fencing**: ingestion batches are fenced by lease (existing
  `fenced_ingestion_batches` / `strict_lease_clock` migrations, extended by
  `commit_ingestion_records`), so a crashed worker cannot double-commit. A lost
  lease rejects the commit; a retry is safe because every write is an idempotent
  upsert.
- **Transactional batch**: `commit_ingestion_records` writes the whole batch
  (jobs + provenance + enrichment) atomically; a bad record aborts before any
  write, so a batch never partially commits.
- **Retry & backoff**: transient source failures are recorded with
  `SOURCE_UNAVAILABLE` status and a short retry schedule; they do not cascade
  into mass expiration.
- **Dead-letter handling**: listings that fail strict validation are marked
  `REJECTED` with a reason, never silently dropped, and remain visible.

## Enrichment cost-awareness

- **Change detection**: `contentHash` of the cleaned description gates
  enrichment, so unchanged descriptions are not re-sent to the model (no repeated
  payment for unchanged data). Changed descriptions trigger re-enrichment.
- **Preserved on failure**: an existing valid enrichment is preserved if a
  retry fails (the failure is counted and observable, but the valid enrichment is
  not overwritten with a degraded result).
- **Bounded batches**: `enrichBatch` processes a bounded set per call with
  per-listing failure isolation.
- **Retry/failure handling**: a failed enrichment records a quality failure and
  can be re-run later; it never fabricates content to "succeed". Degraded
  results are flagged and observable.

## Scale benchmark

Synthetic dataset of **100,000 records** (90,000 unique + 10,000 duplicate
representations), run through the full pipeline:

```
records=100000 stored=90000 merged=10000 rejected=0
durationMs=3563 throughput=28064 rec/s
heapUsedMb=283.9 rssMb=388.5
```

Run via `npm run bench:mission12` (or
`./node_modules/.bin/tsx scripts/mission12-benchmark.ts`). The benchmark also
runs **inside the full `vitest run`** (indexed `InMemoryRecordStore` lookups keep
it fast).

This is **synthetic throughput evidence** for the pipeline mechanics. It is not
evidence of millions of real active jobs, and it is not a load test of the
database.

## Scaling notes & limits

- The in-memory store is a reference implementation for tests/benchmarks; the
  production store is `SupabaseRecordStore` (the `RecordStore` interface), where
  dedupe and candidate lookups use indexes (proposed in the migration) and
  source-board retrieval is paginated.
- Throughput at this scale is CPU-bound in normalization/dedupe; the database
  round-trips become the dominant cost at real scale, which the staged design
  keeps off the critical path via bounded batches and the lease-fenced RPC.
- Memory is bounded by batch size, not by total dataset size — verified by the
  flat memory profile across the 100k run.

## Continuous refresh (deployment-independent)

The pipeline is driven by the existing durable queue (`ingestion_tasks`).
Scheduler and queue are configured outside this repo's app code; Mission012
defines **what** the workers do (discover, fetch, parse, normalize, dedupe,
lifecycle, store, enrich, verify) and the exact dependencies are documented in
BLOCKERS-AND-REQUIREMENTS.md. The Mission012 worker is integrated into
`scripts/ingestion-worker.ts` (opt-in via `MISSION12_INGESTION=1`); the legacy
`runIngestion` path is the default and is preserved. The pipeline is independent
of the frontend.
