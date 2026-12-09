# Mission012 Review Round 3 — Correction Summary

**Execution date:** 2026-12-06 (UTC)
**Baseline:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`

Round 3 resolves the 12 correctness defects identified by the independent review
after round 2. **No acceptance is claimed.** The proposed migration is **NOT
applied** and remains under `docs/mission12/proposed-migrations/`.

## Item-by-item resolution

### Item 1 — JSONB `->>` casts / boolean coalesce (SQL) — DONE
All 12 `(rec->>'x'::type)` / `(link->>'x'::type)` casts are parenthesized so the
`::` binds to the extracted text value, not the JSON path. The enrichment boolean
expression `coalesce(rec->'enrichment'->>'degraded', false)::boolean` was fixed to
`coalesce((rec->'enrichment'->>'degraded')::boolean, false)`.
**Verified:** extracted-cast execution tests in `tests/mission12-sql-pgmem.test.ts`
(real pg-mem execution against JSONB fixture data) + the migration contains no
unparenthesized `->>'x'::` pattern (structural assertion).

### Item 2 — Persistent row mapping matches actual schema — DONE
`SupabaseRecordStore.rowToRecord` now maps the **real** `jobs` schema:
`source_id` ← `row.source`, `source_job_id` ← `row.source_id`,
`original_url` ← `row.listing_url`. Previously `source`/`source_id` were swapped.
Added `rowToSourceLink`, `loadRecord`, `loadRecordFromRow`. `attachProvenance`
reconstructs `original_url` from the record's own provenance link.
**Verified:** round-trip + swap-detection tests in `tests/mission12-store.test.ts`
(22 tests) — a record persisted through `toJobRow` and read back via
`getByCanonicalUrl` yields correct source/source-job/original-url.

### Item 3 — canonical_url persistence + lookup agree — DONE
Foundation `jobs` has **no** `canonical_url` column. The proposed migration adds
`ADD COLUMN IF NOT EXISTS "canonical_url" text`, includes it in the upsert insert
list and the `on conflict (source, source_id) do update` set list.
`toJobRow` writes `canonical_url: record.canonical_url || null`. `getByCanonicalUrl`
reads it. A stale comment claiming `canonical_url` pre-exists was corrected.
**Verified:** DDL execution test (column exists after apply), idempotent upsert on
`(source, source_id)` preserves `canonical_url`, and store round-trip test confirms
`canonical_url` persisted + read back.

### Item 4 — Cross-source merged records pass validation without weakening authorization — DONE
The validation logic in `commit_ingestion_records` was rewritten. A merged record
keeps its canonical identity from the original source while the currently claimed
source is represented by an additional provenance link. Validation now requires:
1. a valid canonical identity (`source_id`, `source_job_id`, title, employer, ...);
2. provenance containing a valid representation for the **claimed** source+board
   (the authorization check — a record from another canonical source is accepted
   **only** when it legitimately carries provenance for the claimed source+board);
3. every provenance entry independently validated structurally.
A record with no claimed-source provenance (or forged/invalid provenance) is
rejected, so provenance cannot be used to bypass source/board authorization.
**Verified:** structural assertions (each check present, authorization runs before
structural loop) + a faithful JS simulation of the SQL control flow in
`tests/mission12-sql-pgmem.test.ts` covering: legitimate merge accepted, forged
provenance rejected, wrong-board-prefix rejected, malformed provenance rejected,
malformed canonical URL rejected.

### Item 5 — country lookup targets `location_country` — DONE
`SupabaseRecordStore.findCandidates` now queries `.eq('location_country', query.country)`
instead of the location text column.
**Verified:** test proves a job whose `location` text is `'DE'` but whose
`location_country` is null is **not** returned for a `country='DE'` query.

### Item 6 — worker commits batches ≤100 with safe partial-failure handling — DONE
`runMission12Ingestion` commits `collecting.clear()` in ≤100-record lease-fenced
`commit_ingestion_records` batches (same task id + lease token). A failed batch
stops further commits (fail-stop) and fails the task; previously committed batches
remain safe under retry via idempotent upserts. Completion requires
`summary.rejected === 0 && committed === records.length`. Empty batches are handled
naturally (the loop does not run).
**Verified:** `tests/mission12-worker.test.ts` — 250 records committed in multiple
≤100 batches; second-batch failure stops further commits (first 100 persisted,
task fails); retry commits remainder idempotently (no duplicates); empty batch
issues no commit RPC.

### Item 7 — source-board reconciliation genuinely bounded — DONE
`RecordStore.findBySourceBoard` returns `AsyncIterable<JobRecord>`.
`SupabaseRecordStore.findBySourceBoard` is an `async *` generator yielding
record-by-record. `reconcileCrawl` consumes it with `for await` (never holds the
whole board in memory). `InMemoryRecordStore.findBySourceBoard` iterates a
**snapshot** `[...this.byKey.values()]` (fixed an infinite-loop where upserts
re-inserted keys during iteration). `CollectingRecordStore` forwards the iterable.
**Verified:** `tests/mission12-pipeline-integration.test.ts` — generator yields one
record at a time; only matching source+board records; 150-record board reconciled
with bounded memory; upsert-during-iteration does not cause infinite loop (exactly
2 iterations over 2 records).

### Item 8 — SQL execution validation — DONE (with documented limitation)
Real pg-mem PostgreSQL execution tests: `tests/mission12-sql-pgmem.test.ts` (27 tests).
Splits the migration into statements, executes all **18 DDL** statements against a
fixture matching the real base tables, validates schema contract (unique/FK/check
constraints), extracts every JSONB cast and runs it against JSONB fixture data,
validates the enrichment bool expression, tests all three upsert conflict targets,
tests the cross-source authorization subquery pattern, and runs the
`source_ingestion_event` insert + rollup updates.
**Honest limitation:** pg-mem cannot execute **2 plpgsql functions** and **4
GRANT/REVOKE** statements (no plpgsql interpreter, no grant syntax). These are
validated structurally in `mission12-rpc.test.ts` + the JS simulation. plpgsql
function-body **end-to-end execution is BLOCKED** — this is stated explicitly, not
claimed. No regex-only claim of SQL executability is made. See
`SQL-EXECUTION-STATUS.md`.

### Items 9–12 — test coverage, doc dates, baselines, evidence — DONE
- **Item 9 (tests cover all defects):** round-3 added/updated tests for items 1–8
  (see TEST-RESULTS-ROUND3.md). Full suite 770 tests green.
- **Item 10 (docs/dates/manifests/evidence consistent):** dates corrected —
  baseline commit date vs correction-round execution date (2026-12-06) vs
  evidence-package generation date are distinguished. No invented timestamps.
- **Item 11 (protected baselines unchanged):** `match.ts` SHA-256 and the
  migrations digest verified unchanged (see baseline/baseline-verification.txt).
- **Item 12 (evidence package):** this package at `checkpoints/mission12/review-round3/`.

## Constraints respected

- Proposed migration NOT applied; remains under `docs/mission12/proposed-migrations/`.
- No files under `supabase/migrations/` modified/added/removed/reordered.
- No hosted Supabase connection/modification; no `supabase db push`/repair/marking.
- No Stripe/billing/auth/deployment/production config modified.
- No deploy/publish/merge/push.
- Mission011/009/010/014 not started.
- Mission006/007 behavior preserved; `match.ts` untouched.
- No destructive Git; no untracked files discarded.
- SQL validation via isolated in-process PostgreSQL (pg-mem) only; no hosted DB.

## Unresolved blockers

- **plpgsql function-body execution is BLOCKED** in this environment (no local
  PostgreSQL, no plpgsql interpreter in pg-mem). The migration's DDL and standalone
  SQL are validated by real execution; plpgsql function bodies are validated by
  extracted SQL fragments + structural + JS-simulation, **not** end-to-end. A
  real PostgreSQL execution environment would be needed to close this fully.
- No hosted Supabase or local PostgreSQL server is available to run the migration
  end-to-end against a live database.
