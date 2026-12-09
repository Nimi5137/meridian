# Mission012 — Correction Round 1: Executive Summary

**Goal:** Connect Mission012's in-memory job-ingestion modules to Meridian's real
persistent job-ingestion infrastructure across 16 defined sections — persistent
store, durable worker, dedupe, enrichment, lifecycle/verification, feed safety,
source registry, observability, and their integration — with tests.

**Outcome: COMPLETE and fully validated.** All 16 sections are implemented,
typecheck-clean, lint-clean, and covered by 121 passing Mission012 tests (686
passing across the full suite). The build succeeds and the 100k benchmark runs
green in-suite at ~16–19k records/second.

## What was delivered

**Persistent infrastructure (sections 1, 2):**
- NEW `store-supabase.ts` — `SupabaseRecordStore` with indexed reads, idempotent
  upserts, provenance, and lifecycle-aware `statusToActive`.
- `worker.ts` — NEW `runMission12Ingestion` committing through the lease-fenced
  `commit_ingestion_records` RPC, with a dedicated `mission12ClaimSchema`.

**Corrective module changes (sections 3–9):**
- `enrichment.ts` — `server-only` moved into a dynamic import; `shouldEnrich`
  re-enriches degraded records.
- `lifecycle.ts` — correct clock handling, SOURCE_RECOVERED → ACTIVE_UNVERIFIED,
  consistent close/stale thresholds.
- `normalize.ts` / `sources.ts` — `last_verified_at` propagation; `flatToRaw`
  preservation; hardened SSRF-guarded `createJsonFeedAdapter` with bounded reads
  and redirect re-validation.
- `dedupe.ts` — corroboration rule (similarity OR location+URL signal) prevents
  false merges while still merging same-vacancy/different-URL records.
- `observability.ts` — REWRITE to event-based `computeMetrics` + real `jobMetrics`.
- `pipeline.ts` — MAJOR REWRITE: `RecordStore` interface, `CandidateQuery`,
  `resolveCandidates`, `processListing`, `toRecord`, `runEnrichment`,
  `processBatch`, `reconcileCrawl`, `InMemoryRecordStore` (now indexed),
  `CollectingRecordStore`.
- NEW `source-registry.ts` — operator source registry with composite-id support.

**Integration tests (5 new files, 41 tests):** worker, store, pipeline,
feed-safety, source-registry.

## Validation

- `tsc --noEmit` → exit 0
- `eslint .` → exit 0 (0 errors, 2 intentional warnings)
- Full `vitest run` → **686 passed / 0 failed**
- Mission012 → **121 passed**; Mission006 → 328; Mission007 → 47; match → 2
- `next build` → exit 0
- Benchmark 100k → 90k stored, 10k merged, 0 rejected, ~16.7k rec/s (in-suite ~19k)

## Constraints honored

- Prior review round preserved (separate `review-round1/` directory).
- No migrations modified/applied; new SQL only under `proposed-migrations/`.
- `commit_ingestion_batch` lease-fencing not bypassed.
- `match.ts` hash and migrations digest preserved and verified.
- Supabase/adapters mocked in tests only; no production deploy.

## Key performance fix

`InMemoryRecordStore.findCandidates` was O(n²) (full scan per record), causing the
100k benchmark to time out (~390s). Added employer/title/country indexes with
smallest-set-first intersection and O(1) early-exit, and fixed the index keys to
use `dedupe_key`. Result: ~5s for 100k — benchmark now green inside the full suite.
