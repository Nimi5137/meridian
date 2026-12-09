# Mission012 — Review Round 3 (Correction Round)

**Correction-round execution date:** 2026-12-06 (UTC)
**Baseline commit:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`
**Status:** Correction round 3 complete. **NOT accepted.** No deploy / publish / merge / push performed.

This package is the evidence artifact for the **third independent-review correction
round** of Mission012 (Global Job Discovery & Enrichment). It resolves 12
correctness defects found by review after round 2. The proposed migration is
**NOT applied**; it remains under `docs/mission12/proposed-migrations/`.

## What round 3 fixes

| # | Defect | Fix |
|---|--------|-----|
| 1 | JSONB `->>` casts not parenthesized; bool coalesce wrong | All 12 `->>'x'::` casts parenthesized; `coalesce((rec->'enrichment'->>'degraded')::boolean, false)` |
| 2 | Persistent row mapping swapped `source`/`source_id` | `rowToRecord` maps `source_id`←`row.source`, `source_job_id`←`row.source_id`, `original_url`←`listing_url` |
| 3 | `canonical_url` not in foundation `jobs` schema | Explicit `ADD COLUMN IF NOT EXISTS "canonical_url"` + insert + on-conflict update; `toJobRow` writes it |
| 4 | Cross-source dedup validation mis-handled merged records | Validation rewritten: canonical identity + claimed-source provenance authorization + per-entry structural checks |
| 5 | Country lookup targeted wrong field | `findCandidates` queries `location_country` |
| 6 | Worker committed unbounded batch | Commit loop chunks into ≤100-record lease-fenced batches, fail-stop |
| 7 | Source-board reconciliation unbounded | `findBySourceBoard` is a bounded `async *` generator; `reconcileCrawl` uses `for await` |
| 8 | SQL executability unverified | Real pg-mem PostgreSQL execution tests (`tests/mission12-sql-pgmem.test.ts`, 27 tests) |
| 9–12 | Test coverage gaps, doc dates, baselines, evidence | See summary + test results below |

## Verification status (honest)

- **tsc --noEmit:** exit 0
- **vitest (full):** 69 files, **770 tests passed**
- **vitest (pg-mem SQL):** 1 file, **27 tests passed**
- **eslint:** exit 0 (2 pre-existing warnings in `pipeline.ts`, non-blocking)
- **next build:** exit 0

## SQL execution classification (item 9 — reported honestly)

| Class | Applied? | Where |
|-------|----------|-------|
| Isolated in-process PostgreSQL execution (pg-mem) | **YES** | 18 DDL statements + extracted casts + upserts + provenance subquery + event SQL — `tests/mission12-sql-pgmem.test.ts` |
| Isolated disposable local PostgreSQL server | **NOT available** | No local PostgreSQL binary in sandbox |
| Live-hosted Supabase execution | **NOT authorized / NOT run** | Prohibited by constraints |
| plpgsql function-body execution | **BLOCKED** | pg-mem has no plpgsql interpreter |

**Honest limitation:** the migration's **18 DDL statements** and all standalone SQL
fragments execute cleanly in pg-mem against a fixture schema matching the real
base tables. The **2 plpgsql functions** and **4 GRANT/REVOKE statements** cannot
execute in pg-mem. Function bodies are validated via extracted SQL fragments
(casts, upsert conflict targets, event SQL) + structural assertions, **not** by
end-to-end plpgsql execution. This is a documented pg-mem limitation, not a
claim of full SQL executability. Regex-only validation is **not** used to claim
SQL executability.

## Protected baselines (item 11)

- `src/lib/jobs/match.ts` SHA-256 `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` — **unchanged**
- `supabase/migrations/*.sql` (40 files) digest `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` — **unchanged**
- No files under `supabase/migrations/` modified/added/removed/reordered.

## Package contents

| Path | Description |
|------|-------------|
| `README.md` | This file |
| `CORRECTION-ROUND3-SUMMARY.md` | Per-item change summary |
| `TEST-RESULTS-ROUND3.md` | Test execution results |
| `SQL-EXECUTION-STATUS.md` | Honest SQL execution classification |
| `baseline/baseline-verification.txt` | Protected-baseline verification |
| `logs/` | tsc, vitest-full, vitest-sql-pgmem, eslint, next-build logs |
| `migration-sql/` | The proposed migration (round-3 edits) |
| `source-snapshots/` | Current source snapshots for Mission012 |
| `tests/` | Round-3 test files (incl. new `mission12-sql-pgmem.test.ts`) |
| `MANIFEST.sha256` | SHA-256 manifest of all package files |

See `CORRECTION-ROUND3-SUMMARY.md` for the full per-item detail.
