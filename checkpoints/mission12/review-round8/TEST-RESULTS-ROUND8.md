# Mission012 Review Round 8 — Test Results

**Execution date:** 2026-12-06 (UTC)
**Environment:** isolated in-process (no hosted DB, no network egress to Supabase)

## Summary

| Suite | Tests | Result |
|-------|-------|--------|
| **Full vitest suite** | **836** | **all passed** (72 files) |
| `mission12-store.test.ts` | 48 | all passed (39 prior + 9 round-8) |
| `mission12-sql-pgmem.test.ts` | 47 | all passed (39 prior + 4 round-8 keyset SQL + 4 round-7 view) |
| `mission12-collecting-store.test.ts` | 7 | all passed (round-5 regression) |
| `mission12-collecting-store-stream.test.ts` | 5 | all passed (round-6 regression) |
| `mission12-worker.test.ts` | 17 | all passed |
| `mission12-pipeline-integration.test.ts` | 17 | all passed |
| **Mission012 store/worker/pipeline/collecting-store/sql** | **141** | **all passed** (6 files) |
| **Mission006 + Mission007 + match** | **377** | **all passed** (12 files) |

## Round-8 new / updated tests

### `tests/mission12-store.test.ts` — keyset pagination under concurrent changes (round 8, +9 tests)
Mock Supabase tests exercising the actual page-query behavior (`.gt()` cursor):

1. Insert before cursor → deferred, no repeat/skip.
2. Insert after cursor → included in current crawl (policy).
3. Delete before cursor → no later canonical skipped.
4. Delete after cursor → no other canonical repeats.
5. Page boundary (1001 canonicals, straddling alias, 3 pages).
6. Exact source/board filtering.
7. Bounded memory (2000 canonicals, 4 pages + 1 terminating probe).
8. Round-6 compatibility (buffered provenance merged before yield).
9. Reconciliation safety (no canonical reconciled twice with mid-crawl insert).

**Defect reproduction check:** reverting `findBySourceBoard()` to the round-7
offset implementation (`.range(offset, …)`) makes tests 1, 3, 9 fail; the
keyset implementation passes all 48 store tests.

**Mock changes:** added `gt` filter support; fixed `then` to apply `.limit()`
only when `.limit()` is explicitly called (PostgREST returns all matching rows
otherwise).

### `tests/mission12-sql-pgmem.test.ts` — keyset pagination semantics (round 8, +4 tests)
Real pg-mem SQL execution of the keyset pattern
(`WHERE source_id=$1 AND board=$2 AND job_id > $cursor ORDER BY job_id LIMIT 500`):

- Pages by `job_id > cursor` with no duplicates/omissions.
- Insert before cursor → deferred.
- Insert after cursor → included (policy).
- Deletes before/after cursor → no skip/repeat.

**Honest limitation:** pg-mem execution tests, NOT live PostgreSQL/Supabase.
pg-mem does not implement plpgsql function bodies or `information_schema.views`.

### Round-5 / Round-6 / Round-7 regression
- `mission12-collecting-store.test.ts` (7 direct tests) — all pass.
- `mission12-collecting-store-stream.test.ts` (5 stream tests) — all pass.
- Round-7 canonical-uniqueness block (9 tests) — all pass.

## Tooling results (full logs in `logs/`)

| Tool | Exit | Notes |
|------|------|-------|
| `tsc --noEmit` | 0 | clean |
| `vitest run` (full) | 0 | 836 passed / 72 files |
| `vitest run` (Mission012 store/worker/pipeline/collecting-store/sql) | 0 | 141 passed / 6 files |
| `vitest run` (Mission006 + Mission007 + match) | 0 | 377 passed / 12 files |
| `vitest run tests/mission12-benchmark.test.ts` | 0 | 100k records, ~28k rec/s (synthetic) |
| `eslint .` | 0 | 0 errors, 2 pre-existing warnings (`_record` unused in `pipeline.ts`) |
| `next build` | 0 | clean |
