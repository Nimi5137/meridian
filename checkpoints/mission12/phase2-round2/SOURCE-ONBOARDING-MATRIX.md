# Mission012 Phase 2 — Source Onboarding Matrix

**Date:** 2026-12-06 (UTC). Three Category A (legally cleared) pilot sources. Legal classifications are preserved unchanged from the accepted Mission012 strategy. **Not legal advice.**

## Matrix

| Dimension | Sweden JobTech | USAJOBS | Norway NAV |
|-----------|----------------|---------|------------|
| **source_id** | `sweden_jobtech` | `usajobs` | `norway_nav` |
| **Provider** | JobTech / Platsbanken (Sweden) | USAJOBS (OPM) | NAV / Arbeidsplassen (Norway) |
| **Legal basis** | CC0 1.0 (public domain) | Open licence (44 U.S.C. §§ 3502, 3506(b)(6)) | Contractual API terms (NOT MIT) |
| **Supply category** | A — Legally cleared | A — Legally cleared | A — Legally cleared |
| **Commercial use** | Yes | Yes | Yes |
| **Store structured metadata** | Yes | Yes | Yes |
| **Store full descriptions** | Yes | Yes | Yes |
| **User-facing display/republication** | Yes | Yes | Yes (own service) |
| **Third-party redistribution** | Yes | Yes | Unclear |
| **AI processing** | **Yes (cleared)** | **Yes (cleared)** | **Conditional** |
| **NAV AI restriction** | n/a | n/a | **Must NOT AI-enrich until scope confirmed** |
| **Registration required** | No (keyless/API key) | Yes | Yes |
| **Terms acceptance required** | No | Yes | Yes (written acceptance) |
| **Credentials required** | API key (or keyless) | API key | Private Bearer JWT token |
| **Existing adapter** | **None** (generic JSON-feed adapter candidate) | **None** (new authenticated adapter needed) | **None** (new authenticated adapter needed) |
| **Auth model** | Public feed / API key | API key (header/query) | Bearer JWT (private token) |
| **Rate limits** | Documented per API | Documented per API | Documented per API |
| **Pagination** | Feed/offset or cursor | Offset/page | Feed/incremental |
| **Full-description access** | Yes | Yes | Yes |
| **Deletion/update handling** | Source-driven | Source-driven | **Immediate removal/update obligations** |
| **Geographic coverage** | Sweden | US federal government | Norway |
| **Language coverage** | Swedish | English | Norwegian |
| **Cost** | Free | Free | Free |
| **Operational eligibility verified** | **No** | **No** | **No** |
| **Production verification** | **No** | **No** | **No** |

## Key readiness gaps (all three)

1. **No adapter for any pilot source.** Sweden JobTech is the only candidate for the existing generic hardened JSON-feed adapter (if its endpoint is a permitted public feed with a stable field mapping). USAJOBS and NAV need **new authenticated adapters**.
2. **Schema not applied.** The Mission012 lifecycle schema and `commit_ingestion_records` RPC are proposed, not applied — a hard blocker for any live run.
3. **Credentials/approvals outstanding.** USAJOBS (API key + terms) and NAV (registration + written terms + private token) require user action. NAV AI scope must be confirmed before enrichment.
4. **Operational eligibility unverified** for all three — no registration, terms acceptance, or authentication has occurred.

## What is NOT in scope

- No Category B or C source is onboarded (commercial rights not established).
- No paid subscription (all three pilots are free).
- No real crawl or listing acquisition in this phase.
