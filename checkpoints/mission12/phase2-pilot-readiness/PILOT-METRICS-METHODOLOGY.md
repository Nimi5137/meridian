# Mission012 Phase 2 — Pilot Metrics & Measurement Methodology

**Date:** 2026-12-06 (UTC). Defines the dashboard and measurement methodology for the pilot. Every metric is tagged **[measured]** (produced by the pilot run from real/fixture-backed data) or **[estimated]** (planning assumption, not measured). The pilot's core purpose is to convert estimates into measured values.

## 1. Measurement principles

1. **Measured vs. estimated is explicit.** No estimated figure is ever presented as a measured result.
2. **Source-of-truth is the store.** Metrics are computed from the persisted `JobRecord` set (and the recorded ingestion events), not from provider marketing claims.
3. **Bounded and reproducible.** All computations run over bounded, deterministic snapshots so results are reproducible.
4. **Fail-closed gaps.** A metric that cannot be determined is reported as `null`/`unavailable`, never silently zero.

## 2. Metric definitions

| # | Metric | Definition | Source | Tag |
|---|--------|-----------|--------|-----|
| 1 | **Raw listings retrieved** | Count of listing records returned by the adapter in the measurement window (before dedup). | Adapter fetch + `source_ingestion_events.listings_fetched` | [measured] |
| 2 | **Unique canonical listings** | Count of distinct canonical jobs after deduplication (`dedupe_key`). | `jobs` table / `JobRecord.dedupe_key` | [measured] |
| 3 | **Duplicate rate** | `(raw − unique_canonical) / raw`, or fraction of records with `provenance.length > 1`. | `observability.computeMetrics.duplicate_rate` | [measured] |
| 4 | **Active listings** | Count of records with an active status (`ACTIVE_VERIFIED` + `ACTIVE_UNVERIFIED`; `STALE` reported separately). | `jobs.status` / `observability` | [measured] |
| 5 | **Expired and removed listings** | Count of `EXPIRED`, `CLOSED`, `REJECTED` (and `SOURCE_UNAVAILABLE`) records. | `jobs.status` | [measured] |
| 6 | **Median & p95 listing age** | Age = `now − posted_at` (days), over listings with a `posted_at`. Report median and p95. | `JobRecord.posted_at` | [measured] |
| 7 | **Update-detection latency** | Time between a source's listing change and the pipeline observing it (re-fetch → change detection). | Timestamps `source_updated_at` vs `last_fetched_at`/`last_changed_at` | [measured] |
| 8 | **Missing descriptions** | Count (and rate) of listings with an empty `description_clean`. | `JobRecord.description_clean` | [measured] |
| 9 | **Country and language coverage** | Distribution of `location.country` and detected languages across listings. | `JobRecord.location.country`, `languages` | [measured] |
| 10 | **Cost per 1,000 active unique listings** | Total pilot cost (infra + storage/egress + AI token spend for **AI-cleared sources only**) ÷ (active unique ÷ 1000). | Cost ledger + metric #4 | [measured cost] / [estimated unit cost] |

## 3. Dashboard & computation

- **Compute path:** `observability.computeMetrics(records, { now, events })` derives status counts, duplicate rate, enrichment rates, avg age, and per-source metrics from a record snapshot + event log. `jobMetrics(db)` issues the live read-only counts. `monitoring.ingestionHealth(db)` reports queue/lease/stale health.
- **Freshness metrics:** median/p95 age and update-detection latency are computed from the record timestamps over the measurement window (bounded snapshot).
- **Cost:** the cost per 1,000 active unique is computed from an explicit cost ledger; AI token spend is included **only for AI-cleared sources** (USAJOBS, Sweden JobTech). **NAV AI spend is excluded** until scope is confirmed.

## 4. Measured vs. estimated — current state

| Metric | Current value | Tag |
|--------|---------------|-----|
| Active-unique output (Scenario 1, Category A) | 131,625 | **[estimated]** — hypothetical planning placeholder, not measured |
| Active-unique output (Scenario 2) | ~566,000 | **[estimated]** |
| Active-unique output (Scenario 3) | 1,228,500 | **[estimated]** — technical potential only |
| Overlap / freshness retention | 0.55 / 0.65 | **[estimated]** — assumptions with sensitivity ranges |
| All pilot metrics (1–10) | — | **[measured]** — to be produced by the pilot run |

**No measured listing volume exists yet.** The strategy's scenario figures are planning placeholders; the pilot produces the first measured numbers.

## 5. Reporting cadence

- **Per crawl:** raw retrieved, created/updated/merged/rejected, duplicates detected (from `BatchSummary` + source events).
- **Per day:** active/expired/removed counts, duplicate rate, missing-description rate, country/language coverage.
- **Per pilot milestone:** median/p95 age, update-detection latency, cost per 1,000 active unique (cumulative).

## 6. Limitations

- Metrics reflect the **pilot's measured window and sources**; they are not a claim of total worldwide supply.
- Age/latency metrics depend on source-provided timestamps; missing timestamps are excluded (not invented).
- Cost per 1,000 depends on the actual token/infra spend and is only meaningful after a measured run.
