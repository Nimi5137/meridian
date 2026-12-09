# Mission012 Phase 3 — Independent Claim Verification

**Date:** 2026-12-07. Each claim below was verified by **code inspection and
test evidence** unless explicitly labeled otherwise. No live provider calls
were made. A code-inspection result is never presented as a live-provider
verification claim.

## Claim 1 — Exact API endpoints, auth formats, pagination, response schemas are supported by official documentation

**Status: PARTIALLY VERIFIED — documentation-backed, live-behavior UNVERIFIED.**

- The endpoints, authentication formats, pagination mechanisms, and response
  schemas recorded in `PROVIDER-RESEARCH.md` were taken from the **official
  provider documentation** (URLs listed there):
  - Sweden JobTech: `https://www.jobtechdev.se/en/docs/apis/jobsearch/`
  - USAJOBS: `https://developer.usajobs.gov/api-reference/get-api-search`,
    `https://developer.usajobs.gov/guides/authentication`,
    `https://developer.usajobs.gov/tutorials/search-jobs`
  - NAV: `https://navikt.github.io/pam-stilling-feed/`
- **Limitation:** the provider doc hosts were **not directly fetchable** from
  the sandbox (egress restrictions). Details were recorded from web-search
  results quoting the official docs. Items that could not be independently
  re-fetched are marked **[UNVERIFIED]** in `PROVIDER-RESEARCH.md`.
- **The adapters implement exactly these documented contracts** (verified by
  code inspection of `jobtech.ts`, `usajobs.ts`, `nav.ts` and their tests).
- **Live endpoint behavior is UNVERIFIED** — no live provider calls were made.

## Claim 2 — All three adapters are registered in the existing ingestion architecture

**Status: VERIFIED (code inspection + tests).**

- `src/lib/jobs/sources.ts` lines 402–404:
  `registerAdapter(createJobtechAdapter())`,
  `registerAdapter(createUsajobsAdapter())`,
  `registerAdapter(createNavAdapter())`.
- `src/lib/jobs/source-registry.ts`: `globalPilotRegistrations()` returns the
  three pilots; `validateSource` accepts `official_api`.
- Test evidence: `tests/mission12-global-adapters.test.ts` "global pilot
  registry" — `listAdapters()` contains `jobtech`, `usajobs`, `nav`.

## Claim 3 — All three pilot sources are disabled by default

**Status: VERIFIED (code inspection + tests).**

- `src/lib/jobs/source-registry.ts` lines 119, 130, 141: each pilot
  registration has `schedule: { intervalMinutes: 60, enabled: false }`.
- Test evidence: "registers the three pilot sources disabled by default" —
  `registry.enabled()` is empty until an operator explicitly enables a source.

## Claim 4 — NAV cannot reach AI enrichment through any supported code path

**Status: VERIFIED (code inspection + tests at every boundary).**

- `src/lib/jobs/ai-policy.ts` line 29:
  `AI_ENRICHMENT_BLOCKED_SOURCES = new Set(['nav'])`.
- **Boundary 1 — `enrichListing`** (`enrichment.ts:145`):
  `assertAiEnrichmentAllowed(listing.source_id)` throws `BlockedSourceError`
  before the AI adapter is invoked.
- **Boundary 2 — `enrichBatch`** (`enrichment.ts:203`):
  `partitionForAiEnrichment(listings)`; blocked listings never enter the AI
  work queue and receive an explicit blocked outcome.
- **Boundary 3 — `runEnrichment`** (`pipeline.ts:294`):
  `partitionForAiEnrichment(records)`; blocked counted in
  `enrichment_blocked`.
- **Boundary 4 — worker** (`worker.ts:313`):
  `result.enrichment_blocked += summary.enrichment_blocked`.
- **Boundary 5 — AI service**: `Adapter.generate` is only called from the
  enrichment paths above, all of which enforce the policy.
- Test evidence: `tests/mission12-global-adapters.test.ts` "NAV AI-enrichment
  restriction" — direct refusal, batch partition, blocked count, AI called
  only for allowed listings, worker run enriches only Sweden.

## Claim 5 — Credentials are redacted from errors and logs

**Status: VERIFIED (code inspection + tests).**

- `src/lib/jobs/provider-http.ts`: `redactSecrets(message, secrets)` strips
  secret values (≥4 chars) from every error before it is thrown or logged;
  called in `readBoundedJson`, `readBoundedText`, and `requestJson`.
- USAJOBS redacts `[apiKey, userAgent]`; NAV redacts `[token]`.
- Test evidence: USAJOBS "never exposes the API key or contact email in error
  messages"; NAV token redaction tests.

## Claim 6 — Retry behavior does not retry permanent authentication/authorization failures

**Status: VERIFIED (code inspection + tests).**

- `src/lib/jobs/provider-http.ts` lines 38–41:
  `RETRYABLE_STATUSES = {408, 425, 429, 500, 502, 503, 504}`;
  `PERMANENT_STATUSES = {400, 401, 403, 404, 409, 422}`.
- Line 271: `retryable = RETRYABLE_STATUSES.has(status) && !PERMANENT_STATUSES.has(status)` —
  401/403 are never retried.
- Test evidence: all three adapter suites include 401/403/404 fail-without-retry
  tests.

## Claim 7 — Existing sources and ingestion behavior remain compatible

**Status: VERIFIED (code inspection + regression tests).**

- The five ATS adapters (greenhouse, lever, lever_eu, ashby, smartrecruiters)
  remain registered in `sources.ts` (lines 140–182).
- `normalize.ts` changes are additive (optional `source_language`,
  `source_meta`); existing fields and behavior unchanged.
- Regression: Mission012 Phase-1/2 suites, Mission006, and Mission007 all
  pass (see validation logs).
- Test evidence: "ATS regression" in `mission12-global-adapters.test.ts` —
  all five ATS adapters registered, Greenhouse fetch works.

## Claim 8 — No migration was applied and no hosted database was modified

**Status: VERIFIED (workspace inspection).**

- `supabase/migrations/` contains exactly **40** `.sql` files; no new
  migration was added or applied.
- The proposed migration
  (`docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`)
  remains **NOT APPLIED**.
- No hosted Supabase was touched (no `supabase db push`, no schema change).

## Claim 9 — Mission006's protected SHA-256

**Status: VERIFIED (exact match).**

- `sha256sum src/lib/jobs/match.ts` returns:
  `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`
- This matches the required value exactly.

## Claim 10 — Migration directory remains at 40 files, 40-vs-50 discrepancy untouched

**Status: VERIFIED (workspace inspection).**

- `ls supabase/migrations/*.sql | wc -l` → **40**.
- The historical 40-versus-50 discrepancy was **not** reconciled or altered.

## Summary

| Claim | Status |
| --- | --- |
| 1. Endpoints/auth/pagination/schemas per official docs | PARTIALLY VERIFIED — doc-backed; live behavior UNVERIFIED |
| 2. All three adapters registered | VERIFIED |
| 3. Pilots disabled by default | VERIFIED |
| 4. NAV cannot reach AI enrichment | VERIFIED |
| 5. Credentials redacted | VERIFIED |
| 6. No retry on permanent auth failures | VERIFIED |
| 7. Existing sources compatible | VERIFIED |
| 8. No migration applied / no DB modified | VERIFIED |
| 9. Mission006 SHA-256 exact | VERIFIED |
| 10. 40 migrations, discrepancy untouched | VERIFIED |
