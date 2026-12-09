# Mission012 Review Round 6 — Correction Report

**Execution date:** 2026-12-06 (UTC)
**Baseline:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`

Round 6 fixes a stream-safety defect in
`CollectingRecordStore.findBySourceBoard()` (`src/lib/jobs/pipeline.ts`)
identified by the independent review after round 5. **No acceptance is
claimed.** The proposed migration is **NOT applied**.

## The defect

Round 5 changed `findBySourceBoard()` to yield buffered records first, then
iterate the base store, merging each matching base record's provenance into the
already-yielded buffered object:

```
yield buffered record  // consumer runs NOW, inspects provenance, may upsert
...
base record matches buffered canonical → mergeProvenanceFrom(canonical, base)
```

This is **merge-after-yield**, which is unsafe for an async-iterator consumer:

- The consumer (`reconcileCrawl`) processes each yielded record **immediately**.
  It reads `record.provenance` to decide whether another source confirms the
  vacancy, and may call `upsert()`. At yield time, the buffered record's
  provenance is **incomplete** (the base-store duplicate has not been seen yet),
  so the consumer can act on incomplete data — e.g. mark a source-specific miss
  that should not have been marked.
- If the consumer's `upsert()` replaces the buffered object (same ingestion or
  canonical identity), the generator's internal map still references the
  **obsolete** object. The later `mergeProvenanceFrom(canonical, base)` then
  mutates a stale object that is no longer in the buffer — the merge is lost,
  and provenance is silently dropped from the final buffered record.

## Fix — merge-before-consumption

The algorithm was rewritten so that **all provenance available from a matching
base-store record is merged into the canonical object before that object is
yielded**:

1. **Index the bounded buffered set** for the source+board as the pending
   canonical records, keyed by ingestion identity (`recordKey`) and canonical
   identity (`dedupe_key`). This is the only set held in memory; it is bounded
   by the number of records buffered in the current run, **not** by the board
   size.
2. **Pass 1 — consume the base-store stream first.** For each base record:
   - if it matches a pending buffered canonical by `recordKey` or `dedupe_key`,
     merge its provenance into that canonical **now** and do not yield the base
     record;
   - otherwise it is a base-only canonical and is **yielded immediately**
     (incremental, no accumulation).

   Because no buffered canonical has been yielded yet, the consumer has not run
   and cannot have replaced any buffered object, so merging into the pending
   objects is safe and cannot touch an obsolete object.
3. **Pass 2 — yield the pending buffered canonicals**, now fully merged where a
   matching base record was found. Each is yielded exactly once, in deterministic
   (buffer) order. These are the current buffered objects (captured before any
   yield), and nothing is merged into them after they are yielded.

### How the required properties are guaranteed

- **Incremental / bounded memory:** the only retained set is the pending buffered
  set (bounded by run buffer size). Base-only records are yielded as they are
  pulled from the base stream; base records matching a buffered canonical are
  merged and discarded. The full board is never accumulated.
- **Merge before yield:** pass 1 completes all base→buffered merges before pass
  2 yields any buffered record.
- **Each canonical yielded at most once:** a base record matching a pending
  canonical is never yielded; each pending buffered canonical is yielded exactly
  once in pass 2; base-only canonicals are yielded once in pass 1.
- **Yielded object is current:** pending objects are captured before any yield,
  so the consumer cannot have replaced them during pass 1; they are yielded in
  pass 2 as the live buffer objects.
- **No post-yield mutation:** no merge occurs after a record is yielded.
- **Deterministic / filtered:** yield order is deterministic (base stream order
  for base-only, then buffer order for pending); source/board filtering is
  applied identically to both passes.

## Tests added

New file `tests/mission12-collecting-store-stream.test.ts` (5 tests) exercising
the **actual async-iterator consumption order**:

1. **Merge before yield:** base canonical with two provenance links (incl.
   another-source); buffered record with the same `dedupe_key` but incomplete
   provenance. Asserts both links are present **at the moment of yield**.
2. **Reconciliation safety:** `reconcileCrawl()` over a buffered record +
   base-store canonical duplicate; asserts another-source provenance is visible
   before lifecycle reconciliation → no false source-specific miss.
3. **Replacement during iteration:** a consumer upserts a yielded record;
   asserts the obsolete object is not mutated after yield, the final buffered
   record keeps full provenance, and the subsequent yield is intact.
4. **No-base-match behavior:** buffered records absent from the base store are
   yielded exactly once.
5. **Large-board behavior:** a 1000-record base board is processed incrementally
   — at the first yield the base generator had produced only a tiny number of
   records, proving no full-board accumulation.

**The tests reproduce the defect:** reverting `findBySourceBoard()` to the
round-5 implementation makes tests 1, 2, and 3 fail; the fixed implementation
passes all 5. Tests 4 and 5 additionally lock in the no-base-match and
bounded-memory properties.

## Round-5 behavior preserved

All round-5 fixes and tests remain and pass:

- Canonical buffer replacement (`upsert` removes same-identity / same-`dedupe_key`
  buffered entries from buffer + indexes).
- Provenance union (`mergeProvenanceFrom`).
- Canonical candidate deduplication (`mergeCandidates`).
- The seven direct `CollectingRecordStore` tests.
- Worker same-crawl deduplication.
- Enrichment persistence and production adapter wiring.
- SQL null handling and all earlier corrections.

Canonical identity remains grounded in `dedupe_key` (employer|title|location);
it was **not** changed to employer/title-only matching.

## Boundaries preserved

- Mission006 deterministic matching engine (`match.ts`) untouched.
- Mission007 matching integration untouched.
- Accepted Mission008 / Mission013 audits untouched.
- The proposed migration is **unchanged** this round; it remains under
  `docs/mission12/proposed-migrations/`.
- Hosted Supabase database / migration state untouched; no migrations applied.
- Stripe, billing, production configuration, and unrelated features untouched.
- No deploy, publish, merge, or push.

## Remaining limitations

- **No live database execution.** All validation is via the in-process test
  suite (mock Supabase client, `InMemoryRecordStore` base, direct
  `CollectingRecordStore`, and a counting base store for the large-board test).
  No hosted Supabase or local PostgreSQL server was used. The
  `CollectingRecordStore.findBySourceBoard` logic is pure in-memory and fully
  exercised by the direct tests, so this does not limit confidence in this fix
  specifically; the broader migration's plpgsql function bodies remain
  un-executed-end-to-end (as documented in prior rounds).
- **Yield order changed** relative to round 5: base-only canonicals are now
  yielded during the base pass, and buffered canonicals after. This is
  deterministic and does not affect reconciliation correctness (each record is
  reconciled independently), but it is a behavior change in iterator ordering.
- **Base-store canonical deduplication is delegated to the base store.** The
  collecting store does not track base-only `dedupe_key`s across the stream
  (that would be unbounded). It relies on the base store's `findBySourceBoard`
  returning distinct canonicals, which is the existing contract.
