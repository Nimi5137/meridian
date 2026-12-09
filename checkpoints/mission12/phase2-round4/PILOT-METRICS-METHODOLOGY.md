# Mission012 Phase 2 Round 4 — Pilot Metrics & Measurement Methodology

**Date:** 2026-12-06 (UTC). **Round 4 correction:** refines the Round-3 duplicate-rate naming claim — the code identifier is still `duplicate_rate` (not renamed); its formula measures multi-source provenance share. The Round-3 reclassification of all ten metrics, the implementation/measurement separation, and the raw-listings audit are preserved.

## 1. Terminology (corrected)

Two independent axes are tracked for every metric:

- **Implementation status** — whether the computation exists in code:
  - **IMPLEMENTED** — a function computes the metric from available data.
  - **PARTIALLY IMPLEMENTED** — some part exists (data capture / a related measure / a subset) but the requested metric is not fully computed.
  - **NOT IMPLEMENTED** — no computation exists for the requested metric.
- **Measurement status** — whether a value has been produced from a live source run:
  - **MEASURED** — produced from real data.
  - **UNMEASURED** — not yet produced.

**No pilot metric has been measured through a live source run.** Every metric is therefore **UNMEASURED**. A metric may be IMPLEMENTED but still UNMEASURED. **[measured] is not used for future measurements or planned outputs**; it applies only to a value already produced. The labels **IMPLEMENTED/UNMEASURED**, **PARTIALLY IMPLEMENTED/UNMEASURED**, and **NOT IMPLEMENTED/UNMEASURED** are used consistently across all documents.

## 2. Metric definitions with corrected implementation audit

Inspected against actual code in `observability.ts`, `worker.ts`, `store-supabase.ts`, and the proposed migration SQL. Line references are to the Round-2/Round-3 source snapshots (byte-identical; see `source-bundle/SHA256-MANIFEST.txt`).

### 1. Raw listings retrieved — PARTIALLY IMPLEMENTED / UNMEASURED
- **Definition:** Count of listing records returned by the adapter in the measurement window (before dedup).
- **What exists (instrumentation only):** The worker persists the actual fetch count via `recordEvent` (`worker.ts:157–179`), which calls the `record_source_ingestion_event` RPC with `p_fetched`. The proposed migration stores it: `source_ingestion_events.listings_fetched` (`migration:197`) and the `record_source_ingestion_event` RPC inserts it and maintains a `discovered_total` rollup (`migration:520–583`).
- **What is missing (no computation):** The `SourceEvent` interface (`observability.ts:21–27`) carries only `source_id`, `board`, `type`, `at` — it **drops `listings_fetched`**. `computeMetrics` (`observability.ts:143–155`) increments `discovered`/`fetched` **by one per event**, not by the persisted listing count. `jobMetrics` (`observability.ts:259–312`) queries only `jobs` and `ingestion_tasks` and **never reads `source_ingestion_events`**.
- **Conclusion:** There is **persisted event instrumentation** but **no metric that computes raw listing volume**. The current code counts events, not listings. Classified **PARTIALLY IMPLEMENTED** (instrumentation present, computation absent).

### 2. Unique canonical listings — PARTIALLY IMPLEMENTED / UNMEASURED
- **Definition:** Count of distinct canonical jobs after deduplication (`dedupe_key`).
- **What exists:** `computeMetrics` returns `total: records.length` (`observability.ts:233`); each record is a canonical `JobRecord` with a `dedupe_key` (`pipeline.ts:39`, `store-supabase.ts:199`); `jobMetrics` returns a live `total` from `jobs` (`observability.ts:273–276`).
- **What is missing:** **No explicit "unique canonical" metric or field** and **no live distinct-`dedupe_key` count**. `total` is a snapshot record count that relies entirely on the store's upsert-by-(source, source_id) + dedupe having already collapsed duplicates. Uniqueness is an invariant of the store, not a computed metric.

### 3. Duplicate rate (raw-to-unique) — NOT IMPLEMENTED / UNMEASURED
- **Definition (requested):** `(raw listings − unique canonical listings) / raw listings`.
- **What the current code actually computes:** the code property **`duplicate_rate`** (`observability.ts:178`, `observability.ts:238`) is `records with provenance.length > 1 / records.length`. This measures the **proportion of canonical records that have more than one source representation** — i.e. a **multi-source provenance share**, not the raw-to-unique duplicate rate.
- **Correction (Round 4):** The current code property is still named **`duplicate_rate`** — the identifier has **not** been renamed. Its formula **measures multi-source provenance share**; `multi_source_provenance_share` is the **semantic label** for what it computes, not a code identifier. That related measure is **IMPLEMENTED** (as a different quantity). The **requested raw-to-unique duplicate rate is NOT IMPLEMENTED**, because it requires raw listing counts, which are not computed by any metric (see metric 1).
- **What would be required:** A raw listing count (sum of `listings_fetched` from `source_ingestion_events`) and a unique-canonical count, then `(raw − unique) / raw`.

### 4. Active listings — IMPLEMENTED / UNMEASURED
- **Definition:** Count of active-status records (`ACTIVE_VERIFIED` + `ACTIVE_UNVERIFIED`; `STALE` reported separately).
- **Code evidence:** `byStatus` counts per status (`observability.ts:177`); `jobMetrics` issues per-status live counts (`observability.ts:280–296`); `statusToActive` maps status → active flag (`store-supabase.ts:112–113`).
- **Note:** live status counts require the proposed `status` column; until applied, `jobMetrics` returns null for the status breakdown.

### 5. Expired / removed listings — IMPLEMENTED / UNMEASURED
- **Definition:** Count of `EXPIRED`, `CLOSED`, `REJECTED` (and `SOURCE_UNAVAILABLE`) records.
- **Code evidence:** all four statuses counted in `byStatus` and per-source (`observability.ts:66–74`, `observability.ts:177`); live per-status counts in `jobMetrics`.
- **Note:** `STALE` is tracked separately and is not counted as removed.

### 6. Median and p95 listing age — NOT IMPLEMENTED / UNMEASURED
- **Definition:** Age = `now − posted_at` (days), reported as median and p95.
- **What exists:** only `avg_age_days` (the **mean**) is computed (`observability.ts:243`; age accumulation `observability.ts:187–194`).
- **What is missing:** **No median, no p95, no percentile computation anywhere** in `observability.ts` or `monitoring.ts`. The mean is not a substitute for median/p95.

### 7. Update-detection latency — NOT IMPLEMENTED / UNMEASURED
- **Definition:** Time between a source listing change and the pipeline observing it.
- **What exists:** `JobRecord` carries `last_changed_at`, `source_updated_at`, `last_fetched_at` (`normalize.ts:110–112`), and `avg_time_since_verification_days` (`observability.ts:244`) measures time since last *verification*.
- **What is missing:** **No metric computes change-detection latency** (no delta between source-change time and observation time). `avg_time_since_verification_days` is a different concept (verification staleness, not source-change detection).

### 8. Missing descriptions — NOT IMPLEMENTED / UNMEASURED
- **Definition:** Count/rate of listings with an empty `description_clean`.
- **What exists:** `description_clean` is a field on `NormalizedListing`/`JobRecord` (`normalize.ts:108`, `store-supabase.ts:251`).
- **What is missing:** **No metric counts empty/missing descriptions.** The field exists but is not measured.

### 9. Country and language coverage — PARTIALLY IMPLEMENTED / UNMEASURED
- **Definition:** Distribution of `location.country` and detected languages.
- **What exists:** **Country coverage is implemented** — `byCountry` distribution from `record.location.country` (`observability.ts:178–179`, `observability.ts:236`).
- **What is missing:** **Language coverage is not implemented** — the `languages` field exists (`normalize.ts:114`, `store-supabase.ts:250`) but there is **no `byLanguage`/language-distribution metric**.

### 10. Cost per 1,000 active unique listings — NOT IMPLEMENTED / UNMEASURED
- **Definition:** Total pilot cost ÷ (active unique ÷ 1000).
- **What exists:** nothing. There is **no cost ledger, no token/infra cost capture, and no cost metric** in `observability.ts` or `monitoring.ts`.
- **What is missing:** **No cost data or computation.** (AI-cleared-source cost basis would be USAJOBS + Sweden JobTech only; NAV AI excluded until confirmed.)

## 3. Corrected summary table

| # | Metric | Implementation | Measurement | Key code evidence |
|---|--------|----------------|-------------|-------------------|
| 1 | Raw listings retrieved | **PARTIALLY IMPLEMENTED** (instrumentation only) | **UNMEASURED** | `worker.ts:157–179`; `migration:197,520–583`; `observability.ts:21–27,143–155`; `jobMetrics` never reads events |
| 2 | Unique canonical listings | **PARTIALLY IMPLEMENTED** | **UNMEASURED** | `observability.ts:233,273–276`; no explicit canonical-unique metric |
| 3 | Duplicate rate (raw-to-unique) | **NOT IMPLEMENTED** | **UNMEASURED** | code property `duplicate_rate` (unchanged identifier) measures multi-source provenance share (`observability.ts:178,238`); not the raw-to-unique rate |
| 4 | Active listings | **IMPLEMENTED** | **UNMEASURED** | `observability.ts:177,280–296`; `store-supabase.ts:112` |
| 5 | Expired/removed listings | **IMPLEMENTED** | **UNMEASURED** | `observability.ts:66–74,177` |
| 6 | Median & p95 listing age | **NOT IMPLEMENTED** | **UNMEASURED** | only mean `avg_age_days` (`observability.ts:243`) |
| 7 | Update-detection latency | **NOT IMPLEMENTED** | **UNMEASURED** | no such metric; `avg_time_since_verification_days` is different |
| 8 | Missing descriptions | **NOT IMPLEMENTED** | **UNMEASURED** | field exists; no metric |
| 9 | Country & language coverage | **PARTIALLY IMPLEMENTED** | **UNMEASURED** | country `byCountry` yes; language no |
| 10 | Cost per 1,000 active unique | **NOT IMPLEMENTED** | **UNMEASURED** | no cost data/metric |

**Corrected counts: 2 IMPLEMENTED, 3 PARTIALLY IMPLEMENTED, 5 NOT IMPLEMENTED. All 10 UNMEASURED.**

*(Round 2 reported 4/2/4 — corrected to 2/3/5 after the raw-listings and duplicate-rate corrections.)*

## 4. Dashboard & computation

- **Compute path:** `observability.computeMetrics(records, { now, events })` (pure) derives total, byStatus, byCountry, bySource, the `duplicate_rate` property (which measures multi-source provenance share), enrichment rates, mean age, verification age, last_successful_crawl. `observability.jobMetrics(db)` issues live read-only counts from `jobs` + `ingestion_tasks`. `monitoring.ingestionHealth(db)` reports queue/lease/stale health.
- **Live caveat:** `jobMetrics` and the status columns depend on the **proposed** migration; until applied, live status-based metrics return `null`.

## 5. Measured vs. estimated — corrected

| Item | Current value | Tag |
|------|---------------|-----|
| All ten pilot metrics | — | **UNMEASURED** (no live source run has occurred) |
| Active-unique output (Scenario 1, Category A) | 131,625 | **[estimated]** — hypothetical planning placeholder |
| Active-unique output (Scenario 2) | ~566,000 | **[estimated]** |
| Active-unique output (Scenario 3) | 1,228,500 | **[estimated]** — technical potential only |
| Overlap / freshness retention | 0.55 / 0.65 | **[estimated]** — assumptions with sensitivity ranges |

**No measured listing volume exists.** The scenario figures are planning placeholders. Implementation status describes code readiness only and does not imply any measured result. Metrics that are IMPLEMENTED are **UNMEASURED** until a live run produces them.

## 6. Reporting cadence

- **Per crawl:** raw retrieved (once metric 1 is implemented), created/updated/merged/rejected, multi-source provenance share.
- **Per day:** active/expired/removed counts, the `duplicate_rate` property (multi-source provenance share), missing-description rate (once implemented), country/language coverage.
- **Per pilot milestone:** median/p95 age (once implemented), update-detection latency (once implemented), cost per 1,000 active unique (once implemented).

## 7. Limitations

- Metrics reflect the pilot's measured window and sources; they are not a claim of total worldwide supply.
- Age/latency metrics depend on source-provided timestamps; missing timestamps are excluded (not invented).
- Metrics 1, 3 (raw-to-unique), 6, 7, 8, 10 require future development before they can be reported; metrics 2 and 9 are partial and need completion.
- Cost per 1,000 depends on actual token/infra spend and is only meaningful after a measured run; NAV AI spend is excluded until scope is confirmed.
