# Mission012 Phase 3 — Provider Research (Official API Contracts)

**Date checked:** 2026-12-06 (UTC). All three adapters were implemented against the
official provider interfaces documented below. No third-party tutorials,
undocumented endpoints, or guessed contracts were used.

**Verification method:** Official documentation was identified via web search of
the provider documentation hosts. Direct `fetch` of provider doc hosts was not
possible from this sandbox (egress restrictions); details below are recorded
from search results quoting the official docs. Items that could not be
independently re-verified from the sandbox are marked **[UNVERIFIED — confirm
against live docs before the authorized live smoke test]**.

---

## 1. Sweden — JobTech JobSearch API (Platsbanken)

| Item | Value |
| --- | --- |
| Provider | Arbetsförmedlingen (Swedish Public Employment Service), JobTech platform |
| Official docs | https://www.jobtechdev.se/en/docs/apis/jobsearch/ **[UNVERIFIED — doc host not directly fetchable from sandbox]** |
| Base URL | `https://jobsearch.api.jobtechdev.se` |
| Endpoint | `GET /search` (active advertisements) |
| Detail endpoint | `GET /ad/{id}` |
| Authentication | None required for the public search endpoint |
| Pagination | `offset` / `limit`; `limit` max 100 |
| Sort | `sort=pubdate-desc` (newest-first, for incremental crawls) |
| Full-detail flag | `resdet=full` |
| Response shape | `{ hits: [...], total: { value: N } }` |
| Offset ceiling | ~2,000–2,100 rows; `offset=2100` returns 0 rows with HTTP 200 — **the adapter treats this as a truncated (partial) crawl, never a clean small board** |
| Licensing / AI | CC0 1.0 — AI processing permitted |

**Query parameters used by the adapter:** `q`, `employer`, `limit`, `offset`,
`sort`, `resdet`, `published-after`, `published-before`, `region`,
`municipality`, `occupation-field`.

**Mapped advertisement fields:** `id`, `headline`, `employer.name`,
`employer.organization_number`, `publication_date`, `workplace_address`
(country/region/city/postal/street), `municipality`, `occupation`,
`employment_type`, `salary`, `application_deadline`, `language`,
`working_hours`, `description`, `url`.

**Adapter behavior:** bare provider id is preserved (normalize prefixes the
board when building `source_job_id`); employer org number, occupation,
deadline, language and working hours are preserved in `source_meta`; missing
values stay missing (never fabricated).

---

## 2. United States — USAJOBS Search API (OPM)

| Item | Value |
| --- | --- |
| Provider | U.S. Office of Personnel Management (OPM), USAJOBS |
| Official docs | https://developer.usajobs.gov/api-reference/get-api-search , https://developer.usajobs.gov/guides/authentication , https://developer.usajobs.gov/tutorials/search-jobs **[UNVERIFIED — doc host not directly fetchable from sandbox]** |
| Base URL | `https://data.usajobs.gov` |
| Endpoint | `GET /api/Search` |
| Authentication | **API key required.** Three headers on every request: `Host: data.usajobs.gov`, `User-Agent: <email used to register the key>`, `Authorization-Key: <API key>` |
| Credentials source | `USAJOBS_API_KEY` and `USAJOBS_USER_AGENT` environment variables |
| Pagination | `Page` + `ResultsPerPage` (max 500, default 25; adapter uses 100) |
| Response shape | `{ SearchResult: { SearchResultCount, SearchResultCountAll, SearchResultItems: [{ MatchedObjectId, MatchedObjectDescriptor }], UserArea: { NumberOfPages } }, LanguageCode }` |
| Silent cap | A single query is silently capped at **10,000 results**. The adapter detects `SearchResultCountAll >= 10000` and reports a **partial** result explicitly — it never reports the capped set as complete. |
| Licensing / AI | Public domain / open licence — AI processing permitted |

**Query parameters used by the adapter:** `Keyword`, `LocationName`,
`JobCategoryCode`, `DatePosted`, `ResultsPerPage`, `Page`, `Fields=Full`.

**Mapped descriptor fields:** `PositionTitle`, `OrganizationName`,
`PositionLocationDisplay`, `PositionURI`, `PublicationStartDate`, `JobSummary`,
`MajorDuties`, `Requirements`, `Evaluations`, `PositionRemuneration`
(min/max/period/currency), `JobCategory` codes.

**Credential hygiene:** the API key and contact email are redacted from every
error message before it is thrown or logged. Missing credentials fail clearly
before any request.

---

## 3. Norway — NAV Job Vacancy Feed (Arbeidsplassen, pam-stilling-feed)

| Item | Value |
| --- | --- |
| Provider | Nav (Norwegian Labour and Welfare Administration), Arbeidsplassen |
| Official docs | https://navikt.github.io/pam-stilling-feed/ **[UNVERIFIED — doc host not directly fetchable from sandbox]** |
| Base URL | `https://pam-stilling-feed.nav.no` |
| Endpoints | `GET /api/v1/feed` (first page; `?last=true` for newest), `GET /api/v1/feed/{feedPageId}`, `GET /api/v1/feedentry/{entryId}` (full ad details), `GET /api/publicToken` (rotating public experiment token) |
| Authentication | HTTP `Authorization: Bearer <signed JWT>`. A **private** token requires consumer registration (`nav.team.arbeidsplassen@nav.no`) and **written acceptance** of the terms. The adapter requires an explicit token via `NAV_FEED_TOKEN`; it never invents or auto-obtains credentials. The rotating public experiment token can be used explicitly via `usePublicToken` (experiments only). |
| Pagination | Follow `next_url` / `next_id` until `next_id` is null. `If-Modified-Since` / `If-None-Match` are honored; a **304** means the page is unchanged (adapter returns "Feed unchanged", not an error). |
| Response shape | Feed item: `{ id, url, content_text, date_modified, _feed_entry: { uuid, status (ACTIVE\|INACTIVE), title, businessName, municipal, sistEndret } }`. Detail: `{ uuid, ad_content: { published, expires, updated, workLocations[{country,address,city,postalCode}], contactList[{sourceurl,source,applicationUrl,applicationDue}], occupationCategories, categoryList, jobtitle, link, employer{name, orgnr} } }` |
| Change feed | Each ad change = one feed entry. `next_url`/`next_id` null = end of feed. |
| Constraints | No server-side filtering (client-side only). Inactive ads are masked/stripped — the adapter **excludes inactive entries from ingestion**. Active ads expire within ~6 months. `ad_content` is available for active ads only. Finn.no ads are NOT included in the feed. |
| Licensing / AI | **Contractual terms of use. AI processing is CONDITIONAL.** For this mission the NAV AI-enrichment prohibition is enforced **in code** (see `ai-policy.ts` and the NAV-restriction evidence doc). Own-service republication is permitted under the terms. |

**Compliance behavior:** NAV's terms require immediate removal of
inactive/deleted ads and immediate update of changed ads. Inactive feed items
are not ingested as active listings; removal of previously stored inactive ads
is handled by the existing reconciliation flow.

---

## Cross-cutting contract notes

- **Auth failures (401/403) are never retried.** Transient failures
  (408/425/429/5xx, network errors, timeouts) are retried with bounded
  backoff (default 3 attempts, 500 ms base).
- **Oversized responses** are streamed with a hard byte cap (default 8 MiB);
  an oversized body is cancelled before it is fully buffered and reported as
  an explicit error — never silently truncated.
- **Malformed JSON / unexpected structure** fails clearly; incomplete page
  sequences are reported as `partial` with an explicit reason, never reported
  as a complete import.
- **No credentials are stored in source, fixtures, logs, or documentation.**
  All provider HTTP is injectable (`typeof fetch`), so every adapter is fully
  testable with mocked responses and no network access.
