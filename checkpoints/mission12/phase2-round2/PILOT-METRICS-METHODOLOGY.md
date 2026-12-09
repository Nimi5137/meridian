# Mission012 Phase 2 Round 2 — Pilot Metrics & Measurement Methodology

**Date:** 2026-12-06 (UTC). Defines the dashboard and measurement methodology for the pilot, and — new in this round — the **implementation audit** that labels each metric's current status against the actual code and stored schema. Every metric is tagged **[measured]** (produced by a real/fixture-backed pilot run) or **[estimated]** (planning assumption, not measured). The implementation status is separate from the measured/estimated tag: a metric can be implemented in code yet still unmeasured until a live run occurs.

## 1. Measurement principles

1. **Measured vs. estimated is explicit.** No estimated figure is presented as a measured result.
2. **Implementation status is explicit.** A metric is only reported as a working dashboard figure if its computation is implemented, not merely because its data fields exist.
3. **Source-of-truth is the store.** Metrics are computed from the persisted `JobRecord` set and recorded ingestion events, not from provider claims.
4. **Fail-closed gaps.** A metric that cannot be determined is reported `null`/`unavailable`, never silently zero.

## 2. Metric definitions with implementation status

The ten pilot metrics, each labeled against the current code (`src/lib/jobs/observability.ts`, `src/lib/jobs/monitoring.ts`, `src/lib/jobs/store-supabase.ts`) and the **proposed** (not-applied) schema.

### 1. Raw listings retrieved — **IMPLEMENTED**
- **Definition:** Count of listing records returned by the adapter in the measurement window (before dedup).
- **Code evidence:** `SourceEvent` type + event seeding in `computeMetrics` (`observability.ts:21–27`, `observability.ts:135–160`); `discovered`/`fetched` incremented from `fetch_success`/`crawl_complete` events; fallback derivation from records when no events.
- **Note:** depends on `source_ingestion_events` (proposed). Counts are accurate when events are recorded; without events, `events_available` is false and counts are inferred.

### 2. Unique canonical listings — **PARTIALLY IMPLEMENTED**
- **Definition:** Count of distinct canonical jobs after deduplication (`dedupe_key`).
- **What exists:** `computeMetrics` returns `total: records.length` (`observability.ts:233`); each record is a canonical `JobRecord` with a `dedupe_key` (`pipeline.ts:39`, `store-supabase.ts:199`); `jobMetrics` returns a live `total` count (`observability.ts:273–276`).
- **What is missing:** There is **no explicit "unique canonical" metric or field** and **no live distinct-`dedupe_key` count query**. `total` is a snapshot record count that relies entirely on the store's upsert-by-(source, source_id) + dedupe having already collapsed duplicates. Uniqueness is an invariant of the store, not a computed metric.

### 3. Duplicate rate — **IMPLEMENTED**
- **Definition:** `(raw − unique_canonical) / raw`, or fraction of records with multiple sources.
- **Code evidence:** `duplicate_rate` computed from `record.provenance.length > 1` (`observability.ts:178`, `observability.ts:238`); per-source `duplicates` counter.
- **Note:** duplicate detection logic itself is `dedupe.ts:95–193` (Jaccard ≥0.85, merge ≥0.6). The rate is computed but only meaningful after a real multi-source run.

### 4. Active listings — **IMPLEMENTED**
- **Definition:** Count of active-status records (`ACTIVE_VERIFIED` + `ACTIVE_UNVERIFIED`; `STALE` reported separately).
- **Code evidence:** `byStatus` counts per status (`observability.ts:177`); `jobMetrics` issues per-status live counts (`observability.ts:280–296`); `statusToActive` maps status → active flag (`store-supabase.ts:112–113`).
- **Note:** the active count is the sum of the two active statuses; derivable and live-queryable (subject to the proposed `status` column).

### 5. Expired / removed listings — **IMPLEMENTED**
- **Definition:** Count of `EXPIRED`, `CLOSED`, `REJECTED` (and `SOURCE_UNAVAILABLE`) records.
- **Code evidence:** all four statuses are counted in `byStatus` and per-source (`observability.ts:177`, status keys at `observability.ts:66–74`); live per-status counts in `jobMetrics`.
- **Note:** `STALE` is tracked separately and is not counted as removed.

### 6. Median and p95 listing age — **NOT IMPLEMENTED**
- **Definition:** Age = `now − posted_at` (days), reported as median and p95.
- **What exists:** only `avg_age_days` (the **mean**) is computed (`observability.ts:243`; age accumulation at `observability.ts:187–194`).
- **What is missing:** **No median, no p95, no percentile computation anywhere** in `observability.ts` or `monitoring.ts` (verified by full read + grep). The mean is not a substitute for median/p95. Requires future development.

### 7. Update-detection latency — **NOT IMPLEMENTED**
- **Definition:** Time between a source listing change and the pipeline observing it.
- **What exists:** the `JobRecord` carries `last_changed_at`, `source_updated_at`, `last_fetched_at` (`normalize.ts:110–112`), and `avg_time_since_verification_days` (`observability.ts:244`) measures time since last *verification*.
- **What is missing:** **No metric computes change-detection latency** (no delta between source change time and observation time). `avg_time_since_verification_days` is a different concept (verification staleness, not source-change detection). Requires future development.

### 8. Missing descriptions — **NOT IMPLEMENTED**
- **Definition:** Count/rate of listings with an empty `description_clean`.
- **What exists:** `description_clean` is a field on `NormalizedListing`/`JobRecord` (`normalize.ts:108`, `store-supabase.ts:251`).
- **What is missing:** **No metric counts empty/missing descriptions.** The field exists but is not measured. Requires future development.

### 9. Country and language coverage — **PARTIALLY IMPLEMENTED**
- **Definition:** Distribution of `location.country` and detected languages.
- **What exists:** **Country coverage is implemented** — `byCountry` distribution from `record.location.country` (`observability.ts:178–179`, `observability.ts:236`).
- **What is missing:** **Language coverage is not implemented** — the `languages` field exists on `JobRecord` (`normalize.ts:114`, `store-supabase.ts:250`) but there is **no `byLanguage`/language-distribution metric**. Country yes, language no.

### 10. Cost per 1,000 active unique listings — **NOT IMPLEMENTED**
- **Definition:** Total pilot cost ÷ (active unique ÷ 1000).
- **What exists:** nothing. There is **no cost ledger, no token/infra cost capture, and no cost metric** in `observability.ts` or `monitoring.ts`.
- **What is missing:** **No cost data or computation.** Requires future development (and the AI-cleared-source cost basis: USAJOBS + Sweden JobTech only; NAV AI excluded until confirmed).

## 3. Summary table

| # | Metric | Implementation status | Key code evidence |
|---|--------|----------------------|-------------------|
| 1 | Raw listings retrieved | **IMPLEMENTED** | `observability.ts:135–160` (events) |
| 2 | Unique canonical listings | **PARTIALLY IMPLEMENTED** | `observability.ts:233` (`total`); no explicit canonical-unique metric |
| 3 | Duplicate rate | **IMPLEMENTED** | `observability.ts:178,238` |
| 4 | Active listings | **IMPLEMENTED** | `observability.ts:177,280–296`; `store-supabase.ts:112` |
| 5 | Expired/removed listings | **IMPLEMENTED** | `observability.ts:66–74,177` |
| 6 | Median & p95 listing age | **NOT IMPLEMENTED** | only mean `avg_age_days` at `observability.ts:243` |
| 7 | Update-detection latency | **NOT IMPLEMENTED** | no such metric; only `avg_time_since_verification_days` |
| 8 | Missing descriptions | **NOT IMPLEMENTED** | field exists; no metric |
| 9 | Country & language coverage | **PARTIALLY IMPLEMENTED** | country `byCountry` yes; language no |
| 10 | Cost per 1,000 active unique | **NOT IMPLEMENTED** | no cost data/metric |

**Counts:** 4 IMPLEMENTED, 2 PARTIALLY IMPLEMENTED, 4 NOT IMPLEMENTED.

## 4. Dashboard & computation

- **Compute path:** `observability.computeMetrics(records, { now, events })` (pure) derives total, byStatus, byCountry, bySource, duplicate_rate, enrichment rates, mean age, verification age, last_successful_crawl. `observability.jobMetrics(db)` issues live read-only counts. `monitoring.ingestionHealth(db)` reports queue/lease/stale health.
- **Live caveat:** `jobMetrics` and the status columns depend on the **proposed** migration; until it is applied, live status-based metrics return `null`.

## 5. Measured vs. estimated — current state

| Item | Current value | Tag |
|------|---------------|-----|
| Active-unique output (Scenario 1, Category A) | 131,625 | **[estimated]** — hypothetical planning placeholder |
| Active-unique output (Scenario 2) | ~566,000 | **[estimated]** |
| Active-unique output (Scenario 3) | 1,228,500 | **[estimated]** — technical potential only |
| Overlap / freshness retention | 0.55 / 0.65 | **[estimated]** — assumptions with sensitivity ranges |
| All pilot metrics (1–10) | — | **[measured]** — to be produced by the pilot run |

**No measured listing volume exists yet.** The scenario figures are planning placeholders; the pilot produces the first measured numbers. Implementation status above describes code readiness only — it does not imply any measured result.

## 6. Reporting cadence

- **Per crawl:** raw retrieved, created/updated/merged/rejected, duplicates (from `BatchSummary` + source events).
- **Per day:** active/expired/removed counts, duplicate rate, missing-description rate (once implemented), country/language coverage.
- **Per pilot milestone:** median/p95 age (once implemented), update-detection latency (once implemented), cost per 1,000 active unique (once implemented).

## 7. Limitations

- Metrics reflect the pilot's measured window and sources; they are not a claim of total worldwide supply.
- Age/latency metrics depend on source-provided timestamps; missing timestamps are excluded (not invented).
- Four metrics (median/p95 age, update latency, missing descriptions, cost/1k) require future development before they can be reported; two (unique canonical, language coverage) are partial and need completion.
- Cost per 1,000 depends on actual token/infra spend and is only meaningful after a measured run; NAV AI spend is excluded until scope is confirmed.
