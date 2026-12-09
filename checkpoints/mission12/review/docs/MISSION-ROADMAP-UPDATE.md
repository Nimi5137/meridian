# MISSION012 — Mission Roadmap Update

## Position in the roadmap

Mission012 builds the **global job discovery & enrichment substrate** that sits
between raw sources and the Mission006/007 matching/search layer. It is a
foundational capability: once live, it is the source of fresh, deduplicated,
verified, evidence-backed job data that the existing matching engine and job
search consume.

## Status of Mission012 scope

| Milestone | Status |
|---|---|
| Reconnaissance & baseline | ✅ Complete (green baseline captured) |
| Data model & normalization | ✅ Implemented + tested |
| Freshness/lifecycle engine | ✅ Implemented + tested |
| Deduplication & provenance | ✅ Implemented + tested |
| Evidence-backed enrichment | ✅ Implemented + tested |
| Staged ingestion pipeline | ✅ Implemented + tested |
| Modular source-adapter architecture | ✅ Implemented + tested (ATS adapters; Workday blocked; JSON-feed generic) |
| Observability | ✅ Implemented + tested |
| Scale benchmark (100k synthetic) | ✅ Implemented + run |
| Validation (tsc/lint/vitest/build) | ✅ All green |
| Proposed schema migration | ✅ Drafted (not applied — governance pending) |
| Live source verification | ⛔ Blocked (sandbox network) |
| Scheduler/queue configuration | ⛔ Deployment dependency (documented) |

## What this unlocks downstream

- **Mission006/007 matching & search** gain a continuous, fresh, verified feed
  of jobs with structured, evidence-backed requirements — without changing the
  protected deterministic engine or the matching contract.
- **Coverage** scales by registering new `SourceAdapter`s; no pipeline change
  is needed to add a board.
- **Trust** comes from the explicit lifecycle model and provenance, so users can
  see freshness and origin rather than a bare "active" flag.

## Follow-up work required (out of this mission's scope)

1. **Governance review** of the proposed migration; reconcile the 40-vs-50
   migration discrepancy; then apply the schema in a reviewed deployment.
2. **Live adapter verification** once network access and permitted credentials
   are available (Greenhouse/Lever/Ashby/SmartRecruiters first).
3. **Workday / Workable / Adzuna / Jooble** adapters after access-term review.
4. **Scheduler/queue wiring** in the deployment environment (documented in
   BLOCKERS-AND-REQUIREMENTS.md).
5. **Operator dashboards** for the observability metrics (the metrics are
   implemented; presentation is a UI follow-up).

## Coordination with other missions

- **Mission006 / Mission007**: protected and untouched; Mission012 feeds them.
- **Mission008 / Mission013**: audit findings and evidence preserved.
- **Mission011 / Mission009 / Mission010 / Mission014**: not started;
  Mission012 does not touch them.

## Honest status statement

This mission delivers a **working, tested, deterministic-first foundation** for
global job discovery and enrichment. It does **not** deliver verified live
external integrations, applied schema changes, or evidence of real job volume.
Every limitation is documented rather than papered over.
