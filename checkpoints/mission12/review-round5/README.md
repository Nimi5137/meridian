# Mission012 — Review Round 5 (Correction Round: Canonical Buffer Replacement & Deduplication)

**Correction-round execution date:** 2026-12-06 (UTC)
**Baseline commit:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`
**Status:** Correction round 5 complete. **NOT accepted.** No deploy / publish / merge / push performed.

This package is the evidence artifact for the **fifth independent-review
correction round** of Mission012. It fixes a remaining correctness defect in
`CollectingRecordStore` found after round 4. The proposed migration is
**NOT applied** and remains under `docs/mission12/proposed-migrations/`.

## What round 5 fixes

| # | Issue | Fix |
|---|--------|-----|
| 1 | Canonical buffer replacement defect | `upsert()` now removes any buffered entry with the same ingestion identity (`recordKey`) OR the same canonical identity (`dedupe_key`) from **both** the buffered array and every index, so no stale canonical record survives into `clear()` |
| 2 | Merged candidate results not deduped by canonical identity | `mergeCandidates()` and `findBySourceBoard()` now deduplicate by `dedupe_key` (canonical identity) as well as `recordKey`, preferring the buffered/most-recently-updated record and merging provenance |

## Verification status (honest)

- **tsc --noEmit:** exit 0
- **eslint .:** exit 0 (0 errors; 2 pre-existing warnings)
- **vitest (full):** 71 files, **805 tests passed**
- **vitest (Mission012 worker/store/pipeline/dedup):** 4 files, **71 tests passed**
- **vitest (Mission006 + Mission007 + match):** 12 files, **377 tests passed**
- **next build:** exit 0
- **synthetic benchmark:** 100,000 records, ~28k rec/s

## Protected baselines (unchanged)

- `src/lib/jobs/match.ts` SHA-256 `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`
- `supabase/migrations/*.sql` (40 files) digest `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`
- No files under `supabase/migrations/` modified/added/removed/reordered.

## Package contents

| Path | Description |
|------|-------------|
| `README.md` | This file |
| `CORRECTION-ROUND5-REPORT.md` | Defect, fix, tests, limitations |
| `TEST-RESULTS-ROUND5.md` | Test execution results |
| `baseline/baseline-verification.txt` | Protected-baseline verification |
| `logs/` | tsc, vitest-full, vitest-mission12-dedup, vitest-mission006-007, vitest-benchmark, eslint, next-build |
| `migration-sql/` | The proposed migration (unchanged this round) |
| `source-snapshots/` | Changed-file snapshots (`pipeline.ts`, `store-supabase.ts`, `worker.ts`, `dedupe.ts`) |
| `tests/` | Round-5 test files (incl. new `mission12-collecting-store.test.ts`) |
| `MANIFEST.sha256` | SHA-256 manifest of all package files |

See `CORRECTION-ROUND5-REPORT.md` for the full per-item detail.
