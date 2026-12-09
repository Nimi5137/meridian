# Mission012 Review Round 4 — SQL Execution Status

**Execution date:** 2026-12-06 (UTC)

This document reports, honestly, how the proposed migration's SQL was validated.
It distinguishes **execution** from **structural validation** and states explicit
limitations. No claim of full SQL executability is made.

## What was executed (real PostgreSQL engine)

**Engine:** pg-mem 3.0.14 — an in-process PostgreSQL implementation, run inside the
project (devDependency `pg-mem@^3.0.14`). It parses and executes real PostgreSQL
SQL: DDL, DML, JSONB, casts, upserts, conflict targets, indexed selects.

**Migration:** `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`

The migration splits into **24 statements**:
- **18 DDL statements** — **executed cleanly** in pg-mem against a fixture schema
  matching the real base tables.
- **6 statements NOT executed** in pg-mem (see limitation below).

**Executed and verified:**
1. All 18 DDL statements apply cleanly (tables, columns, constraints, indexes).
2. Resulting schema contract: unique `(source, source_id)` on `jobs`;
   unique `(source_id, source_job_id)` + FK on `job_source_links`;
   unique `(job_id, content_hash)` on `job_enrichments`; check constraint on
   `source_ingestion_events`.
3. Every extracted `(rec...->>'x')::type` / `(link->>'x')::type` cast executes
   against JSONB fixture data and yields the correct value/type.
4. The enrichment boolean expression casts text→boolean.
5. All three upsert conflict targets execute and are idempotent.
6. **Item 1:** the enrichment INSERT executes for a valid enrichment object; a
   NULL `content_hash` violates the `NOT NULL` constraint (demonstrating the bug
   the fix prevents).

## What was NOT executed (limitations)

**pg-mem limitations (NOT migration defects):**

1. **plpgsql function bodies (2 statements).** pg-mem has **no plpgsql
   interpreter**. The `commit_ingestion_records` and
   `record_source_ingestion_event` function bodies are **NOT executed
   end-to-end**. The item-1 enrichment guard lives inside `commit_ingestion_records`.
   - **Mitigation:** the guard's SQL semantics are validated by real execution of
     the underlying pieces (the enrichment INSERT + the NOT NULL constraint),
     structural assertions that the migration contains each guard, and a faithful
     JS simulation of the SQL control flow for all five required cases.
2. **`jsonb_typeof` (standard PostgreSQL function).** pg-mem does NOT implement
   `jsonb_typeof` and cannot resolve it even when registered. The item-1 fix relies
   on `jsonb_typeof`; its SQL semantics are validated by a faithful JS simulation
   + structural assertion. The real INSERT and NOT NULL constraint are executed.
3. **GRANT / REVOKE (4 statements).** pg-mem does not implement grant syntax.
   Validated **structurally only**.
4. **`jsonb_array_elements` (set-returning).** pg-mem does not implement this
   standard PostgreSQL function. The cross-source authorization subquery that uses
   it is validated structurally + via a faithful JS simulation.
5. **`left(text,int)`.** pg-mem cannot register `left` (reserved keyword). Its use
   is validated structurally + the surrounding rollup SQL is executed with the
   value supplied directly.

## What was NOT available / NOT run

- **Isolated disposable local PostgreSQL server:** NOT available in this sandbox
  (no `postgres` binary). pg-mem was used as the isolated execution engine.
- **Live hosted Supabase:** NOT authorized, NOT run (prohibited by constraints).
- **`supabase db push` / repair / marking:** NOT run (prohibited).

## Honest classification

| Method | Used? | Scope |
|--------|-------|-------|
| Real SQL execution against in-process PostgreSQL (pg-mem) | **YES** | 18 DDL + standalone SQL fragments (casts, upserts, event SQL, rollups, enrichment INSERT, NOT NULL) |
| Structural validation (regex / text assertions) | **YES (supplementary)** | function-body guards, grant/revoke, subquery pattern — **never used alone to claim SQL executability** |
| JS simulation of SQL semantics | **YES (supplementary)** | enrichment null-handling control flow, cross-source validation (since plpgsql/jsonb_typeof/jsonb_array_elements cannot run in pg-mem) |
| Isolated local PostgreSQL server | NO | not available |
| Live hosted Supabase | NO | not authorized |

## Conclusion

The proposed migration's **DDL and standalone SQL are genuinely executable** in an
isolated in-process PostgreSQL engine. **plpgsql function-body end-to-end
execution is BLOCKED** in this environment and is **not claimed**. The item-1
enrichment guard is validated by real execution of its underlying SQL pieces
(INSERT + NOT NULL) plus structural + JS-simulation of the control flow, with the
`jsonb_typeof` limitation documented explicitly. Closing the plpgsql gap fully
requires a real PostgreSQL execution environment (local server or an authorized
isolated instance), which is not available here.
