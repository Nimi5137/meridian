# Mission012 Phase 3 — Source Index

## Primary sources (official provider contracts)

| # | Source | Official documentation | Used for |
| --- | --- | --- | --- |
| 1 | Sweden JobTech JobSearch API | https://www.jobtechdev.se/en/docs/apis/jobsearch/ | Adapter contract, params, response shape, offset ceiling, CC0 status |
| 2 | USAJOBS Search API (OPM) | https://developer.usajobs.gov/api-reference/get-api-search , https://developer.usajobs.gov/guides/authentication , https://developer.usajobs.gov/tutorials/search-jobs | Base URL, auth headers, pagination, response shape, 10,000 cap, open licence |
| 3 | NAV Job Vacancy Feed (pam-stilling-feed) | https://navikt.github.io/pam-stilling-feed/ | Endpoints, Bearer auth, feed/detail shapes, pagination, 304, terms |

**Note:** the provider doc hosts above were **not directly fetchable** from the
sandbox (egress restrictions). Contract details were recorded from web-search
results quoting the official docs. Items needing live confirmation are marked
**[UNVERIFIED]** in `PROVIDER-RESEARCH.md`.

## Legal / rights sources (from Mission012 Phase 2, preserved)

| # | Document | Path | Relevance |
| --- | --- | --- | --- |
| 4 | Legal and data rights review | `docs/mission12/LEGAL-AND-DATA-RIGHTS-REVIEW.md` | Category A classifications: USAJOBS open licence (AI Yes), Sweden CC0 (AI Yes), NAV contractual (AI Conditional) |
| 5 | Source bibliography | `docs/mission12/SOURCE-BIBLIOGRAPHY.md` | Entries 20–21 (USAJOBS), 44–45 (JobTech), 46–48 (NAV) |

## Code sources (this phase)

| # | File | Role |
| --- | --- | --- |
| 6 | `src/lib/jobs/provider-http.ts` | Shared HTTP transport |
| 7 | `src/lib/jobs/ai-policy.ts` | NAV AI-enrichment prohibition |
| 8 | `src/lib/jobs/blocked-source.ts` | `BlockedSourceError` |
| 9 | `src/lib/jobs/jobtech.ts` | Sweden adapter |
| 10 | `src/lib/jobs/usajobs.ts` | USAJOBS adapter |
| 11 | `src/lib/jobs/nav.ts` | NAV adapter |
| 12 | `src/lib/jobs/sources.ts` | `SourceAdapter` contract, adapter registration |
| 13 | `src/lib/jobs/source-registry.ts` | Registry, pilot registrations |
| 14 | `src/lib/jobs/normalize.ts` | `RawListing` / `normalizeListing` |
| 15 | `src/lib/jobs/enrichment.ts` | Enrichment with NAV enforcement |
| 16 | `src/lib/jobs/pipeline.ts` | Batch pipeline with `enrichment_blocked` |
| 17 | `src/lib/jobs/worker.ts` | Worker wiring, partial-crawl health |
| 18 | `scripts/ingestion-worker.ts` | Worker script adapter resolution |
| 19 | `.env.example` | Credential template (provider vars added) |

## Test sources (this phase)

| # | File | Role |
| --- | --- | --- |
| 20 | `tests/helpers/provider-mocks.ts` | Shared mock transport helpers |
| 21 | `tests/mission12-jobtech-adapter.test.ts` | Sweden adapter suite (20 tests) |
| 22 | `tests/mission12-usajobs-adapter.test.ts` | USAJOBS adapter suite (22 tests) |
| 23 | `tests/mission12-nav-adapter.test.ts` | NAV adapter suite (23 tests) |
| 24 | `tests/mission12-global-adapters.test.ts` | Integration suite (19 tests) |

## Evidence files (this package)

| # | File | Role |
| --- | --- | --- |
| 25 | `EXECUTIVE-REPORT.md` | Executive report and verdict |
| 26 | `PROVIDER-RESEARCH.md` | Official API contracts |
| 27 | `LEGAL-ACCESS-MATRIX.md` | Legal & access classifications |
| 28 | `ADAPTER-ARCHITECTURE.md` | Architecture and data flow |
| 29 | `ENV-CONFIG-REFERENCE.md` | Env/config reference |
| 30 | `NAV-AI-RESTRICTION.md` | NAV restriction explanation |
| 31 | `TEST-COVERAGE-REPORT.md` | Test coverage report |
| 32 | `KNOWN-LIMITATIONS.md` | Known limitations |
| 33 | `LOCAL-PILOT-INSTRUCTIONS.md` | Local pilot instructions |
| 34 | `LIVE-PILOT-CHECKLIST.md` | Proposed live-pilot checklist (not executed) |
| 35 | `changed-files.sha256.txt` | Changed-file manifest (SHA-256) |
| 36 | `logs/` | Validation logs + exit codes |
| 37 | `SOURCE-INDEX.md` | This index |
