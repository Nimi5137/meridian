# MISSION012 — Mission Roadmap Update

## Position in the roadmap

Mission012 builds the **global job discovery & enrichment substrate** that sits
between raw sources and the Mission006/007 matching/search layer. It is a
foundational capability: once live, it is the source of fresh, deduplicated,
verified, evidence-backed job data that the existing matching engine and job
search consume. Correction round 2 connects the in-memory modules to Meridian's
**real persistent** job-ingestion infrastructure.

## Status of Mission012 scope

| Milestone | Status |
|---|---|
| Reconnaissance & baseline | ✅ Complete (green baseline captured) |
| Data model & normalization | ✅ Implemented + tested |
| Freshness/lifecycle engine | ✅ Implemented + tested |
| Deduplication & provenance | ✅ Implemented + tested |
| Evidence-backed enrichment | ✅ Implemented + tested (change-aware, persistence-safe) |
| Staged ingestion pipeline | ✅ Implemented + tested |
| Modular source-adapter architecture | ✅ Implemented + tested (ATS adapters; Workday blocked; JSON-feed generic, SSRF-guarded) |
| Operator source registry | ✅ Implemented + tested |
| Persistent Supabase store | ✅ Implemented + mock-tested (fail-closed, real-UUID FKs) |
| Durable Mission012 worker | ✅ Implemented + mock-tested (registry → adapter → pipeline → fenced commit) |
| Lease-fenced `commit_ingestion_records` RPC | ✅ Defined in proposed migration (live exec ⛔ BLOCKED) |
| Observability (event-based) | ✅ Implemented + tested |
| Scale benchmark (100k synthetic) | ✅ Implemented + run |
| Validation (tsc/lint/vitest/build) | ✅ All green (68 files / 727 tests) |
| Proposed schema migration | ✅ Defined (not applied — governance pending) |
| Live source verification | ⛔ Blocked (sandbox network) |
| Live RPC execution | ⛔ Blocked (migration not applied) |
| Scheduler/source-registration deployment | ⛔ Deployment dependency (documented) |

## What this unlocks downstream

- **Mission006/007 matching & search** gain a continuous, fresh, verified feed
  of jobs with structured, evidence-backed requirements — without changing the
  protected deterministic engine or the matching contract.
- **Coverage** scales by registering new `SourceAdapter`s; no pipeline change
  is needed to add a board.
- **Trust** comes from the explicit lifecycle model and provenance, so users can
  see freshness and origin rather than a bare "active" flag.
- **Operational visibility** comes from the durable worker, lease-fenced
  commits, and event-based source health, making silent source failure
  detectable rather than a silent zero.

## Follow-up work required (out of this mission's scope)

1. **Governance review** of the proposed migration; reconcile the 40-vs-50
   migration discrepancy; then apply the schema in a reviewed deployment. Once
   applied, `commit_ingestion_records` and `record_source_ingestion_event` become
   live-executable, and live integration tests can replace the mock/in-memory
   ones.
2. **Live adapter verification** once network access and permitted credentials
   are available (Greenhouse/Lever/Ashby/SmartRecruiters first).
3. **Workday** requires an authorized, documented feed. **Workable** now has a
   fixture-tested public-jobs adapter but remains commercially disabled until
   written permission is approved. Adzuna and Jooble adapters exist but remain
   disabled pending their keys and commercial terms review.
4. **Scheduler/queue wiring** in the deployment environment: set
   `MISSION12_INGESTION=1` and supply `MISSION12_SOURCES_JSON` (documented in
   BLOCKERS-AND-REQUIREMENTS.md). The legacy `runIngestion` path remains the
   default and is preserved.
5. **Operator dashboards** for the observability metrics (the metrics are
   implemented; presentation is a UI follow-up).

## Coordination with other missions

- **Mission006 / Mission007**: protected and untouched; Mission012 feeds them.
- **Mission008 / Mission013**: audit findings and evidence preserved.
- **Mission011 / Mission009 / Mission010 / Mission014**: not started;
  Mission012 does not touch them.

## Honest status statement

This mission delivers a **working, tested, deterministic-first foundation** for
global job discovery and enrichment, now **integrated with Meridian's real
persistent ingestion infrastructure** (Supabase store, durable lease-fenced
worker, source registry, event-based observability). It does **not** deliver
verified live external integrations, applied schema changes, live RPC execution,
or evidence of real job volume. Every limitation is documented rather than
papered over.


## Provider coverage update — 19 December 2026

A Workable public-careers adapter is now registered in the source-adapter layer. It uses only the vendor-documented public `/api/accounts/{subdomain}?details=true` endpoint, maps the public jobs array with original application/source links and employer metadata, enforces an 8 MiB response limit and a 250-listing cap, and reports a capped response as partial. Fixture tests cover permission gating, subdomain validation, mapping, safe HTTPS links, malformed records, response shape, registration and record-cap behavior.

This is code-level adapter coverage, not live provider evidence. No Workable subdomain has been registered or queried. The `WORKABLE_COMMERCIAL_USE_APPROVED` flag is false by default and must remain false until written approval for Meridian's intended aggregation, retention, enrichment and display has been reviewed. See `docs/mission12/WORKABLE-SOURCE-ONBOARDING.md`. The current `MISSION12_SOURCES_JSON` setting replaces the default global registration list, so a Workable entry must be added to the complete operator-managed source array rather than replacing other sources.
