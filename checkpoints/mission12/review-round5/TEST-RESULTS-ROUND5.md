# Mission012 Review Round 5 — Test Results

**Execution date:** 2026-12-06 (UTC)
**Environment:** isolated in-process (no hosted DB, no network egress to Supabase)

## Summary

| Suite | Tests | Result |
|-------|-------|--------|
| **Full vitest suite** | **805** | **all passed** (71 files) |
| `mission12-collecting-store.test.ts` (NEW) | 7 | all passed |
| `mission12-worker.test.ts` | 17 | all passed |
| `mission12-store.test.ts` | 30 | all passed |
| `mission12-pipeline-integration.test.ts` | 17 | all passed |
| **Mission012 worker/store/pipeline/dedup** | **71** | **all passed** (4 files) |
| **Mission006 + Mission007 + match** | **377** | **all passed** (12 files) |

## Round-5 new test file

### `tests/mission12-collecting-store.test.ts` (NEW — 7 tests, direct CollectingRecordStore)
Reproduces the round-4 canonical-buffer-replacement defect:

1. Different ingestion identity, same `dedupe_key` → `clear()` returns exactly one
   canonical record.
2. Replacement retains both source representations in provenance.
3. Same-ingestion-identity replacement still works.
4. Buffered + base-store same canonical identity → one candidate, merged provenance.
5. `findBySourceBoard()` yields no duplicate canonical records.
6. Two distinct vacancies (same employer, similar titles) are not collapsed.
7. After multiple replacements, every buffered index returns the current record.

**Defect reproduction check:** reverting `upsert()` to the round-4 version makes
tests 1, 2, and 7 fail; the fixed version passes all 7.

## Round-4 worker tests re-run

`tests/mission12-worker.test.ts` — same-crawl buffered dedup tests (round 4,
item 2) re-run: **17/17 pass**, confirming the round-5 fix does not regress
round-4 behavior.

## Tooling results (full logs in `logs/`)

| Tool | Exit | Notes |
|------|------|-------|
| `tsc --noEmit` | 0 | clean |
| `vitest run` (full) | 0 | 805 passed / 71 files |
| `vitest run` (Mission012 worker/store/pipeline/dedup) | 0 | 71 passed / 4 files |
| `vitest run` (Mission006 + Mission007 + match) | 0 | 377 passed / 12 files |
| `vitest run tests/mission12-benchmark.test.ts` | 0 | 100k records, ~28k rec/s |
| `eslint .` | 0 | 0 errors, 2 pre-existing warnings (`_record` unused in `pipeline.ts`) |
| `next build` | 0 | clean |

## Note on one fix iteration

An initial `let result` in the new `upsert()` tripped `prefer-const` (eslint
error, `next build` failure). Changed to `const result` (the value is mutated in
place, never reassigned). Re-verified: eslint exit 0, `next build` exit 0, full
suite 805/805.
