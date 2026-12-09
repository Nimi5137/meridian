# Mission012 — Review Round 4 (Correction Round)

**Correction-round execution date:** 2026-12-06 (UTC)
**Baseline commit:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`
**Status:** Correction round 4 complete. **NOT accepted.** No deploy / publish / merge / push performed.

This package is the evidence artifact for the **fourth independent-review
correction round** of Mission012 (Global Job Discovery & Enrichment). It
resolves five remaining issues found by review after round 3. The proposed
migration is **NOT applied**; it remains under `docs/mission12/proposed-migrations/`.

## What round 4 fixes

| # | Issue | Fix |
|---|--------|-----|
| 1 | JSON-null enrichment breaks the RPC | `if rec->'enrichment' is not null` → JSONB-null-aware guard: skip SQL NULL, skip JSONB `null`, require an object, require a content hash, raise on malformed/missing-hash before writes |
| 2 | Buffered writes invisible to later pipeline reads | `CollectingRecordStore` now indexes buffered records; `getBySourceJobId`/`getByCanonicalUrl`/`findCandidates`/`findBySourceBoard` see buffered records; same-crawl dedup works |
| 3 | Enrichment not read back from `job_enrichments` | `rowToRecord` no longer reads the non-existent `row.enrichment`; `loadEnrichment`/`loadEnrichmentsForRows` reconstruct enrichment from the side table, matched to the job's current content hash; batched (no N+1) in `findBySourceBoard` |
| 4 | Production enrichment not wired | `scripts/ingestion-worker.ts` wires the real server-side AI adapter (`aiForTask('extraction')`) when configured; explicitly logs "not wired" and persists jobs without enrichment when not |
| 5 | Baseline digest typo | `baseline-verification.txt` EXPECTED corrected to the exact computed migrations digest |

## Verification status (honest)

- **tsc --noEmit:** exit 0
- **vitest (full):** 70 files, **798 tests passed**
- **vitest (pg-mem SQL):** 1 file, **39 tests passed**
- **vitest (Mission006 + Mission007 + match):** 12 files, **377 tests passed**
- **eslint:** exit 0 (2 pre-existing warnings, non-blocking)
- **next build:** exit 0
- **synthetic benchmark:** 100,000 records, ~28k rec/s

## SQL execution classification (item 9 — reported honestly)

| Class | Applied? | Where |
|-------|----------|-------|
| Isolated in-process PostgreSQL execution (pg-mem) | **YES** | 18 DDL statements + extracted casts + upserts + enrichment INSERT + NOT NULL constraint + provenance subquery + event SQL |
| Isolated disposable local PostgreSQL server | **NOT available** | No local PostgreSQL binary in sandbox |
| Live-hosted Supabase execution | **NOT authorized / NOT run** | Prohibited by constraints |
| plpgsql function-body execution | **BLOCKED** | pg-mem has no plpgsql interpreter |

**Honest limitation:** the migration's **18 DDL statements** and all standalone SQL
fragments execute cleanly in pg-mem against a fixture schema matching the real
base tables. The **2 plpgsql functions** and **4 GRANT/REVOKE statements** cannot
execute in pg-mem. The enrichment null-handling guard (item 1) lives inside the
plpgsql function body, so it is validated by: real execution of the underlying
SQL semantics (`jsonb_typeof` semantics via JS simulation — pg-mem does not
implement `jsonb_typeof`; the INSERT + NOT NULL constraint executed directly),
structural assertions, and a faithful JS simulation of the SQL control flow.
**plpgsql function-body end-to-end execution is BLOCKED** and is **not claimed**.
See `SQL-EXECUTION-STATUS.md`.

## Protected baselines (item 6)

- `src/lib/jobs/match.ts` SHA-256 `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` — **unchanged**
- `supabase/migrations/*.sql` (40 files) digest `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` — **unchanged** (EXPECTED typo corrected)
- No files under `supabase/migrations/` modified/added/removed/reordered.

## Package contents

| Path | Description |
|------|-------------|
| `README.md` | This file |
| `CORRECTION-ROUND4-SUMMARY.md` | Per-item change summary |
| `TEST-RESULTS-ROUND4.md` | Test execution results |
| `SQL-EXECUTION-STATUS.md` | Honest SQL execution classification |
| `baseline/baseline-verification.txt` | Protected-baseline verification |
| `logs/` | tsc, vitest-full, vitest-sql-pgmem, vitest-mission006-007, vitest-benchmark, eslint, next-build logs |
| `migration-sql/` | The proposed migration (round-4 edits) |
| `source-snapshots/` | Current source snapshots for Mission012 |
| `tests/` | Round-4 test files (incl. new `mission12-ingestion-worker-wiring.test.ts`) |
| `MANIFEST.sha256` | SHA-256 manifest of all package files |

See `CORRECTION-ROUND4-SUMMARY.md` for the full per-item detail.
