# Mission012 — Correction Round 1: Detailed Change Log

This document records exactly what changed in correction round 1 to connect
Mission012's in-memory job-ingestion modules to Meridian's real persistent
job-ingestion infrastructure. All changes are additive/corrective; the prior
Mission012 review round is preserved untouched.

## Constraints honored

- Did NOT modify `supabase/migrations/`, apply migrations, or change hosted
  Supabase. New SQL only under `docs/mission12/proposed-migrations/` (NOT applied).
- Did NOT bypass `commit_ingestion_batch` lease-fencing.
- Preserved `match.ts` hash `f2c038d0…a85a5` and migrations digest `f7395af0…d6b1d`.
- Mocked Supabase/adapters in tests only.
- No production deploy/publish.

---

## Section-by-section changes

### 1. Persistent record store — NEW `src/lib/jobs/store-supabase.ts`

Added `SupabaseRecordStore`, a `RecordStore` implementation backed by Supabase.

- **Indexed reads**: `getBySourceJobId`, `getByCanonicalUrl`, `findCandidates`,
  `findBySourceBoard` issue targeted column-equal filters rather than full scans.
- **Idempotent upserts**: `upsert` merges by `(source_id, source_job_id)` and
  `canonical_url`, so re-ingestion of the same listing is safe.
- **Provenance**: `upsertProvenance` appends source links without duplicating.
- **`statusToActive`**: maps `CLOSED`/`EXPIRED`/`REJECTED`/`SOURCE_UNAVAILABLE`
  to `active=false` so the store reflects lifecycle state.
- Re-exports `CollectingRecordStore` for buffered, lease-fenced commits.

### 2. Durable ingestion worker — `src/lib/jobs/worker.ts`

Added `runMission12Ingestion(db, { store, fetchListings, enrichment?, maxClaims,
batchSize, now })`:

- Claims tasks via the durable ingestion queue, runs the pipeline against a
  `CollectingRecordStore`, and commits buffered records through the **lease-fenced**
  `commit_ingestion_records` RPC (`{ p_id, p_token, p_records }`, returns
  `records.length`), then `finish_ingestion_task`.
- On commit error → `p_success:false` (lease fence prevents double-commit).
- **Two claim schemas**: legacy `claimSchema` (enum `source`) preserved for
  `runIngestion`; NEW `mission12ClaimSchema` (string `source`) for
  `runMission12Ingestion` so ATS composite ids and operator-registered sources
  are accepted without loosening the legacy contract.

### 3. Enrichment pipeline — `src/lib/jobs/enrichment.ts`

- Removed the top-level `server-only` import (it broke test imports). The dynamic
  import now happens inside `enrichBatch`.
- `enrichListing` dynamically imports `@/lib/ai/service`'s `generateStructured`.
- `shouldEnrich` re-enriches when `existing.degraded`.

### 4A/4D. Lifecycle — `src/lib/jobs/lifecycle.ts`

- `nextVerificationAt` uses `Date.parse(now)` for correct clock handling.
- `SOURCE_RECOVERED` transitions to `ACTIVE_UNVERIFIED` (re-verification flow).
- `closeAfterMisses=3`, `staleAfterDays=14` applied consistently.

### 4B. Normalize + Sources — `normalize.ts`, `sources.ts`

- `normalizeListing` derives `last_verified_at`; `fromFlatJob` passes it through;
  throws `Invalid listing URL` on insecure URLs.
- `flatToRaw` preserves `last_verified_at`.

### 5. Multi-signal dedupe — `dedupe.ts`, `pipeline.ts`

- `findDuplicate` **corroboration rule**: merge only when description similarity
  `≥ threshold` **OR** (`locationMatch` AND `hasUrlSignal`). This prevents merging
  genuinely distinct vacancies that merely share employer+title but differ in
  location, while still merging same-vacancy/different-URL records.
- `mergeProvenance`, `canonicalKey`, `SourceLink` preserved.

### 6. Observability — `observability.ts` (REWRITE)

- `computeMetrics(records, { now, events })` is now **event-based** (ingest counts
  derived from pipeline events rather than re-deriving from records).
- `jobMetrics(db)` issues real per-status and backlog queries against the
  ingestion tables.

### 7. Feed safety / adapters — `sources.ts`

`createJsonFeedAdapter` hardened:

- **SSRF guard** `isPrivateOrInternalUrl` — rejects private/internal/metadata IPs.
- **`readBoundedText`** — streaming byte-limited read (max bytes enforced).
- **Redirect re-validation** — every hop re-checked against the SSRF guard.
- Record-limit, timeout, and malformed-JSON handling.
- **Injectable transport** for deterministic testing (no live network in tests).

### 8. Pipeline orchestration — `pipeline.ts` (MAJOR REWRITE)

- Introduced `CandidateQuery` + `RecordStore` interface:
  `getBySourceJobId` / `getByCanonicalUrl` / `findCandidates` / `findBySourceBoard`
  / `upsert` / `upsertProvenance`.
- `JobRecord extends NormalizedListing`.
- `resolveCandidates`, `processListing` (multi-signal dedupe merge), `toRecord`
  (preserves enrichment), `runEnrichment`, `processBatch` (chunked,
  `DEFAULT_BATCH_SIZE=100`, enrichment pass), `reconcileCrawl`.
- `InMemoryRecordStore(maxRecords)` — now **indexed** for performance (see below).
- `CollectingRecordStore` — buffered writes; `upsert` dedupes by `recordKey`;
  `clear()` returns buffered records for the lease-fenced RPC commit.

### 9. Source registry — NEW `src/lib/jobs/source-registry.ts`

- `SourceRegistration`, `validateSource`, `SourceRegistry`, `buildRegistry`.
- `ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_:-]{0,120}$/` — allows colons for ATS
  composite ids (`greenhouse:acme`).

### Integration — 5 new test files

- `tests/mission12-worker.test.ts` (5 tests) — durable worker + lease-fenced commit.
- `tests/mission12-store.test.ts` (5 tests) — Supabase record store idempotency/provenance.
- `tests/mission12-pipeline-integration.test.ts` — end-to-end pipeline with dedupe.
- `tests/mission12-feed-safety.test.ts` (9 tests) — SSRF, bounded reads, redirects.
- `tests/mission12-source-registry.test.ts` (12 tests) — registry validation.

---

## Performance fix: indexed `InMemoryRecordStore`

The benchmark (`mission12-benchmark.test.ts`, 100k records) originally timed out
inside the full `vitest run` because `InMemoryRecordStore.findCandidates` did an
O(n) full scan **per record** → O(n²) total (~390s).

**Fix**: added indexed lookups to `InMemoryRecordStore`:

- `byEmployer` / `byTitle` / `byCountry` — `Map<string, Set<string>>`, populated
  and cleaned in `upsert`.
- `findCandidates` now **early-exits** when any filter's index key is absent
  (the common case: a unique title not yet stored → O(1)), otherwise gathers the
  candidate sets, sorts **smallest-set-first**, and intersects.
- **Index-key correctness**: indexes store/remove `record.dedupe_key` (the key
  of the internal `byKey` map), **not** `recordKey(record)`.

**Result**: 100k benchmark ~5.1s / ~18,977 rec/s in-suite (was ~390s timeout);
standalone `tsx` benchmark 100k / 90k stored / 10k merged / 0 rejected / ~16.7k rec/s.

## Test-count reconciliation

- Mission006: 328 (this round) — matches prior round's count for these files.
- Mission007: 47 (this round).
- `match.test.ts`: 2 (shared; explains M006+M007 total reconciliation of 377).
- No tests were added or removed from Mission006/Mission007/match.
