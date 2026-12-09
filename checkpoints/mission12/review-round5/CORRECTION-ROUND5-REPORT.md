# Mission012 Review Round 5 — Correction Report

**Execution date:** 2026-12-06 (UTC)
**Baseline:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`

Round 5 fixes a remaining correctness defect in `CollectingRecordStore`
(`src/lib/jobs/pipeline.ts`) identified by the independent review after round 4.
**No acceptance is claimed.** The proposed migration is **NOT applied**.

## The defect

`CollectingRecordStore` buffers records during an ingestion run and commits them
in one lease-fenced RPC. Round 4 made the buffered records visible to later reads
via indexes. However, the canonical-replacement path was inconsistent between the
**indexes** and the **buffered array**:

- `index()` removed an older buffered record with the same `dedupe_key`
  (canonical identity) from **every index**, even when its `recordKey()`
  (ingestion identity) differed.
- But `upsert()` only replaced the buffered-array entry when `recordKey()`
  matched. When a record was replaced by a *different source representation of
  the same vacancy* (same `dedupe_key`, different `recordKey`), the old record was
  removed from the indexes but **left in `this.buffered`**.

Consequence: `clear()` returned **both** the stale and the new record — two
canonical records for one vacancy — and the indexes had already forgotten the
stale one, so the buffered array and the indexes no longer represented the same
canonical set.

## Fix

### Item 1 — canonical replacement in the actual buffer

`upsert()` now computes the set of buffered entries to replace as **any entry
with the same `recordKey` OR the same `dedupe_key`**, then for each:

- merges its source representations into the new record's provenance (`mergeProvenanceFrom`) — no source representation is silently discarded;
- removes it from **both** the buffered array and every index via `removeFromBuffer` (new helper).

Then the new (merged) record is indexed and pushed. The buffered array and every
index therefore always represent the same canonical records, and `clear()`
returns no stale or duplicate canonical records.

### Item 2 — deduplicate merged candidate results by canonical identity

`mergeCandidates()` (used by `findCandidates()`) previously deduplicated only by
`recordKey()`. It now deduplicates by **canonical identity** (`dedupe_key`) as
well:

- buffered records are pushed first (most recently updated wins the canonical slot);
- a base-store record with the same `recordKey` is skipped;
- a base-store record with the same `dedupe_key` but a different `recordKey`
  merges its provenance into the already-pushed (buffered) record and is **not**
  emitted as a second candidate;
- genuinely distinct vacancies (different `dedupe_key`) are always preserved.

`findBySourceBoard()` applies the same canonical deduplication: it tracks seen
`recordKey`s and `dedupe_key`s; a base record matching an already-yielded
buffered canonical merges its provenance in place and is not yielded separately.
The buffer is iterated over a snapshot (`[...this.buffered]`) so a consumer that
upserts during iteration cannot corrupt the loop.

Canonical identity is grounded in the existing dedupe model (`dedupe_key =
canonicalKey(listing)` = employer|title|location); it is **not** grounded in a
matching employer or title alone, so distinct vacancies are never collapsed.

## Tests added

New direct `CollectingRecordStore` test file
`tests/mission12-collecting-store.test.ts` (7 tests) reproducing the defect:

1. Two records with different `(source_id, source_job_id)` but the same
   `dedupe_key` are upserted; `clear()` returns **exactly one** canonical record.
2. The replacement retains **both** source representations in provenance.
3. Replacing a record with the same ingestion identity still works.
4. A buffered record and a base-store record with the same canonical identity
   produce **one** candidate, with merged provenance.
5. `findBySourceBoard()` does not yield duplicate canonical records when the
   buffer and base store represent the same vacancy under different ingestion
   identities.
6. Two different vacancies from the same employer with similar titles are **not**
   incorrectly collapsed.
7. After multiple replacements, every buffered index returns the current record
   and no stale record.

**The tests reproduce the defect:** reverting `upsert()` to the round-4
implementation makes 3 of the 7 tests fail; the fixed implementation passes all
7.

The round-4 worker-level same-crawl deduplication tests were re-run and still
pass (`tests/mission12-worker.test.ts`: 17 tests).

## Boundaries preserved

- Mission006 deterministic matching engine (`match.ts`) untouched.
- Mission007 matching integration untouched.
- Accepted Mission008 / Mission013 audits untouched.
- The proposed migration is **unchanged** this round (no strictly-necessary
  change was required); it remains under `docs/mission12/proposed-migrations/`.
- Hosted Supabase database / migration state untouched; no migrations applied.
- Stripe, billing, production configuration, and unrelated features untouched.
- No deploy, publish, merge, or push.

## Remaining limitations

- **No live database execution.** All validation is via the in-process test
  suite (mock Supabase client, `InMemoryRecordStore` base, direct
  `CollectingRecordStore`). No hosted Supabase or local PostgreSQL server was
  used. The `CollectingRecordStore` logic is pure in-memory and fully exercised
  by the direct tests, so this does not limit confidence in this fix specifically,
  but the broader migration's plpgsql function bodies remain
  un-executed-end-to-end (as documented in prior rounds).
- **Merge provenance is by union of source representations.** When a canonical
  record is replaced, the new record's fields win and the replaced record's
  source links are appended (matched by `source_id`+`source_job_id`). This is
  consistent with the pipeline's existing `mergeProvenance` semantics.
