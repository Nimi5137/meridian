# Mission012 Phase 3 — Local Pilot Instructions

**These instructions run the adapters locally against mocked transports and
local fixtures. No live provider calls occur.** They demonstrate the full
local flow: adapter → normalize → pipeline → dedupe → lifecycle → enrichment
(with the NAV restriction) → worker wiring.

## Prerequisites

- Node.js (see `.nvmrc`), `npm ci` already run.
- No provider credentials are needed for the mocked local pilot.

## 1. Run the Phase-3 adapter tests

```bash
npx vitest run tests/mission12-jobtech-adapter.test.ts tests/mission12-usajobs-adapter.test.ts tests/mission12-nav-adapter.test.ts tests/mission12-global-adapters.test.ts
```

Expected: 4 files / 84 tests passed, exit 0. This exercises every adapter's
request/retry/parse/completeness path with mocked transports.

## 2. Run the full Mission012 + regression suites

```bash
npx vitest run tests/mission12-*.test.ts tests/mission06-*.test.ts tests/mission07-*.test.ts
```

Expected: 27 files / 657 tests passed, exit 0.

## 3. Typecheck, lint, build

```bash
npx tsc --noEmit          # exit 0
npx eslint src/lib/jobs tests/mission12-*.test.ts tests/helpers   # exit 0 (0 errors)
npx next build            # exit 0
```

## 4. Inspect the NAV restriction locally

```bash
npx vitest run tests/mission12-global-adapters.test.ts -t "NAV AI-enrichment restriction"
```

This runs the boundary tests: NAV listings are refused by `enrichListing`,
partitioned out by `enrichBatch`, and never forwarded to the AI adapter, while
Sweden and USAJOBS listings enrich normally.

## 5. Exercise the worker flow locally (no DB)

The worker integration tests in `tests/mission12-global-adapters.test.ts`
("worker integration with global pilot adapters") run the full
`runMission12Ingestion` flow against an in-memory record store and a mocked
`SupabaseClient` (no real database, no real network):

```bash
npx vitest run tests/mission12-global-adapters.test.ts -t "worker integration"
```

They demonstrate: Sweden + NAV tasks claimed → Sweden enriched, NAV ingested
with enrichment blocked → `enriched=1`, `enrichment_blocked=1` → AI adapter
called exactly once → partial crawls recorded as `crawl_partial` health events.

## What a real (authorized) pilot would additionally require

A live pilot is **not** part of this phase and must not be run without separate
authorization. See `LIVE-PILOT-CHECKLIST.md` for the proposed, not-executed
checklist.

## Guardrails observed by the local pilot

- New sources are **disabled by default**; the local pilot enables them only
  in-memory within tests.
- No credentials are placed in source, fixtures, logs, or docs.
- No DB schema change, no migration applied, no Supabase persistence touched.
- No live crawl, no scheduled ingestion, no deployment.
