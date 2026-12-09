# Mission012 Phase 3 — Environment & Configuration Reference

## Credentials (never committed, never logged)

All provider credentials are read from the environment at fetch time. None are
hardcoded in source, fixtures, logs, or documentation. The template lives in
`.env.example` (updated in this phase with the three provider variables).

| Variable | Provider | Required | Notes |
| --- | --- | --- | --- |
| `USAJOBS_API_KEY` | USAJOBS | Yes (for USAJOBS) | API key registered at developer.usajobs.gov. Sent as the `Authorization-Key` header. Redacted from all error messages. |
| `USAJOBS_USER_AGENT` | USAJOBS | Yes (for USAJOBS) | The email used to register the API key. Sent as the `User-Agent` header. Redacted from all error messages. |
| `NAV_FEED_TOKEN` | NAV | Yes (for NAV) | Signed Bearer JWT. A **private** token requires NAV consumer registration (`nav.team.arbeidsplassen@nav.no`) and **written acceptance** of the terms. Never commit tokens. |
| — | Sweden JobTech | No | The public JobSearch endpoint requires no key (CC0 dataset). |

## Source enablement (disabled by default)

The three pilot sources are registered with `schedule.enabled: false`. An
operator must **explicitly** enable a source before the worker will fetch it:

```ts
import { globalPilotRegistrations } from 'src/lib/jobs/source-registry';

const regs = globalPilotRegistrations(); // jobtech:sweden, usajobs:united-states, nav:norway
// All have schedule.enabled === false.
registry.register({
  ...regs.find((r) => r.adapterId === 'jobtech'),
  schedule: { intervalMinutes: 60, enabled: true }, // explicit operator action
});
```

**Nothing crawls on application start.** The worker claims tasks from the
durable ingestion queue; with all pilots disabled, no task is ever enqueued for
them.

## Adapter options (test/ops tuning)

All three adapters accept injectable transports and tuning options; the
production defaults are safe and bounded.

| Option | Default | Purpose |
| --- | --- | --- |
| `timeoutMs` | 30000 | Per-request timeout. |
| `maxAttempts` | 3 | HTTP attempts including the first; transient failures only. |
| `backoffMs` | 500 | Base backoff; actual wait = `backoffMs × attempt`. |
| `maxResponseBytes` | 8 MiB | Hard cap on response body bytes read. |
| `maxPages` | 20 (JobTech/USAJOBS), 20 (NAV) | Page-sequence bound. |
| `maxRecords` | 1000 (JobTech/USAJOBS), 500 (NAV) | Batch bound; checked mid-page. |
| `requestDelayMs` | 0 (JobTech/NAV) | Polite delay between page requests. |
| `usePublicToken` | false (NAV) | Use the rotating public experiment token (experiments only). |

## Transport injection (testing)

Every adapter accepts a `transport` via `FetchContext` (`typeof fetch`), so
tests inject deterministic mocked responses — **no real network access occurs
in any test**. The shared mock helpers live in
`tests/helpers/provider-mocks.ts` (`MockTransport`, `jsonResponse`,
`textResponse`, `errorResponse`, `queuedTransport`, `fixedTransport`,
`routedTransport`, `hangingTransport`, `countingTransport`, `urlString`).

## Environment map

`FetchContext.env` is an optional `Record<string, string | undefined>`. When
omitted, adapters fall back to `globalThis.process.env`. Tests pass an explicit
env map so no process environment is touched.
