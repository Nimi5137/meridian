# Mission012 Review Round 8 — Correction Report

**Execution date:** 2026-12-06 (UTC)
**Baseline:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`

Round 8 replaces OFFSET/RANGE pagination in
`SupabaseRecordStore.findBySourceBoard()` with **true keyset pagination**.
**No acceptance is claimed.** The proposed migration is **NOT applied**.

## The defect

Round 7 paged the `job_source_board_canonical` view with
`.order('job_id', { ascending: true }).range(offset, offset + LINK_PAGE - 1)`.
This is **OFFSET pagination**, not keyset pagination. If the view changes
between page requests — a concurrent insert or delete before the current
offset — the rows after the offset shift. Within one reconciliation crawl this
can cause a canonical job to be yielded **twice** (the last row of a page
re-appears as the first row of the next page) or **skipped** (a row shifts out
of the remaining range). The DISTINCT view correctly collapses multiple
provenance links to one canonical in a *static* snapshot, but offset pagination
is not stable across a *changing* view.

## Fix — true keyset pagination on the unique canonical `job_id`

### `SupabaseRecordStore.findBySourceBoard()` (changed)

The generator now advances a **cursor** (the single highest canonical `job_id`
yielded so far) and, for every page after the first, filters
`job_id` strictly greater than the cursor:

```
const pageQuery = this.db
  .from('job_source_board_canonical')
  .select('source_id, board, job_id')
  .eq('source_id', sourceId)
  .eq('board', board);
const res =
  cursor === null
    ? await pageQuery.order('job_id', { ascending: true }).limit(LINK_PAGE)
    : await pageQuery.gt('job_id', cursor).order('job_id', { ascending: true }).limit(LINK_PAGE);
```

The cursor is advanced to `ids[ids.length - 1]` (the maximum `job_id` on the
page, since rows are ordered ascending). Jobs/provenance/enrichment are still
fetched in bounded batches (`JOB_BATCH = 100`) and yielded incrementally.

### Query-builder typing (changed)

Added `gt(column: string, value: unknown): Filterable` to the local `QueryBuilder`
and `Filterable` interfaces in `src/lib/jobs/store-supabase.ts`. The actual
PostgREST operator is `gt` (`.gt()`), applied to the `job_source_board_canonical`
view — the filter is on the canonical view's `job_id` column, not on raw links.

### How the required properties are satisfied

- **True keyset, not offset:** the predicate `job_id > cursor` is a cursor
  predicate; `.range(offset, …)` is removed entirely.
- **Each canonical yielded at most once:** the view's `DISTINCT` collapses all
  link rows for a job to one tuple; the `job_id > cursor` predicate guarantees
  a strictly-increasing, non-repeating stream.
- **Exact source/board scoping:** `.eq('source_id', …)` and `.eq('board', …)`
  are unchanged.
- **Deterministic ordering / stable pagination:** ordering by the unique
  canonical `job_id` ascending; the cursor is monotonic.
- **Bounded memory:** only the single cursor value is retained across pages;
  no board-wide set of ids, no full-board array.
- **Incremental yield / bounded batches:** unchanged (page size 500, job batch
  100).
- **Round-6 compatibility:** `CollectingRecordStore.findBySourceBoard()`
  (merge-before-consumption) wraps this base stream unchanged.

## Cursor semantics & concurrency policy (explicit)

- **Insert BEFORE the cursor** (`job_id` sorts less than the cursor): excluded
  by `job_id > cursor` for the rest of this crawl → **deferred to the next
  crawl**. It cannot cause a previously yielded canonical to repeat or a later
  canonical to be skipped.
- **Insert AFTER the cursor** (`job_id` sorts greater than the cursor): picked
  up in the **current** crawl. This is the enforced policy.
- **Delete BEFORE the cursor:** affects only already-passed rows; the cursor is
  unaffected, so no later canonical is skipped.
- **Delete AFTER the cursor:** a not-yet-read canonical simply disappears; it
  causes no other canonical to repeat.

**Keyset stability vs. snapshot isolation:** keyset pagination prevents offset
shift (no duplicate/skip from row movement), but each page is read at its own
time, so the crawl does **not** observe a transactionally consistent
point-in-time snapshot. A row may be inserted and deleted between page requests
without the crawl noticing. **Snapshot isolation is NOT implemented and NOT
claimed.**

## Tests added / updated

### `tests/mission12-store.test.ts` (round-8 keyset-under-concurrency block, +9 tests)
Mock Supabase tests that exercise the actual page-query behavior (the mock
materializes the canonical view from raw link rows and now supports `gt` and
PostgREST-faithful `.limit()` semantics):

1. **Insert before cursor:** new canonical sorting before the last yielded id →
   deferred; no repeat, no skip.
2. **Insert after cursor:** included in the current crawl (policy enforced).
3. **Delete before cursor:** no later canonical skipped.
4. **Delete after cursor:** no other canonical repeats.
5. **Page boundary:** 1001 canonicals with a straddling alias across 3 pages.
6. **Exact source/board filtering:** other boards/sources excluded.
7. **Bounded memory:** 2000 canonicals paged in 4 pages + 1 terminating probe,
   each yielded once.
8. **Round-6 compatibility:** buffered provenance merged before yield.
9. **Reconciliation safety:** no canonical reconciled twice despite a mid-crawl
   insert.

**Defect reproduction check:** reverting `findBySourceBoard()` to the round-7
offset implementation (`.range(offset, …)`) makes tests **1, 3, and 9 fail**;
the keyset implementation passes all 48 store tests.

### Mock improvements (changed)

- Added `gt` filter support to the mock query-builder (`buildFilter`, chain
  `gt()`, filter union type).
- Fixed the mock's `then` to apply `.limit()` **only when `.limit()` was
  explicitly called** (PostgREST returns all matching rows otherwise). This
  previously dropped provenance links when a 100-job batch had >100 links.

### `tests/mission12-sql-pgmem.test.ts` (round-8 keyset SQL block, +4 tests)
Real pg-mem SQL execution of the exact keyset pattern the store relies on
(`WHERE source_id=$1 AND board=$2 AND job_id > $cursor ORDER BY job_id LIMIT
500`), with deterministic UUIDs:

- Pages by `job_id > cursor` with no duplicates/omissions.
- Insert before cursor → deferred.
- Insert after cursor → included (policy).
- Deletes before/after cursor → no skip/repeat.

**Honest limitation:** pg-mem execution tests, **NOT** live PostgreSQL/Supabase.
pg-mem executes `SELECT … WHERE … > … ORDER BY … LIMIT` for real; it does not
implement plpgsql function bodies or `information_schema.views` (documented in
prior rounds).

### Round-5 / Round-6 / Round-7 regression

All seven round-5 `CollectingRecordStore` tests, all five round-6 stream tests,
and all nine round-7 canonical-uniqueness tests continue to pass (run in the
full suite).

## Boundaries preserved

- Mission006 deterministic matching engine (`match.ts`) untouched.
- Mission007 matching integration untouched.
- Accepted Mission008 / Mission013 audits untouched.
- Hosted Supabase database / migration state untouched; **no migrations
  applied**. The proposed migration (canonical view) is unchanged from round 7
  and remains only under `docs/mission12/proposed-migrations/`.
- Stripe, billing, production configuration, and unrelated features untouched.
- No deploy, publish, merge, or push.

## Remaining limitations

- **No live database execution.** The keyset SQL pattern is validated by real
  pg-mem execution; the store's query-builder usage (`.gt()` on the canonical
  view) is validated by mock tests. No hosted Supabase or local PostgreSQL
  server was used. A live PostgreSQL/Supabase run would fully confirm
  production pagination at scale (the 100k synthetic benchmark remains
  synthetic, not live ingestion).
- **The view is a proposed-migration object, not applied.** Until the proposed
  migration is applied, the view does not exist in any live environment; the
  store change is exercised only against the mock and pg-mem.
- **pg-mem limitations** (as documented in prior rounds): no plpgsql function
  bodies, no `information_schema` catalog support, no `jsonb_typeof`. These do
  not affect the keyset `SELECT … > … ORDER BY … LIMIT` pattern, which pg-mem
  executes for real.
- **Keyset stability ≠ snapshot isolation.** Concurrent inserts/deletes are
  handled per-row via the cursor; the crawl does not provide a consistent
  point-in-time snapshot (not implemented, not claimed).
