# MISSION012 — Observability

Silent source failure must be detectable. This mission derives metrics from a
combination of the record set **and an explicit event log**, so observability
reflects what actually happened during ingestion — not values inferred from
unrelated job timestamps. Unavailable metrics are reported as `null`/unavailable,
never as fabricated zeros.

## Events (`source_ingestion_events`)

The worker records a discrete, append-only event per fetch attempt via the
`record_source_ingestion_event` RPC (proposed migration):

- `fetch_success` — a fetch returned data (not necessarily a complete crawl).
- `fetch_failure` — a fetch failed (provider/storage error).
- `crawl_complete` — a fully successful crawl (all records committed). Resets
  `consecutive_failures` to 0 and persists `last_successful_crawl_at`.
- `crawl_partial` — a crawl that committed some records but had rejections.
  **Does not** reset `consecutive_failures` (a flapping source is not masked).

The `job_boards` health rollup (`last_successful_crawl_at`, `last_failure_at`,
`last_failure_reason`, `consecutive_failures`, `discovered_total`, `new_total`,
`failed_total`) is updated by the same RPC.

## Metrics (`computeMetrics(records, { now, events })`)

Computed over `JobRecord[]` plus an optional event log:

- **`total`** — record count.
- **`byStatus`** — counts per lifecycle status (`ACTIVE_VERIFIED`,
  `ACTIVE_UNVERIFIED`, `STALE`, `CLOSED`, `EXPIRED`, `SOURCE_UNAVAILABLE`,
  `REJECTED`).
- **`byCountry`** — records grouped by country.
- **`bySource`** — a `SourceMetric[]` per source:
  - `discovered`, `fetched`, `failed` — sourced from **events** when present.
  - `active_verified`, `active_unverified`, `stale`, `closed`, `expired`,
    `source_unavailable`, `rejected` — from the record set.
  - `duplicates`, `enrichment_ok`, `enrichment_failed`.
  - `consecutive_failures` — walked in time order, reset on success.
  - `last_successful_crawl` — from `crawl_complete` events **only**.
- **`duplicate_rate`** — fraction of representations merged rather than created.
- **`enrichment_success_rate`** — fraction of enrichments with `quality_ok`.
- **`avg_age_days`** — average time since posting (freshness).
- **`last_successful_crawl`** — most recent `crawl_complete` event timestamp.
- **`events_available`** — whether event-based source counts were supplied.

Source-level `discovered`/`fetched`/`failed` come from the event log when
present. Without events they are derived conservatively and `events_available`
is `false` so consumers know the counts are inferred.

## Silent-failure detection

A source that stops reporting while the pipeline keeps running is the failure
mode that matters most. It is detectable because:

- `bySource[id].failed` and `consecutive_failures` increment on failure events.
- `last_successful_crawl` goes stale (comparable to `now`) — derived from
  `crawl_complete` events, so a stale record cannot fabricate a "successful
  crawl".
- Records from a failing source transition to `SOURCE_UNAVAILABLE` and appear in
  `byStatus`, so a mass "everything disappeared" is distinguishable from "the
  source is down".
- A source returning empty data after prior success is itself flagged, since
  the pipeline tracks `discovered`/`new` counts per source.

## Persistence-layer query

`jobMetrics(db)` issues real read-only per-status and backlog queries against the
`jobs`/`ingestion_tasks` tables. Metrics that require the proposed migration's
columns/tables are returned as `null` where the schema is not applied — never
silently zero. It is exercised against fixtures, not the live database.

## No fabricated zeros

Where a metric cannot be determined (missing schema, no events, no records), it
is represented explicitly (`null` / `unavailable` / `events_available: false`)
rather than reported as a fabricated zero. The dashboard surfaces availability
distinctly from a genuine zero count.

## Crawler-control isolation

Observability is **read-only** and exposed to operators, not to ordinary users.
There are no crawler controls (start/stop/enqueue) in the user-facing surface;
ingestion is driven by the durable queue and workers, and only operational
readiness/health surfaces reference it.

## Test coverage

`tests/observability.test.ts` covers status counts, per-source breakdowns,
duplicate-rate computation across a merge, enrichment success rate, and
event-based `last_successful_crawl`.
