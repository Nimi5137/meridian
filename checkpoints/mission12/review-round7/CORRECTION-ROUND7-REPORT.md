# Mission012 Review Round 7 — Correction Report

**Execution date:** 2026-12-06 (UTC)
**Baseline:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`

Round 7 fixes a pagination defect in the production
`SupabaseRecordStore.findBySourceBoard()` (`src/lib/jobs/store-supabase.ts`)
identified by the independent review after round 6. **No acceptance is
claimed.** The proposed migration is **NOT applied**.

## The defect

`findBySourceBoard()` pages through `job_source_links` (500 link rows per page,
ordered by `source_job_id`) and deduplicates `job_id` **only within each page**
using a local `Set`. The schema permits a single canonical job (`jobs.id`) to be
referenced by **multiple** `job_source_links` rows for the same
`(source_id, board)` — e.g. several source job ids mapping to one vacancy. The
unique index is on `(source_id, source_job_id)`, **not** on
`(job_id, source_id, board)`, so this is allowed.

When a canonical job's link rows fall on **different pages**, the per-page
dedup cannot see them together: the job is yielded once per page. This violates
the requirement that each canonical job be yielded and reconciled exactly once
per source-board crawl — and, via `reconcileCrawl`, a canonical yielded twice
would have its `miss_count` incremented twice in one crawl.

## Fix — database-level distinct canonical-ID pagination

### Proposed migration (changed)

Added a view to
`docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`:

```sql
CREATE OR REPLACE VIEW "job_source_board_canonical" AS
SELECT DISTINCT "source_id", "board", "job_id"
FROM "job_source_links";
```

`DISTINCT` is evaluated by PostgreSQL, collapsing each canonical job to a single
`(source_id, board, job_id)` tuple regardless of how many link rows it has. The
view is **NOT applied** anywhere; it lives only in the proposed migration.

### `SupabaseRecordStore.findBySourceBoard()` (changed)

The generator now pages the **view** instead of `job_source_links` directly:

```
.from('job_source_board_canonical')
.select('source_id, board, job_id')
.eq('source_id', sourceId)
.eq('board', board)
.order('job_id', { ascending: true })
.range(offset, offset + LINK_PAGE - 1)
```

The jobs fetch, provenance fetch (all link rows for the batch, so provenance
remains complete), enrichment fetch, and incremental yield logic are unchanged.

### How the required properties are satisfied

- **Each canonical `jobs.id` yielded at most once across the whole board:** the
  view's `DISTINCT` collapses all link rows for a job to one tuple, so the
  paginated stream contains each canonical once regardless of page boundaries.
- **Exact source/board scoping:** the view carries `source_id` and `board`, and
  the query applies `.eq('source_id', …)` and `.eq('board', …)`.
- **Deterministic ordering / stable pagination:** ordering by the unique
  canonical `job_id` gives stable keyset-style pagination — no duplicates, no
  omissions across pages.
- **Bounded batches:** jobs, provenance, and enrichment are still fetched in
  bounded batches (`JOB_BATCH = 100`); the link page size is unchanged.
- **Incremental yielding:** records are yielded page-by-page / batch-by-batch;
  the full board is never accumulated.
- **Bounded application memory:** the per-page `seen` `Set` was removed. The
  database dedups via the view, so **no application-side `Set` of every job id
  for the board is retained**. Memory is bounded by the page/batch size.
- **Round-6 compatibility:** `CollectingRecordStore.findBySourceBoard()`
  (round-6 merge-before-consumption) wraps this base stream unchanged; it
  continues to merge base provenance into buffered canonicals before yield and
  to yield each canonical once.

## Tests added / updated

### `tests/mission12-store.test.ts` (round-7 canonical-uniqueness block, +9 tests)
Direct `SupabaseRecordStore` tests (mock Supabase; the mock now materializes the
`job_source_board_canonical` view from raw `job_source_links` rows, faithfully
mirroring its `DISTINCT` semantics — so the store's pagination + canonical-ID
selection logic is exercised against raw, possibly-duplicate link rows):

1. **Cross-page duplicate:** a canonical with links on both sides of the
   500-row boundary is yielded once.
2. **Boundary position:** duplicate links immediately before/after the boundary
   yield once.
3. **Many aliases:** 6 alias links across pages → canonical yielded once with
   complete provenance.
4. **Distinct canonicals:** different canonical ids all yielded exactly once.
5. **Exact filtering:** other sources and boards excluded.
6. **Stable pagination:** 1201 canonicals across 3 pages, none skipped/duplicated.
7. **Bounded memory:** 2000 canonicals yielded incrementally, each once.
8. **CollectingRecordStore integration:** base canonical dedup + buffered
   merge-before-yield work together.
9. **Reconciliation safety:** a canonical's `miss_count` is incremented at most
   once in one crawl (not twice from being yielded twice).

**The tests reproduce the defect:** reverting `findBySourceBoard()` to the
pre-round-7 implementation (paging `job_source_links` with a per-page `Set`)
makes tests 1, 2, 6, 8, and 9 fail; the fixed implementation passes all 39
store tests.

### `tests/mission12-sql-pgmem.test.ts` (round-7 view block, +4 tests, 1 updated)
Real SQL execution against pg-mem (isolated in-process PostgreSQL):

- The migration's DDL count updated 18 → 19 (the new `CREATE VIEW` executes
  cleanly in pg-mem).
- **Creates the view:** the view is queryable after applying the migration DDL.
- **Collapses duplicates:** 4 link rows for 2 canonicals → 2 distinct tuples.
- **Paginates stably:** 600 canonicals (2 link rows each) paged by `job_id`
  → 600 distinct, none omitted/duplicated.
- **Exact scoping:** the view filters exactly by `source_id` and `board`.

**Honest limitation:** these are pg-mem execution tests, **not** live
PostgreSQL/Supabase tests. pg-mem executes `CREATE VIEW` + `SELECT DISTINCT` +
`ORDER BY` + `LIMIT/OFFSET` for real; it does not implement
`information_schema.views` (the view-existence check probes the view directly)
and does not execute plpgsql function bodies (documented in prior rounds). The
production store's query-builder usage is covered by the mock tests above.

### Round-5 / Round-6 regression

All seven round-5 `CollectingRecordStore` tests and all five round-6
`findBySourceBoard` stream tests continue to pass (run in the full suite).

## Boundaries preserved

- Mission006 deterministic matching engine (`match.ts`) untouched.
- Mission007 matching integration untouched.
- Accepted Mission008 / Mission013 audits untouched.
- Hosted Supabase database / migration state untouched; **no migrations
  applied**. The proposed migration change is confined to
  `docs/mission12/proposed-migrations/`.
- Stripe, billing, production configuration, and unrelated features untouched.
- No deploy, publish, merge, or push.

## Remaining limitations

- **No live database execution.** The view SQL is validated by real pg-mem
  execution (DDL + DISTINCT + pagination) and the store's query-builder usage
  is validated by mock tests. No hosted Supabase or local PostgreSQL server was
  used. A live PostgreSQL/Supabase run would be needed to fully confirm
  production pagination at scale (the 100k synthetic benchmark remains a
  synthetic benchmark, not live ingestion).
- **The view is a proposed-migration object, not applied.** Until the proposed
  migration is applied to a real database, the view does not exist in any
  live environment; the store change is only exercised against the mock and
  pg-mem in this correction round.
- **pg-mem limitations** (as documented in prior rounds): no plpgsql function
  bodies, no `information_schema` catalog support, no `jsonb_typeof`. These do
  not affect the view's DDL/DISTINCT/pagination, which pg-mem executes for
  real.
