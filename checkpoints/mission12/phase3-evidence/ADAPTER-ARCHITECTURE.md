# Mission012 Phase 3 — Adapter Architecture

## Design principle

**No parallel ingestion system.** The three global pilot adapters plug into the
**existing** Mission012 ingestion architecture: the `SourceAdapter` contract,
the source registry, the worker, lease/concurrency protections, bounded batches,
deduplication, and lifecycle. Nothing was built alongside or instead of it.

## Components

### 1. Shared HTTP transport — `src/lib/jobs/provider-http.ts`

A single hardened transport layer shared by all three adapters:

- `ProviderHttpError` — carries provider, HTTP status, and a `retryable` flag.
- `redactSecrets(message, secrets[])` — strips credential values (API keys,
  Bearer tokens, contact emails; secrets shorter than 4 chars are ignored so
  messages are not mangled) from every error before it is thrown or logged.
- `readBoundedJson(provider, response, maxBytes, secrets)` — streams the body
  with a hard byte cap (default 8 MiB); an oversized response is cancelled
  before it is fully buffered and reported as an explicit error. Never
  silently truncated.
- `readBoundedText(provider, response, maxBytes, secrets)` — same bounded
  streaming for plain-text endpoints (NAV public token).
- `requestJson(provider, transport, url, init, options)` — issues a GET with
  **bounded retries for transient failures only** (408/425/429/5xx, network
  errors, timeouts; backoff = `backoffMs × attempt`). Permanent auth/validation
  failures (400/401/403/404/409/422) fail immediately without retry. The
  transport is always injectable (`typeof fetch`), so every adapter is fully
  testable with mocked responses and no network access.
- `buildUrl(base, params)` — assembles query URLs, skipping empty values.

### 2. AI policy — `src/lib/jobs/ai-policy.ts`

Single source of truth for the NAV AI-enrichment prohibition (see
`NAV-AI-RESTRICTION.md`). Data-driven: `AI_ENRICHMENT_BLOCKED_SOURCES =
new Set(['nav'])`.

### 3. The three adapters

All three conform to the existing `SourceAdapter` contract:

```ts
interface SourceAdapter {
  id: string;
  kind: SourceKind;            // 'official_api' for the pilots
  accessMethod: string;
  requiresAuthorization: boolean;
  fetch(ctx: FetchContext): Promise<RawListing[]>;
  fetchDetailed?(ctx: FetchContext): Promise<FetchResult>;   // completeness-aware
}
```

`FetchResult = { listings, partial, reason, pages, total, skipped }` —
`fetchDetailed` is the completeness-aware variant: an incomplete page sequence
(offset ceiling, record cap, page limit, silent provider cap) is reported
explicitly through `partial` + `reason`, never silently truncated and reported
as a complete import. `fetch` is the plain listing-returning variant.

**`src/lib/jobs/jobtech.ts`** — Sweden JobTech JobSearch.
`JOBTECH_BASE_URL`, `JOBTECH_PAGE_LIMIT=100`, `JOBTECH_MAX_OFFSET=2000`.
Options: query/employer/published bounds/region/municipality/occupation field,
`maxPages`, `maxRecords`, `timeoutMs`, `requestDelayMs`, retry options,
`maxResponseBytes`. Detects the ~2,000-row offset ceiling and reports partial.
Preserves employer org number, occupation, deadline, language, working hours in
`source_meta`.

**`src/lib/jobs/usajobs.ts`** — USAJOBS Search API.
`USAJOBS_BASE_URL`, `USAJOBS_PAGE_SIZE=100`, `USAJOBS_RESULT_CAP=10000`.
Credentials `USAJOBS_API_KEY` + `USAJOBS_USER_AGENT` from the environment;
fails clearly when missing. Sends `Host` / `User-Agent` / `Authorization-Key`
headers; `Fields=Full`. Redacts key + email from errors. Detects the silent
10,000-result cap and reports partial.

**`src/lib/jobs/nav.ts`** — NAV Job Vacancy Feed.
`NAV_BASE_URL`. Token via `NAV_FEED_TOKEN` or explicit `usePublicToken`.
Follows `next_url`/`next_id`; honors 304 as "feed unchanged". Excludes
inactive entries. Fetches per-active-entry detail; detail 404/410 (ad removed
between feed and detail) is skipped and counted. Preserves employer orgnr,
municipal, expiry in `source_meta`.

### 4. Registry — `src/lib/jobs/source-registry.ts`

`validateSource` accepts the new `official_api` kind. `globalPilotRegistrations()`
returns the three pilots — `jobtech:sweden`, `usajobs:united-states`,
`nav:norway` — all `kind: 'official_api'` and **`schedule.enabled: false`**
(disabled by default; nothing crawls on app start). An operator must
explicitly enable a source (set `schedule.enabled = true`) before the worker
will fetch it.

### 5. Integration into the existing pipeline

- `sources.ts` — `SourceKind` includes `'official_api'`; `FetchResult`;
  `FetchContext.env?`; `SourceAdapter.fetchDetailed?`; `registerAdapter()` for
  the three adapters; `resolveAdapterFetch(adapter)`.
- `normalize.ts` — additive optional `source_language?` and `source_meta?`
  fields on `RawListing`, populated by `normalizeListing`. Existing fields and
  behavior unchanged.
- `enrichment.ts` / `pipeline.ts` / `worker.ts` — NAV enforcement wired in at
  every boundary (see `NAV-AI-RESTRICTION.md`); `enrichment_blocked` counted.
- `scripts/ingestion-worker.ts` — `resolveFetch` uses `resolveAdapterFetch` and
  forwards the environment to the adapters.

## Data flow

```
provider API ──transport──► adapter.fetchDetailed ──► FetchResult
      (mocked in tests)          { listings, partial, reason, pages, total, skipped }
                                        │
                                        ▼
                              worker.runMission12Ingestion
                                        │
                                        ▼
                              processBatch (normalize → dedupe → lifecycle)
                                        │
                                        ▼
                              enrichment (partition by ai-policy)
                                 ├─ allowed (jobtech/usajobs) → AI adapter
                                 └─ blocked (nav)            → explicit blocked outcome
                                        │
                                        ▼
                              lease-fenced commit_ingestion_records
                                        │
                                        ▼
                              source health event (crawl_complete / crawl_partial)
```

## Bounded-batch and completeness guarantees

- Batches are bounded by `maxRecords` (checked **mid-page** so the batch never
  overshoots the cap) and committed in chunks of at most 100 through the
  lease-fenced `commit_ingestion_records` RPC.
- An incomplete fetch (`partial: true`) produces a `crawl_partial` health event
  with the explicit reason — the crawl is never reported as complete.
- Duplicate ids within a single fetch are skipped and counted (`skipped`).
- Missing fields stay missing; salary, language, and employment type are never
  fabricated; a successful fetch is never used to infer current-ness.
