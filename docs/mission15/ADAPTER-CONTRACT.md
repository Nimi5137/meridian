# Mission015 — Adapter Contract

## Purpose

The `JobDataAdapter` contract (`adapter-contract.ts`) is the
strongly-typed, provider-neutral interface between a provider and the
ingestion orchestrator. It is vendor-neutral: it does not know about any
specific provider's API shape, authentication, or data model.

## Methods

| Method | Purpose |
|--------|---------|
| `init()` | Resolve credentials, validate config (idempotent) |
| `health()` | Lightweight reachability check (no full sync) |
| `fetch(ctx)` | Bounded batch fetch with cursor pagination |
| `delete(id, ctx)` | Explicit deletion/withdrawal (idempotent) |
| `getCheckpoint(scope)` | Read durable cursor state |
| `saveCheckpoint(scope, cursor)` | Persist cursor state |
| `getRateLimits()` | Report rate-limit info from headers |

## Contract rules

1. **Adapters never write DB tables.** All output flows through a
   `FetchPage` consumed by the ingestion boundary.
2. **Error classification.** Errors carry a `kind` (retryable or
   non-retryable). The orchestrator retries retryable errors with
   backoff; non-retryable errors are dead-lettered.
3. **Cancellation and timeout.** Adapters honor the `CancelSignal` and
   `deadlineMs` in the `AdapterContext`.
4. **Bounded batches.** Every fetch respects `pageSize`.
5. **Sync-mode awareness.** The adapter declares its `syncMode`; the
   orchestrator only calls methods appropriate to that mode.

## Result categories

The ingestion boundary classifies each record as:
`new / updated / merged / removed / expired / reinstated / unchanged /
invalid / skipped`.

## Contract tests

`runAdapterContractTests()` runs a standard suite against a fixture
adapter (no network, no credentials): init idempotency, health,
well-formed fetch, cancel honoring, pageSize bound, delete idempotency,
checkpoint round-trip.
