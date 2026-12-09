# Mission015 — Testing Without Credentials

## Principle

All Mission015 tests run WITHOUT real provider credentials, network
access, or live API calls. The entire pipeline is testable against
fixtures and in-memory stores.

## Fixture adapter

`tests/mission15-fixture-adapter.ts` provides a `FixtureAdapter` that
implements the `JobDataAdapter` contract in-memory. It serves a
configurable dataset and simulates pagination, checkpoints, health,
deletion, and rate-limit reporting. It can also simulate failures
(retryable/non-retryable) and partial fetches.

## In-memory repository

`InMemoryJobRepository` (`persistence-boundary.ts`) is the persistence
test double. Deterministic, bounded by `maxJobs`. NOT a production
store.

## Test categories

- **Unit tests** — permissions, guardrails, provider registry, adapter
  contract, job model, normalization, dedupe, lifecycle, persistence,
  metrics, search
- **Integration tests** — ingestion boundary (validate → normalize →
  classify → dedupe → lifecycle → persist), orchestrator (guardrail
  gating, pagination, checkpointing, error handling, cancellation,
  multi-provider isolation)
- **Adversarial tests** — null bytes in text, control characters,
  ambiguous dates, unicode normalization, invalid transitions, invalid
  records quarantined
- **Regression tests** — Mission006 (`match.ts` protected) and Mission007
  suites must continue to pass

## Running tests

```bash
# Full suite
npx vitest run

# Mission015 only
npx vitest run tests/mission15-*.test.ts

# Regression
npx vitest run tests/mission06-*.test.ts tests/mission07-*.test.ts
```

## No secrets in tests

Tests use synthetic data and fixture adapters. No real API keys,
tokens, or credentials appear in any test file. Credential env var names
are referenced in provider registrations, but their values are never
stored in metadata, logs, or tests.
