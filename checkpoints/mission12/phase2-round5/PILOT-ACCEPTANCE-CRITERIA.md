# Mission012 Phase 2 — Pilot Acceptance Criteria

**Date:** 2026-12-06 (UTC). Acceptance criteria for advancing each pilot source from readiness to an approved, measured pilot run. **All criteria are gates — none is waived silently.**

## 0. Global gates (apply to all three pilots)

These must be satisfied before **any** live acquisition:

- **G1 — Schema applied.** The proposed Mission012 job-lifecycle migration (lifecycle columns, `job_source_links`, `job_enrichments`, `source_ingestion_events`, `commit_ingestion_records`, `record_source_ingestion_event`) has passed separate governance review and been applied to a **staging** database. The 40-vs-50 migration-file discrepancy is reconciled. *(Currently NOT satisfied — schema is proposed, not applied.)*
- **G2 — No production change without approval.** No migration, credential, config, subscription, or deployment is changed without explicit user approval.
- **G3 — Adapter implemented and tested.** A dedicated (or reused) adapter exists for the source and passes its unit tests against mocks.
- **G4 — Pipeline integration test passes.** normalize → dedupe → lifecycle → enrich → commit end-to-end (in-memory / pg-mem) for the source's field mapping.
- **G5 — Metrics dashboard wired.** The pilot metrics (`PILOT-METRICS-METHODOLOGY.md`) are computed from a real snapshot and reported.
- **G6 — Legal review sign-off.** Qualified legal review of the source's terms and any personal-data obligations (GDPR / Norwegian Personal Data Act for NAV). *(Not legal advice; required before production.)*

## 1. Sweden JobTech

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| S1 | Endpoint confirmed as a permitted public feed; field mapping documented | Onboarding plan §1.9 | Open |
| S2 | Adapter (generic JSON-feed or dedicated) implemented + SSRF/feed-safety tests pass | `mission12-feed-safety` + new adapter tests | Open |
| S3 | Full-description access verified against a mocked response | Adapter test | Open |
| S4 | Read-only smoke test against live endpoint returns a bounded page with expected fields | Smoke-test log | Blocked (credentials/approval) |
| S5 | AI enrichment wiring configured (cleared) | Worker enrichment config | Open |
| S6 | First measured metrics produced (raw, unique, duplicate rate, active) | Metrics report | Blocked (G1) |

## 2. USAJOBS

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| U1 | API key registered; terms accepted | Registration confirmation | **User action required** |
| U2 | Dedicated authenticated adapter implemented; auth-failure fails closed | Adapter tests | Open |
| U3 | PII-stripping verified for stored descriptions | PII test | Open |
| U4 | Attribution requirements (credit USAJOBS, link, no endorsement) implemented in display layer | Display-layer check | Open |
| U5 | Read-only smoke test against live endpoint | Smoke-test log | Blocked (U1) |
| U6 | AI enrichment wiring configured (cleared) | Worker enrichment config | Open |
| U7 | First measured metrics produced | Metrics report | Blocked (G1, U1) |

## 3. Norway NAV

| ID | Criterion | Evidence | Status |
|----|-----------|----------|--------|
| N1 | Consumer registration complete; terms accepted **in writing**; production private JWT obtained | Registration/token confirmation | **User action required** |
| N2 | **AI-processing scope confirmed in writing by NAV** — OR NAV is explicitly excluded from enrichment | NAV written confirmation / exclusion flag | **External approval required** |
| N3 | Dedicated authenticated adapter (Bearer JWT) implemented; auth-failure fails closed | Adapter tests | Open |
| N4 | **AI-exclusion test passes:** NAV listings are not passed to enrichment until the AI-scope flag is set | Enforcement test | Open |
| N5 | Immediate removal/update reconciliation verified (compliance-critical) | Reconciliation test | Open |
| N6 | Norwegian Personal Data Act / controller obligations reviewed | Legal review | **External approval required** |
| N7 | Read-only smoke test against live endpoint | Smoke-test log | Blocked (N1) |
| N8 | First measured metrics produced (enrichment excluded for NAV by default) | Metrics report | Blocked (G1, N1) |

## 4. Pilot "success" definition (measured)

A pilot source is **accepted for measured acquisition** when:
- All applicable global gates (G1–G6) and its source criteria are satisfied;
- A **bounded, read-only smoke test** has succeeded against the live endpoint;
- The first **measured** metric set is produced and reported with measured/estimated tags;
- **No estimated figure is reported as measured.**

Until then, the source remains in **readiness**, not in production acquisition.

## 5. Explicit non-goals

- No claim of millions of listings without measured evidence.
- No Category B/C source onboarded.
- No paid subscription.
- No production deployment or real job application.
