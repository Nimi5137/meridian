# Mission015 — Ingestion Integration

## The ingestion boundary

`IngestionBoundary` (`ingestion-boundary.ts`) is the single validated
boundary through which ALL adapter data flows. It:

1. **Validates** the raw record (required fields, adversarial safety)
2. **Normalizes** it (via `normalizeForMission15`)
3. **Classifies** it against the store (new/updated/merged/removed/...)
4. **Applies deduplication** (layered)
5. **Applies the lifecycle** (validated transitions)
6. **Persists** via the `JobRepository`
7. **Quarantines** invalid records to the dead-letter queue

## Counts

The boundary distinguishes:
- **fetched** — records the adapter returned
- **validated** — records that passed validation
- **accepted** — records persisted (created/updated)
- **merged** — records merged into an existing canonical
- **skipped** — records skipped with a reason
- **rejected** — records that failed validation/lifecycle (quarantined)

## The orchestrator

`IngestionOrchestrator` (`ingestion-orchestrator.ts`) drives the full
flow for one provider:

1. Guardrail check (permissions + readiness)
2. Adapter init + health check
3. Load checkpoint (resume)
4. Paginated fetch loop:
   - Fetch page (with retry on retryable errors)
   - Feed through ingestion boundary
   - Persist checkpoint
5. Metrics/logs

## Bounded concurrency

`runProviders()` processes multiple providers with a configurable
concurrency limit. Per-provider isolation: a failure in one provider
never affects the others.

## Error classification

- **Retryable** (timeout, rate limit, 5xx, connection) — retried with
  backoff per the provider's retry policy
- **Non-retryable** (auth, not-found, bad-request) — dead-lettered,
  not retried
- **Cancelled** — caller cancellation, not a provider fault

## Idempotent retries

Re-running a sync yields the same store state. Checkpoints make
resumption safe after a crash.
