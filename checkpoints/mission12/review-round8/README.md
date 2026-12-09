# Mission012 — Review Round 8 (Correction Round: True Keyset Pagination Under Concurrent Changes)

**Correction-round execution date:** 2026-12-06 (UTC)
**Baseline commit:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`
**Status:** Correction round 8 complete. **NOT accepted.** No deploy / publish / merge / push performed.

This package is the evidence artifact for the **eighth independent-review
correction round** of Mission012. It replaces OFFSET/RANGE pagination in
`SupabaseRecordStore.findBySourceBoard()` with **true keyset pagination** on the
unique canonical `job_id`, making the crawl stable under concurrent
inserts/deletes. The proposed migration is **NOT applied**.

## What round 8 fixes

| # | Issue | Fix |
|---|--------|-----|
| 1 | Round-7 used `.order('job_id').range(offset, offset + LINK_PAGE - 1)` — OFFSET pagination. A concurrent insert/delete before the current offset shifts subsequent rows, so a canonical could be yielded twice or skipped in one crawl | True keyset pagination: order by unique `job_id` ascending; every page after the first filters `job_id` **strictly greater than the last yielded id** (PostgREST `.gt()`), then `.limit(LINK_PAGE)`. The moving cursor is immune to offset shift |

## Verification status (honest)

- **tsc --noEmit:** exit 0
- **eslint .:** exit 0 (0 errors; 2 pre-existing warnings)
- **vitest (full):** 72 files, **836 tests passed**
- **vitest (Mission012 store/worker/pipeline/collecting-store/sql):** 6 files, **141 tests passed**
- **vitest (Mission006 + Mission007 + match):** 12 files, **377 tests passed**
- **next build:** exit 0
- **synthetic benchmark:** 100,000 records, ~28k rec/s (synthetic — not live ingestion)

## Protected baselines (unchanged)

- `src/lib/jobs/match.ts` SHA-256 `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`
- `supabase/migrations/*.sql` (40 files) digest `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`
- No files under `supabase/migrations/` modified/added/removed/reordered.

## Package contents

| Path | Description |
|------|-------------|
| `README.md` | This file |
| `CORRECTION-ROUND8-REPORT.md` | Defect, fix, cursor semantics, tests, limitations |
| `TEST-RESULTS-ROUND8.md` | Test execution results |
| `baseline/baseline-verification.txt` | Protected-baseline verification |
| `logs/` | tsc, vitest-full, vitest-mission12, vitest-mission006-007, vitest-benchmark, eslint, next-build |
| `migration-sql/` | The proposed migration (unchanged from round 7; canonical view) |
| `source-snapshots/` | Changed-file snapshots (`store-supabase.ts`, `pipeline.ts`, `worker.ts`, `dedupe.ts`, docs) |
| `tests/` | Round-8 test files (incl. updated `mission12-store.test.ts`, `mission12-sql-pgmem.test.ts`) |
| `MANIFEST.sha256` | SHA-256 manifest of all package files |

See `CORRECTION-ROUND8-REPORT.md` for the full per-item detail.
