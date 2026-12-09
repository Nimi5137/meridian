# Mission012 — Review Round 7 (Correction Round: Global Canonical Uniqueness in Paginated Source-Board Streams)

**Correction-round execution date:** 2026-12-06 (UTC)
**Baseline commit:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`
**Status:** Correction round 7 complete. **NOT accepted.** No deploy / publish / merge / push performed.

This package is the evidence artifact for the **seventh independent-review
correction round** of Mission012. It fixes a pagination defect in the production
`SupabaseRecordStore.findBySourceBoard()` found after round 6. The proposed
migration is **NOT applied** and remains under `docs/mission12/proposed-migrations/`.

## What round 7 fixes

| # | Issue | Fix |
|---|--------|-----|
| 1 | The production `findBySourceBoard()` deduplicated `job_id` only **within each 500-link page**; the same canonical job could be yielded once per page when its `job_source_links` rows fell on different pages | Added a database-level `job_source_board_canonical` VIEW (`SELECT DISTINCT source_id, board, job_id`); `findBySourceBoard()` now pages this view ordered by the unique canonical `job_id`, so each canonical job is yielded **at most once across the whole board** with no application-side `seenJobIds` Set |

## Verification status (honest)

- **tsc --noEmit:** exit 0
- **eslint .:** exit 0 (0 errors; 2 pre-existing warnings)
- **vitest (full):** 72 files, **823 tests passed**
- **vitest (Mission012 store/worker/pipeline/collecting-store/sql):** 6 files, **128 tests passed**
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
| `CORRECTION-ROUND7-REPORT.md` | Defect, fix, tests, limitations |
| `TEST-RESULTS-ROUND7.md` | Test execution results |
| `baseline/baseline-verification.txt` | Protected-baseline verification |
| `logs/` | tsc, vitest-full, vitest-mission12, vitest-mission006-007, vitest-benchmark, eslint, next-build |
| `migration-sql/` | The proposed migration (round-7 edits: canonical view) |
| `source-snapshots/` | Changed-file snapshots (`store-supabase.ts`, `pipeline.ts`, `worker.ts`, `dedupe.ts`) |
| `tests/` | Round-7 test files (incl. updated `mission12-store.test.ts`, `mission12-sql-pgmem.test.ts`) |
| `MANIFEST.sha256` | SHA-256 manifest of all package files |

See `CORRECTION-ROUND7-REPORT.md` for the full per-item detail.
