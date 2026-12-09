# Mission012 Phase 3 — Test Coverage Report

**Date:** 2026-12-06. All tests are **deterministic and mocked** — no real
external calls occur. Every adapter receives an injected `typeof fetch`
transport; all fixtures are synthetic and labeled as such.

## New Phase-3 test files (84 tests)

| File | Tests | Coverage |
| --- | --- | --- |
| `tests/mission12-jobtech-adapter.test.ts` | 20 | Sweden JobTech adapter |
| `tests/mission12-usajobs-adapter.test.ts` | 22 | USAJOBS adapter |
| `tests/mission12-nav-adapter.test.ts` | 23 | NAV adapter |
| `tests/mission12-global-adapters.test.ts` | 19 | Registry + NAV restriction + full local flow + worker wiring + ATS regression |
| **Total** | **84** | |

## Per-adapter coverage

### JobTech (Sweden) — 20 tests
- **Success mapping:** single listing → `RawListing` shape with preserved source
  facts (employer org number, occupation, application deadline, language,
  working hours in `source_meta`).
- **Query/pagination params:** `q`, `limit`, `offset`, `sort=pubdate-desc`,
  `resdet=full` sent to the official endpoint.
- **Multi-page:** reads pages until a short page ends the sequence; `pages`,
  `total`, `partial` correct.
- **Completeness (partial flags):** offset-ceiling truncation; record-limit
  truncation (batch bounded mid-page, exactly `maxRecords` collected).
- **Empty set:** no hits → empty result, no error, not partial.
- **Duplicates/malformed:** duplicate ids within a fetch skipped; malformed
  records skipped with `skipped` count; missing optional fields safe.
- **Error handling:** malformed JSON; unexpected structure (no `hits` array);
  401/403/404 fail **without retry**; 429/5xx retry then succeed; persistent
  5xx gives up after the retry budget; request timeout treated as transient;
  oversized response rejected without full buffering; invalid (non-HTTPS) URL
  rejected rather than ingested.

### USAJOBS (United States) — 22 tests
- **Credentials:** missing API key fails clearly; missing contact email fails
  clearly; required `Host` / `User-Agent` / `Authorization-Key` headers sent.
- **Mapping:** listing → `RawListing` with compensation (min/max/period/
  currency), agency, occupational series preserved.
- **Params:** `Keyword`, `ResultsPerPage`, `Page`, `Fields=Full`.
- **Pagination/completeness:** multi-page until a short page; silent
  10,000-result cap detected and reported as **partial**; empty set.
- **Duplicates/malformed:** duplicate `MatchedObjectId`s skipped; malformed
  records skipped; missing optional fields safe; invalid timestamp preserved
  verbatim without crashing.
- **Error handling:** 401 (invalid credentials) no retry; 403; 404; 429/5xx
  retry; timeout; **credential redaction** (API key + email never appear in
  error messages); malformed JSON; unexpected structure; oversized response.

### NAV (Norway) — 23 tests
- **Auth:** missing token fails clearly; Bearer header sent; public experiment
  token fetched when `usePublicToken` is enabled.
- **Mapping:** active ad → `RawListing` with employer orgnr, municipal,
  expiry preserved.
- **Feed traversal:** `next_url` across multiple pages; inactive ads excluded;
  empty feed; 304 treated as "feed unchanged" without error.
- **Duplicates/malformed:** duplicate uuids skipped; detail 404 (ad removed
  between feed and detail) skipped with `skipped` count; missing optional
  fields safe.
- **Error handling:** 401 (invalid token) no retry; 403; 429/5xx retry;
  timeout; **token redaction**; malformed JSON; unexpected structure;
  oversized detail response; page-limit and record-limit partial flags;
  base-URL targeting.

### Global integration — 19 tests
- **Registry:** all three adapters registered; pilots registered **disabled by
  default**; explicit enable required; `official_api` validation; registry
  resolver exposes adapters.
- **NAV AI restriction at every boundary:** `isAiEnrichmentAllowed`;
  `assertAiEnrichmentAllowed` throws; `enrichListing` direct refusal (AI not
  called); `enrichListing` succeeds for Sweden/USAJOBS; `enrichBatch`
  partition + blocked count + AI called only for allowed listings;
  `partitionForAiEnrichment` separation.
- **Full local flow:** Sweden and USAJOBS listings enriched; NAV listing
  ingested with enrichment blocked and AI never called; pipeline without
  enrichment still ingests NAV.
- **Worker wiring:** Sweden + NAV tasks → `enriched=1`,
  `enrichment_blocked=1`, AI called exactly once; partial crawl records a
  `crawl_partial` health event with the incomplete-fetch reason.
- **ATS regression:** all five existing ATS adapters still registered; a
  Greenhouse fetch still works through the shared transport.

## Regression coverage (existing suites, unchanged)

- **Mission012 Phase-1/2 suites** (worker, pipeline, store, rpc, sql-pgmem,
  benchmark, feed-safety, source-registry, operational, ingestion-worker-wiring,
  collecting-store, pipeline-integration) — all still green.
- **Mission006** engine suite — green; engine hash
  `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`
  verified unchanged.
- **Mission007** integration suite — green.

## Validation totals

| Check | Result | Exit code |
| --- | --- | --- |
| `npx tsc --noEmit` | clean | 0 |
| `npx eslint src/lib/jobs tests/mission12-*.test.ts tests/helpers` | 0 errors (4 warnings: 2 pre-existing in pipeline.ts, 2 unused-param in mock helpers) | 0 |
| `npx vitest run tests/mission12-*.test.ts tests/mission06-*.test.ts tests/mission07-*.test.ts` | 27 files / 657 tests passed | 0 |
| `npx vitest run` (full suite) | 76 files / 920 tests passed | 0 |
| `npx next build` | production build succeeded | 0 |

Full logs with exit codes: `logs/` (typecheck.log, eslint.log,
mission12-006-007.log, full-vitest.log, production-build.log).
