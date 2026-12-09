# Mission015 — Architecture

**Review Round 1 — 2026-12-07**

## System overview

Mission015 provides the foundation for outbound job-provider ingestion.
It defines a canonical job model, a permission-gated ingestion pipeline,
layered deduplication, lifecycle management, and search readiness.

## Data flow

```
Provider API
    │
    ▼
JobDataAdapter (adapter-contract.ts)
    │  Fetches pages of raw records
    ▼
IngestionOrchestrator (ingestion-orchestrator.ts)
    │  Guardrail check → health → paginated fetch → checkpoint
    ▼
IngestionBoundary (ingestion-boundary.ts)
    │  validate → normalize → classify → dedupe → lifecycle → persist
    ▼
JobRepository (persistence-boundary.ts)
    │  InMemoryJobRepository (test/benchmark)
    │  SupabaseJobRepository (future, blocked on governance)
    ▼
CanonicalJobRecord store
    │
    ├──→ SearchReadinessBoundary (search-readiness.ts)
    │      Filter → keyset pagination → results
    │
    └──→ SourceMetrics (source-metrics.ts)
           Quality, freshness, cost
```

## Workstreams

### A — Permissions and guardrails

- `permissions.ts`: 10 permission dimensions, 4 statuses (ALLOWED,
  CONDITIONAL, PROHIBITED, UNKNOWN). UNKNOWN fails closed.
- `guardrails.ts`: `checkEligibility` / `applyGuardrail` evaluate an
  activity (set of dimensions) against a profile. `ACTIVITY_PRESETS`
  encodes common operations.
- `provider-registry.ts`: `ProviderRegistration` with full permission
  profile and capabilities. `validateProvider` ensures capabilities do
  not exceed permissions.

### B — Adapter contract

- `adapter-contract.ts`: `JobDataAdapter` interface with `init`, `health`,
  `fetch`. `FetchCategory` distinguishes new/updated/unchanged/merged/
  removed/expired/reinstated/skipped/invalid. `adapterError` classifies
  retryable vs non-retryable.

### C — Canonical job model

- `job-model.ts`: `CanonicalJobRecord` embeds a `NormalizedListing` with
  lifecycle status, provenance, semantic presence, and quality scores.

### D — Normalization pipeline

- `normalize-pipeline.ts`: Wraps the existing `normalize.ts` normalizers
  with Mission015-specific handling (slash-date rejection, control-char
  stripping, requirement normalization).

### E — Layered deduplication

- `dedupe-layer.ts`: Three layers — exact identity, deterministic
  similarity, probabilistic candidates. Layer 3 never auto-merges.
  `mergeWithAudit` preserves all provenance.

### F — Lifecycle state machine

- `lifecycle-state.ts`: `ALLOWED_TRANSITIONS` as status-to-status pairs.
  `evaluateLifecycleM15` handles multi-source removal rule. `isLive` /
  `isTerminal` helpers.

### G — Ingestion and persistence

- `persistence-boundary.ts`: `JobRepository` interface +
  `InMemoryJobRepository` (test double, bounded).
- `ingestion-boundary.ts`: The single boundary through which all adapter
  data flows. Per-record isolation.
- `ingestion-orchestrator.ts`: Bounded concurrency, pagination, retry,
  checkpointing, cancellation, dead-letter.

### H — Source metrics

- `source-metrics.ts`: Quality/freshness metrics with correct
  denominators. `uniqueRecords` derived from actual canonical records'
  provenance. `estimateCost` returns null for unknown pricing.

### I — Search readiness

- `search-readiness.ts`: Clean ingestion/search boundary. Keyset
  pagination with JSON+base64url cursors. Excludes expired, removed,
  invalid, and legally-blocked records.

### J — Provider registry

- `provider-registry.ts`: Canonical provider registration with identity,
  coverage, technical, legal, and operational metadata.

### K — Tests

14 test files, 190 tests. Covers all workstreams with unit, integration,
and adversarial tests. No real credentials or network.

### L — Benchmarks

`scripts/mission15-benchmark.ts`: Synthetic in-memory benchmark with
explicit theoretical key capacity (518,400). 5 dataset modes. Capacity
invariant asserted.

### M — Documentation

19 documents under `docs/mission15/` plus this review package.

## Key invariants

1. **Fail closed:** UNKNOWN and PROHIBITED both block.
2. **Deep-linking independence:** `deep_linking` and
   `application_facilitation` are independent dimensions.
3. **Dedupe key:** `employer|title|country-city`.
4. **Capacity invariant:** `unique_canonical ≤ employers × titles ×
   (countries × cities)`.
5. **Merged ≠ new:** Merged representations do not create new canonicals.
6. **Per-record isolation:** One bad record never aborts a batch.
7. **Idempotent retries:** Re-running yields the same store state.
8. **No secrets in metadata:** Credentials never stored in registry,
   logs, or tests.
