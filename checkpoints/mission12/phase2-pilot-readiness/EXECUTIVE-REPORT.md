# Mission012 Phase 2 — Live Job-Supply Pilot Readiness: Executive Report

**Date:** 2026-12-06 (UTC). **Task type:** readiness and implementation-planning. **READ-ONLY — no production infrastructure was modified.**

## 1. Purpose and scope

This report turns the accepted Global Job Data Acquisition Strategy into a practical, evidence-based pilot for acquiring large volumes of current job listings. It audits the existing ingestion architecture, defines the first three source pilots (Sweden JobTech, USAJOBS, Norway NAV), establishes measurable pilot metrics, and produces an executable pilot plan. **It does not authorize any production change, migration, credential change, paid subscription, deployment, or real job application.**

## 2. Headline conclusion

The ingestion **engine is largely built and tested**, but it is **not yet runnable against the three pilot sources in production**. Three readiness gates must be cleared before any live acquisition:

1. **Schema gate (hard blocker):** the Mission012 job-lifecycle schema (`jobs` lifecycle columns, `job_source_links`, `job_enrichments`, `source_ingestion_events`, the `commit_ingestion_records` RPC, `record_source_ingestion_event`) is **PROPOSED, NOT APPLIED**. It is deliberately outside `supabase/migrations/` and must undergo separate governance review before application. Until it is applied, the Mission012 pipeline can only be exercised against fixtures/mocks/pg-mem, never the live database.
2. **Adapter gate:** **none of the three pilot sources has an adapter.** The registered adapters are `greenhouse`, `lever`, `lever_eu`, `ashby`, `smartrecruiters` (employer ATS boards) plus `workday` (not implemented). Sweden JobTech may be servable by the generic hardened JSON-feed adapter (public feed); **USAJOBS and NAV require new authenticated API adapters** (API key / private JWT token) that do not exist yet.
3. **Credential / approval gate:** USAJOBS and NAV require registration, terms acceptance, and credentials. NAV additionally has a **conditional AI restriction** that must be resolved before any NAV enrichment. Operational eligibility is **not verified** for any source.

**No measured listing volume exists.** The strategy's scenario figures (131,625 / ~566,000 / 1,228,500 active-unique) are **hypothetical planning placeholders**, not measured results. The pilot's job is to produce the first measured numbers.

## 3. Existing implementation audit (what is already built)

The Mission012 ingestion architecture is implemented under `src/lib/jobs/` and is **fully unit-tested**: **198 tests across 12 files pass** (see `phase2-test-evidence.txt`). Components:

| Component | Module | Status |
|-----------|--------|--------|
| Source adapters & connector interfaces | `connectors.ts`, `sources.ts` | Implemented (5 ATS boards + generic JSON-feed adapter + SSRF guard) |
| Supabase record-store integration | `store-supabase.ts` | Implemented (fail-closed, real FKs, indexed bounded reads) |
| Ingestion worker & batching | `worker.ts` | Implemented (legacy `runIngestion` preserved; `runMission12Ingestion` opt-in) |
| Canonicalization & deduplication | `normalize.ts`, `dedupe.ts` | Implemented (multi-signal deterministic dedupe) |
| Job lifecycle & expiration | `lifecycle.ts` | Implemented (deterministic state machine) |
| Enrichment pipeline | `enrichment.ts` | Implemented (content-hash-gated, degraded fallback, no fabrication) |
| Keyset pagination | `store-supabase.ts` (`findBySourceBoard`) | Implemented (TRUE keyset on `job_id`, bounded memory) |
| Monitoring & freshness metrics | `monitoring.ts`, `observability.ts` | Implemented (health counts, dataset/per-source metrics) |
| Source registry & scheduling | `source-registry.ts` | Implemented (operator-managed registration/validation) |
| Pipeline orchestration | `pipeline.ts` | Implemented (`processBatch`, `reconcileCrawl`, `CollectingRecordStore`) |

**No working component was rewritten.** Mission006/Mission007 functionality and all accepted Mission012 corrections are preserved. The legacy `runIngestion` path remains the default; the Mission012 path is opt-in via `MISSION12_INGESTION=1`.

## 4. The three pilot sources (all Category A — legally cleared)

| Source | Legal basis | AI enrichment | Credentials | Operational status |
|--------|-------------|---------------|-------------|---------------------|
| **Sweden JobTech** (Platsbanken) | CC0 1.0 | **Cleared** | API key / keyless | Not verified |
| **USAJOBS** (OPM) | Open licence (44 U.S.C.) | **Cleared** | API key + terms acceptance | Not verified |
| **Norway NAV** (Arbeidsplassen) | Contractual API terms | **Conditional** | Registration + written terms + private JWT | Not verified |

**NAV AI restriction is binding:** NAV may be acquired, stored, and displayed, but **must not be sent through AI enrichment** until NAV confirms its AI-processing scope in writing. This is preserved unchanged from the accepted strategy.

## 5. Pilot metrics (measured vs. estimated)

The dashboard and measurement methodology are defined in `PILOT-METRICS-METHODOLOGY.md`. Every metric is tagged **measured** (from the pilot run) or **estimated** (planning assumption). The pilot's primary deliverable is the first **measured** set: raw retrieved, unique canonical, duplicate rate, active listings, expired/removed, median & p95 age, update-detection latency, missing descriptions, country/language coverage, and cost per 1,000 active unique listings.

## 6. Executable pilot plan (summary)

The source-by-source sequence, test plan, credentials, approvals, and acceptance criteria are in `IMPLEMENTATION-SEQUENCE.md`, `PILOT-ACCEPTANCE-CRITERIA.md`, and `CREDENTIAL-APPROVAL-CHECKLIST.md`. **Tasks completable locally without credentials:** adapter development against fixtures/mocks, canonicalization/dedupe/lifecycle/enrichment tests, keyset-pagination tests, metric-computation tests, and the proposed-migration pg-mem contract tests. **Tasks requiring user action or external approval:** applying the proposed migration (governance review), registering with USAJOBS/NAV, accepting terms, obtaining API keys / private tokens, configuring the AI provider, and any paid subscription (none required for the three pilots — all are free).

## 7. Strict boundaries honored

- No migration applied or pushed; the proposed schema remains documentation-only.
- No hosted Supabase modified; no production credentials/config changed.
- No paid provider subscription started (all three pilots are free).
- No deploy/publish; no real job applications; no crawl of real listings.
- No source added whose commercial rights are not established (only Category A pilots).
- No claim of millions of listings without measured evidence.

## 8. Status

**Mission012 is NOT complete or accepted.** This is a readiness and planning deliverable. The pilot cannot begin live acquisition until the three gates above are cleared.
