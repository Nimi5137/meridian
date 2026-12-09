# MISSION012 — Observability

Silent source failure must be detectable. This mission derives metrics directly
from the data model, so observability is a pure function of the record set — no
separate instrumentation to drift out of sync.

## Metrics (`computeMetrics(records, {now})`)

Computed over `JobRecord[]`:

- **`total`** — record count.
- **`byStatus`** — counts per lifecycle status (`ACTIVE_VERIFIED`,
  `ACTIVE_UNVERIFIED`, `STALE`, `CLOSED`, `EXPIRED`, `SOURCE_UNAVAILABLE`,
  `REJECTED`). This is how you answer "how many active verified jobs do we have".
- **`byCountry`** — active records grouped by country, for coverage and
  cross-border visibility.
- **`bySource`** — a `SourceMetric[]` per source:
  - `discovered`, `new`, `fetched`, `failed` counts
  - `active_verified`, `active_unverified`, `stale`
  - `closed`, `expired`
  - `duplicate_rate`
  - `enrichment_success_rate`
  - `last_successful_crawl`
- **`duplicate_rate`** — fraction of representations merged rather than created,
  a direct signal of how much cross-source overlap exists.
- **`enrichment_success_rate`** — fraction of enrichments with `quality_ok`.
- **`avg_age_days`** — average time since posting (freshness).
- **`last_successful_crawl`** — most recent source success timestamp.

## Silent-failure detection

A source that stops reporting while the pipeline keeps running is the failure
mode that matters most. It is detectable because:

- `bySource[id].failed` and `consecutive_failures` increment on failure.
- `last_successful_crawl` goes stale (comparable to `now`).
- Records from a failing source transition to `SOURCE_UNAVAILABLE` and appear in
  `byStatus`, so a mass "everything disappeared" is distinguishable from "the
  source is down".
- A source returning empty data after prior success is itself flagged, since
  the pipeline tracks `discovered`/`new` counts per source.

## Persistence-layer query

`jobMetrics(db)` is a read-only Supabase query stub that maps these metrics onto
the database (the proposed `source_metrics_daily` snapshot table and the
`jobs`/`job_boards` columns). It is intentionally a stub in this mission: it
defines the contract and is exercised against fixtures, not the live database.

## Crawler-control isolation

Observability is **read-only** and exposed to operators, not to ordinary users.
There are no crawler controls (start/stop/enqueue) in the user-facing surface;
ingestion is driven by the durable queue and workers, and only operational
readiness/health surfaces reference it.

## Test coverage

`tests/observability.test.ts` covers status counts, per-source breakdowns,
duplicate-rate computation across a merge, and enrichment success rate.
