# Mission012 Phase 3 — Review Archive Source Index

**Date:** 2026-12-07. This index describes every file included in the review
archive so an independent reviewer can navigate it without workspace access.

## Root-level evidence documents

| File | Purpose |
| --- | --- |
| `EXECUTIVE-REPORT.md` | Executive report: what was delivered, validation results, per-source readiness, verdict (IMPLEMENTED AND TESTED — NOT ACCEPTED). |
| `CLAIM-VERIFICATION.md` | Explicit verification of each required claim (code inspection + test evidence), with VERIFIED / PARTIALLY VERIFIED / UNVERIFIED labels. |
| `PROTECTED-ARTIFACT-VERIFICATION.md` | Protected-artifact verification (Mission006 hash, 40 migrations, no migration applied) and changed-file inventory. |
| `PROVIDER-RESEARCH.md` | Official API contracts per adapter: base URLs, endpoints, auth, pagination, response schemas, exact doc URLs, unverified items flagged. |
| `LEGAL-ACCESS-MATRIX.md` | Legal & access classifications for Sweden JobTech (CC0), USAJOBS (open licence), NAV (contractual, AI Conditional). |
| `ADAPTER-ARCHITECTURE.md` | Adapter architecture: shared transport, AI policy, the three adapters, registry integration, data flow, bounded-batch guarantees. |
| `NAV-AI-RESTRICTION.md` | NAV AI-enrichment prohibition: every enforcement boundary and its tests. |
| `KNOWN-LIMITATIONS.md` | Known limitations and unverified assumptions (honest boundary statement). |
| `ENV-CONFIG-REFERENCE.md` | Environment & configuration reference: credentials, source enablement, adapter options, transport injection. |
| `LOCAL-PILOT-INSTRUCTIONS.md` | How to run the mocked local pilot (no live calls). |
| `LIVE-PILOT-CHECKLIST.md` | Proposed live-pilot checklist — **NOT EXECUTED**. |
| `changed-files.sha256.txt` | Changed-file SHA-256 manifest (source + test files). |
| `EVIDENCE-SHA256.txt` | SHA-256 manifest covering every source snapshot and evidence document in this archive. |

## `validation-logs/` — full validation logs

Each log contains the exact command, UTC date, full stdout/stderr, and exit code.

| File | Command | Exit code | Result |
| --- | --- | --- | --- |
| `typecheck.log` | `npx tsc --noEmit` | 0 | clean |
| `eslint.log` | `npx eslint src/lib/jobs tests/mission12-*.test.ts tests/helpers` | 0 | 0 errors (4 warnings) |
| `mission12-adapter-tests.log` | `npx vitest run tests/mission12-{jobtech,usajobs,nav}-adapter.test.ts tests/mission12-global-adapters.test.ts` | 0 | 4 files / 84 tests passed |
| `mission12-006-007-regression.log` | `npx vitest run tests/mission12-*.test.ts tests/mission06-*.test.ts tests/mission07-*.test.ts` | 0 | 27 files / 657 tests passed |
| `full-vitest.log` | `npx vitest run` | 0 | 76 files / 920 tests passed |
| `production-build.log` | `npx next build` | 0 | production build succeeded |

## `src/` — changed source files (exact repo-relative paths)

| File | Purpose |
| --- | --- |
| `src/lib/jobs/provider-http.ts` | Shared HTTP transport: `ProviderHttpError`, `redactSecrets`, `readBoundedJson`, `readBoundedText`, `requestJson`, `buildUrl`. |
| `src/lib/jobs/ai-policy.ts` | `AI_ENRICHMENT_BLOCKED_SOURCES`, `isAiEnrichmentAllowed`, `assertAiEnrichmentAllowed`, `partitionForAiEnrichment`. |
| `src/lib/jobs/blocked-source.ts` | `BlockedSourceError`. |
| `src/lib/jobs/jobtech.ts` | Sweden JobTech JobSearch adapter. |
| `src/lib/jobs/usajobs.ts` | USAJOBS Search API adapter. |
| `src/lib/jobs/nav.ts` | NAV Job Vacancy Feed adapter. |
| `src/lib/jobs/sources.ts` | `SourceAdapter` contract; `official_api` kind; `FetchResult`; adapter registration. |
| `src/lib/jobs/source-registry.ts` | Registry; `official_api` validation; `globalPilotRegistrations()`. |
| `src/lib/jobs/normalize.ts` | `RawListing` / `normalizeListing` (additive `source_language`, `source_meta`). |
| `src/lib/jobs/enrichment.ts` | Enrichment with NAV enforcement at `enrichListing` and `enrichBatch`. |
| `src/lib/jobs/pipeline.ts` | Batch pipeline; `enrichment_blocked`; AI-policy partition in `runEnrichment`. |
| `src/lib/jobs/worker.ts` | Worker wiring; `toFetchResult`; partial-crawl health; `enrichment_blocked`. |

## `scripts/` — changed script

| File | Purpose |
| --- | --- |
| `scripts/ingestion-worker.ts` | Worker script: `resolveFetch` uses `resolveAdapterFetch`, forwards `env`. |

## `.env.example` — credential template

| File | Purpose |
| --- | --- |
| `.env.example` | Provider credential template (`USAJOBS_API_KEY`, `USAJOBS_USER_AGENT`, `NAV_FEED_TOKEN`). No real credentials. |

## `tests/` — test files (exact repo-relative paths)

### New Phase-3 test files

| File | Tests | Purpose |
| --- | --- | --- |
| `tests/helpers/provider-mocks.ts` | — | Shared mock transport helpers. |
| `tests/mission12-jobtech-adapter.test.ts` | 20 | Sweden adapter: mapping, params, pagination, completeness, errors. |
| `tests/mission12-usajobs-adapter.test.ts` | 22 | USAJOBS adapter: credentials, headers, mapping, pagination, cap, errors, redaction. |
| `tests/mission12-nav-adapter.test.ts` | 23 | NAV adapter: auth, feed traversal, mapping, errors, redaction, partial guards. |
| `tests/mission12-global-adapters.test.ts` | 19 | Registry, NAV restriction at all boundaries, full local flow, worker wiring, ATS regression. |

### Relevant existing integration tests (unchanged)

| File | Purpose |
| --- | --- |
| `tests/mission12-worker.test.ts` | Existing worker integration (claim/commit/finish). |
| `tests/mission12-source-registry.test.ts` | Existing registry validation. |
| `tests/mission12-pipeline-integration.test.ts` | Existing pipeline integration. |
| `tests/mission12-ingestion-worker-wiring.test.ts` | Existing worker wiring. |

## Test counts summary

- New Phase-3 tests: **84** (20 + 22 + 23 + 19).
- Mission012 + Mission006 + Mission007 regression: **657** across 27 files.
- Full Vitest suite: **920** across 76 files.
