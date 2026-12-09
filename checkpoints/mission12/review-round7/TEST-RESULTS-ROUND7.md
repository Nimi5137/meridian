# Mission012 Review Round 7 — Test Results

**Execution date:** 2026-12-06 (UTC)
**Environment:** isolated in-process (no hosted DB, no network egress to Supabase)

## Summary

| Suite | Tests | Result |
|-------|-------|--------|
| **Full vitest suite** | **823** | **all passed** (72 files) |
| `mission12-store.test.ts` | 39 | all passed (30 prior + 9 round-7) |
| `mission12-sql-pgmem.test.ts` | 43 | all passed (39 prior + 4 round-7 view tests) |
| `mission12-collecting-store.test.ts` | 7 | all passed (round-5 regression) |
| `mission12-collecting-store-stream.test.ts` | 5 | all passed (round-6 regression) |
| `mission12-worker.test.ts` | 17 | all passed |
| `mission12-pipeline-integration.test.ts` | 17 | all passed |
| **Mission012 store/worker/pipeline/collecting-store/sql** | **128** | **all passed** (6 files) |
| **Mission006 + Mission007 + match** | **377** | **all passed** (12 files) |

## Round-7 new / updated tests

### `tests/mission12-store.test.ts` — canonical uniqueness across pages (round 7, +9 tests)
Mock Supabase tests; the mock materializes the `job_source_board_canonical`
view from raw `job_source_links` rows (mirroring `SELECT DISTINCT`):

1. Cross-page duplicate → yielded once.
2. Boundary position (links immediately before/after 500) → yielded once.
3. Many aliases across pages → yielded once, complete provenance.
4. Distinct canonicals → each yielded exactly once.
5. Exact source/board filtering.
6. Stable pagination (1201 canonicals, 3 pages) — none skipped/duplicated.
7. Bounded memory (2000 canonicals, incremental).
8. CollectingRecordStore integration (base dedup + buffered merge-before-yield).
9. Reconciliation safety (miss_count incremented at most once).

**Defect reproduction check:** reverting `findBySourceBoard()` to the pre-round-7
implementation makes tests 1, 2, 6, 8, 9 fail; the fix passes all 39.

### `tests/mission12-sql-pgmem.test.ts` — canonical-ID view (round 7, +4 tests, 1 updated)
Real pg-mem SQL execution:
- DDL count updated 18 → 19 (the `CREATE VIEW` executes cleanly).
- Creates the view (queryable after DDL).
- Collapses multiple link rows for the same canonical to one tuple.
- Paginates the view by `job_id` with no duplicates/omissions across pages.
- Scopes the view exactly by `source_id` and `board`.

**Honest limitation:** pg-mem execution tests, NOT live PostgreSQL/Supabase.
pg-mem does not implement `information_schema.views` (probed directly) or
plpgsql function bodies (documented in prior rounds).

## Round-5 / Round-6 regression

- `mission12-collecting-store.test.ts` (7 direct tests) — all pass.
- `mission12-collecting-store-stream.test.ts` (5 stream tests) — all pass.

## Tooling results (full logs in `logs/`)

| Tool | Exit | Notes |
|------|------|-------|
| `tsc --noEmit` | 0 | clean |
| `vitest run` (full) | 0 | 823 passed / 72 files |
| `vitest run` (Mission012 store/worker/pipeline/collecting-store/sql) | 0 | 128 passed / 6 files |
| `vitest run` (Mission006 + Mission007 + match) | 0 | 377 passed / 12 files |
| `vitest run tests/mission12-benchmark.test.ts` | 0 | 100k records, ~28k rec/s (synthetic) |
| `eslint .` | 0 | 0 errors, 2 pre-existing warnings (`_record` unused in `pipeline.ts`) |
| `next build` | 0 | clean |
