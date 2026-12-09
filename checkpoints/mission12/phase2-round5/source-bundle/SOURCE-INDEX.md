# Mission012 Phase 2 Round 4 — Source Index

**Date:** 2026-12-06 (UTC). Maps each finding in the Phase-2 executive report to an exact snapshot in the source-review bundle, citing the relevant function/symbol, line range, what the code proves, and what remains unverified. **Line numbers refer to the snapshot files in `source-bundle/`**, which are byte-identical to the repository files (verified via `cmp`; see `SHA256-MANIFEST.txt`).

**Provenance:** The source **snapshots** in this bundle are carried forward **unchanged from Round 2** — no application code was modified in any round, and their hashes are unchanged. This **index/documentation** was created in Round 2 and **updated in Round 4** to correct the duplicate-rate naming claim; it describes the unchanged source code, it does not imply the source itself was modified.

## How to read this index

- **File** — repo-relative path inside the bundle.
- **Symbol** — function, class, or constant cited.
- **Lines** — line range (or single line) in the snapshot.
- **Proves** — what the code establishes (deterministic, from the source).
- **Unverified** — what the source alone does NOT establish (requires a live run, applied schema, or external approval).

---

## 1. ATS connectors and hardened fetch bounds

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/connectors.ts` | `MAX_RESPONSE_BYTES`, `MAX_TOTAL_BYTES`, `MAX_JOBS`, `MAX_PAGES` | 5 | Per-response byte cap (8 MiB), total cap (32 MiB), 10,000-listing cap, 200-page cap. | Bounds are enforced in code; real provider behaviour under these caps is untested against live endpoints. |
| `src/lib/jobs/connectors.ts` | `validUrl` | 6 | Listing URLs must be HTTPS and carry no credentials. | — |
| `src/lib/jobs/connectors.ts` | `readJson` streaming cap | 18–22 | Enforces `content-length` cap and streams/aborts when the response exceeds `MAX_RESPONSE_BYTES`. | — |
| `src/lib/jobs/connectors.ts` | `fetchBoard` | 25–37 | Fetches a board with 30 s `AbortSignal.timeout`, `redirect:'error'`, pagination bounds, Lever `skip`, SmartRecruiters `offset`+`totalFound` integrity. | Covers only the 5 ATS sources (greenhouse, lever, lever_eu, ashby, smartrecruiters). No USAJOBS/NAV/Sweden JobTech connector. |

## 2. Source adapters and onboarding surface

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/sources.ts` | `SourceKind` | 19 | Adapter kinds are `ats`, `public_feed`, `not_implemented`. | — |
| `src/lib/jobs/sources.ts` | `BlockedSourceError` | 21–27 | A distinct error for unimplemented/blocked sources. | — |
| `src/lib/jobs/sources.ts` | `atsAdapter` + 5 registrations (greenhouse, lever, lever_eu, ashby, smartrecruiters) | 88–147 | The only registered adapters delegate to `fetchBoard` ATS connectors. | No adapter exists for the three pilot sources (sweden_jobtech, usajobs, norway_nav). |
| `src/lib/jobs/sources.ts` | workday / `not_implemented` | 158–162 | Workday is registered as `not_implemented` and throws `BlockedSourceError`. | Confirms the adapter-gate: pilots have no adapter. |
| `src/lib/jobs/sources.ts` | `createJsonFeedAdapter` SSRF guard | 190, 228–239 | Config-driven public-feed adapter with private/internal-network rejection and a byte cap that throws `BlockedSourceError`. | Whether Sweden JobTech's endpoint is a permitted feed with a stable field mapping is unverified. |

## 3. Source registry onboarding gate

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/source-registry.ts` | `SourceRegistration` | 33–40 | Registration schema (id, kind, schedule, etc.). | — |
| `src/lib/jobs/source-registry.ts` | `validateSource` | 68–93 | Onboarding gate; `not_implemented` cannot be enabled (line 93). | Registration config for the three pilots is not present. |
| `src/lib/jobs/source-registry.ts` | `find`, `buildRegistry` | 135, 167 | Lookup by source/board/company and registry construction from config. | No pilot source is registered. |

## 4. Supabase record store

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/store-supabase.ts` | `statusToActive` | 112–113 | Maps lifecycle status to the `active` flag (closed statuses → false). | — |
| `src/lib/jobs/store-supabase.ts` | `assertNoError`, `asRows`, `requireUuid` | 131–161 | Fail-closed: DB errors throw; row arrays validated; `jobs.id` must be a valid UUID. | The `jobs.status`/UUID columns exist only under the **proposed** migration. |
| `src/lib/jobs/store-supabase.ts` | `toJobRow`, `rowToRecord` | 163–270 | Maps `JobRecord` ↔ `jobs` row; `dedupe_key` stored but never used as FK; enrichment read from `job_enrichments`. | Requires the proposed schema (`job_source_links`, `job_enrichments`). |
| `src/lib/jobs/store-supabase.ts` | `SupabaseRecordStore` | 320+ | Implements `RecordStore`. | — |
| `src/lib/jobs/store-supabase.ts` | `findCandidates` | 454–466 | Indexed, bounded candidate lookup ordered by `dedupe_key`. | — |
| `src/lib/jobs/store-supabase.ts` | `findBySourceBoard` | 503–581 | True keyset pagination over DISTINCT `job_source_board_canonical`; `LINK_PAGE=500`, `JOB_BATCH=100`, `.gt(job_id, cursor)`. | Keyset relies on `job_source_board_canonical` (proposed). Verified only against pg-mem fixtures. |

## 5. Ingestion worker

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/worker.ts` | `runIngestion` (legacy) | 36–56 | Legacy path: enqueue → claim (≤10) → process in batches of 100. | — |
| `src/lib/jobs/worker.ts` | `runMission12Ingestion` | 185–263 | Mission012 path: lease-fenced claim (`maxClaims=10`, `batchSize=100`), registry-resolve, fetch, `processBatch`, commit via `commit_ingestion_records` RPC in batches of ≤100 (`COMMIT_BATCH=100`). | The `commit_ingestion_records` / `record_source_ingestion_event` RPCs are **proposed**, not applied. |
| `src/lib/jobs/worker.ts` | `record_source_ingestion_event` | 167 | Persists a source ingestion event after processing. | Event table (`source_ingestion_events`) is proposed. |
| `scripts/ingestion-worker.ts` | `MISSION12_INGESTION`, `MISSION12_SOURCES_JSON` | 9–15 | Worker is opt-in (`MISSION12_INGESTION=1`); registry built from `MISSION12_SOURCES_JSON`. | Opt-in is deployment config; not enabled here. |
| `scripts/ingestion-worker.ts` | `buildEnrichmentConfig` | 31–53 | Wires the real `aiForTask` provider or returns `enrichment: undefined` with an explicit warning (no silent mock). | Provider key/model are deployment credentials; not configured here. |

## 6. Pipeline orchestration

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/pipeline.ts` | `RecordStore` interface | 66+ | The store contract the worker and pipeline use. | — |
| `src/lib/jobs/pipeline.ts` | `DEFAULT_BATCH_SIZE` | 327 | Default batch size 100. | — |
| `src/lib/jobs/pipeline.ts` | `InMemoryRecordStore`, `CollectingRecordStore` | 480, 608 | Test/collecting stores for fixtures and batched commits. | Not the production store. |
| `src/lib/jobs/pipeline.ts` | `processBatch`, `runEnrichment`, `reconcileCrawl`, `processListing` | (present throughout) | normalize → dedupe → lifecycle → enrich → record; per-listing errors → rejected; complete-crawl reconciliation. | Full behaviour verified only via tests/fixtures, not a live run. |

## 7. Deduplication

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/dedupe.ts` | `DEFAULT_DESCRIPTION_THRESHOLD`, `DEFAULT_MERGE_THRESHOLD` | 47–48 | Description Jaccard ≥0.85; merge score ≥0.6. | Thresholds are tuning constants, not measured against real multi-source data. |
| `src/lib/jobs/dedupe.ts` | `canonicalKey` | 75 | Deterministic canonical key derivation. | — |
| `src/lib/jobs/dedupe.ts` | `findDuplicate`, `mergeProvenance` | 95–193 | Deterministic multi-signal duplicate detection; different-employer listings are not merged (line 115). | Real-world overlap rate (the 0.55 assumption) is unmeasured. |

## 8. Normalization

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/normalize.ts` | `NormalizedListing` | 79–115 | Rich normalized model (location, requirements, description, freshness fields). | — |
| `src/lib/jobs/normalize.ts` | `cleanDescription` | 359 | Description cleaning with a size cap. | — |
| `src/lib/jobs/normalize.ts` | `fromFlatJob` | 500 | Flat-job → normalized mapping (format-only normalizers). | Provider-specific field mapping for the three pilots is unverified. |
| `src/lib/jobs/normalize.ts` | HTTPS URL validation | 395 | Non-HTTPS / credentialed URLs are a hard error. | — |

## 9. Job lifecycle

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/lifecycle.ts` | status union incl. `SOURCE_UNAVAILABLE` | 19 | Closed-status vocabulary. | — |
| `src/lib/jobs/lifecycle.ts` | `closeAfterMisses` option | 60 | Configurable miss-to-close threshold. | Default applied in production is unverified. |
| `src/lib/jobs/lifecycle.ts` | `nextVerificationAt` | 91–110 | Pure adaptive next-verification schedule; `SOURCE_UNAVAILABLE` short-circuits; never closes on a single miss. | — |
| `src/lib/jobs/lifecycle.ts` | state machine | 135+ | Deterministic transitions; preserves `posted_at`. | NAV's "immediate removal/update" compliance depends on reconciliation cadence, unverified live. |

## 10. Enrichment

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/enrichment.ts` | `jobEnrichmentSchema` | 25–61 | Zod schema for enrichment output. | — |
| `src/lib/jobs/enrichment.ts` | `shouldEnrich` | 91–100 | Content-hash-based reuse; degraded enrichments retried. | — |
| `src/lib/jobs/enrichment.ts` | `enrichListing`, `enrichBatch` | 138–215 | Injected-adapter enrichment; failure → degraded, fabrication-free result. | **NAV AI enrichment is conditional** — the adapter-level wiring must exclude NAV until NAV confirms AI scope. No NAV-specific exclusion flag is implemented in the source. |

## 11. Monitoring

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/monitoring.ts` | `ingestionHealth` | 7–19 | Read-only point-in-time counts (enabled/overdue boards, queued/running/failed tasks, stale listings). | Point-in-time indicator only; not proof of scheduler/source health. |

## 12. Observability / metrics

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/jobs/observability.ts` | `SourceEvent` | 21–27 | Event vocabulary (`source_id`, `board`, `type`, `at`). **Drops `listings_fetched`** — the persisted fetch count is not carried into metrics. | Event table is proposed. |
| `src/lib/jobs/worker.ts` | `recordEvent` | 157–179 | **Persists event instrumentation**: calls `record_source_ingestion_event` RPC with `p_fetched` (the actual listing count). | This is data capture, not a metric computation. |
| `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql` | `source_ingestion_events.listings_fetched`, `record_source_ingestion_event` RPC | 191–206, 520–583 | Proposed schema stores `listings_fetched` and maintains a `discovered_total` rollup. | Schema is PROPOSED, not applied; no metric consumes it. |
| `src/lib/jobs/observability.ts` | `computeMetrics` | 116–247 | Pure metric derivation: total, byStatus, byCountry, bySource, the code property **`duplicate_rate`** (formula `provenance.length>1 / records.length`, which **measures multi-source provenance share**), enrichment_success_rate, **avg_age_days (mean)**, avg_time_since_verification_days, last_successful_crawl. **Counts events (discovered/fetched +=1), not listings.** | **No raw listing volume; no median/p95 age; no update-detection latency; no missing-description count; no language coverage; no cost metric.** |
| `src/lib/jobs/observability.ts` | `jobMetrics` | 259–312 | Live read-only per-status counts + total + backlog from `jobs` + `ingestion_tasks`; **never queries `source_ingestion_events`**; returns null where the proposed `status` column is absent. | Live path requires the proposed schema; returns null until applied. |

**Correction note (Round 3, refined Round 4):** `computeMetrics` counts **events** (one per fetch) for `discovered`/`fetched`, not the persisted `listings_fetched`. `jobMetrics` never reads the event table. Therefore **no metric computes raw listing volume** — the worker persists instrumentation, but the metric computation is absent. The code property `duplicate_rate` (identifier unchanged, not renamed) has a formula that **measures multi-source provenance share**; it is **not** the raw-to-unique duplicate rate, which remains NOT IMPLEMENTED. `multi_source_provenance_share` is the semantic label for what `duplicate_rate` computes, not a code identifier.

## 13. Proposed migration and schema gate

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql` | Status header | 1–24 | **`STATUS: PROPOSED — NOT APPLIED`**; documentation-only; deliberately **not** under `supabase/migrations/`; cites the unresolved **40-vs-50** file discrepancy; requires separate governance review; idempotent/additive. | Not applied to any database; code is exercised only against fixtures. |
| `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql` | `commit_ingestion_records` / `record_source_ingestion_event` RPCs | (defined in file) | Lease-fenced transactional commit writing jobs + provenance + enrichment using the real canonical `jobs.id` FK. | RPCs do not exist on the live DB. |

## 14. Readiness / credential configuration surface

| File | Symbol | Lines | Proves | Unverified |
|------|--------|-------|--------|-----------|
| `src/lib/readiness.ts` | `readiness` | 7–21 | Env-based integration checks (Supabase, AI providers, ingestion worker, etc.); reports `not configured` / `configured; unverified`. | No pilot-source credentials are present; AI provider keys are deployment-only. |
| `.env.example` | — | (full file) | The credential surface (env var names only, no secrets). | No pilot credential values are stored or verified. |

## Cross-cutting: the three gates

- **Schema gate:** every Mission012 code path above references proposed columns/tables/RPCs (`jobs.status`, `job_source_links`, `job_enrichments`, `commit_ingestion_records`, `record_source_ingestion_event`). None are applied — see the migration status header.
- **Adapter gate:** the adapter surface (`sources.ts` 88–147, `source-registry.ts` 68–93) registers only ATS adapters; no pilot adapter exists.
- **Credential/approval gate:** `readiness.ts` and `.env.example` show the config surface; USAJOBS/NAV credentials and NAV AI-scope approval are external and unverified.
