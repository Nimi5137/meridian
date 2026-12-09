# MISSION012 — Ingestion & Scaling

## Goals

Efficient bulk ingestion that can handle millions of listings without giant
synchronous requests, without loading large datasets into memory, and with
recoverable, idempotent, backpressured operation.

## Stage separation

Each stage is an independent, composable function:

```
fetch → parse → normalize → dedupe → lifecycle → store → enrich → index
```

No stage holds the full dataset in memory. Batch boundaries keep working sets
bounded; the `RecordStore` is the only shared state.

## Bounded processing

- **Fetch bounds** (inherited from `connectors.fetchBoard`): response capped at
  8 MiB, buffer capped at 32 MiB, at most 10,000 jobs and 200 pages per call.
- **Batch commits**: the existing worker commits in batches of 100, with a
  lease-fenced `commit_ingestion_batch` RPC.
- **Claims**: the worker claims a bounded number of tasks per run (max 10) to
  provide natural backpressure.
- **Adaptive verification**: `nextVerificationAt` schedules cheap frequent
  checks for fresh/volatile listings and longer intervals for stable ones, so
  steady-state re-check load stays bounded.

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
  `fenced_ingestion_batches` / `commit_ingestion_batch` migrations), so a
  crashed worker cannot double-commit.
- **Retry & backoff**: transient source failures are recorded with
  `SOURCE_UNAVAILABLE` status and a short retry schedule; they do not cascade
  into mass expiration.
- **Dead-letter handling**: listings that fail strict validation are marked
  `REJECTED` with a reason, never silently dropped, and remain visible.

## Enrichment cost-awareness

- **Change detection**: `contentHash` of the cleaned description gates
  enrichment, so unchanged descriptions are not re-sent to the model (no repeated
  payment for unchanged data).
- **Bounded batches**: `enrichBatch` processes a bounded set per call with
  per-listing failure isolation.
- **Retry/failure handling**: a failed enrichment records a quality failure and
  can be re-run later; it never fabricates content to "succeed".

## Scale benchmark

Synthetic dataset of **100,000 records** (90,000 unique + 10,000 duplicate
representations), run through the full pipeline:

```
records=100000 stored=90000 merged=10000 rejected=0
durationMs=1647 throughput=60703 rec/s
heapUsedMb=253.0 rssMb=344.3
```

Run via `npm run bench:mission12` (or
`./node_modules/.bin/tsx scripts/mission12-benchmark.ts`).

This is **synthetic throughput evidence** for the pipeline mechanics. It is not
evidence of millions of real active jobs, and it is not a load test of the
database.

## Scaling notes & limits

- The in-memory store is a reference implementation for tests/benchmarks; the
  production store is the database (`RecordStore` interface), where dedupe and
  canonical-URL lookups use indexes (proposed in the migration).
- Throughput at this scale is CPU-bound in normalization/dedupe; the database
  round-trips become the dominant cost at real scale, which the staged design
  keeps off the critical path via bounded batches.
- Memory is bounded by batch size, not by total dataset size — verified by the
  flat memory profile across the 100k run.

## Continuous refresh (deployment-independent)

The pipeline is driven by the existing durable queue (`ingestion_tasks`).
Scheduler and queue are configured outside this repo's app code; Mission012
defines **what** the workers do (discover, fetch, parse, normalize, dedupe,
lifecycle, store, enrich, verify) and the exact dependencies are documented in
BLOCKERS-AND-REQUIREMENTS.md. The pipeline is independent of the frontend.
