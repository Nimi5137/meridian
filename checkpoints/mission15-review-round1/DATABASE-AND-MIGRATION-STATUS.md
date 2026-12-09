# Mission015 — Database and Migration Status

**Review Round 1 — 2026-12-07**

## Production persistence status: BLOCKED

Mission015's canonical model requires schema capabilities that the existing
40-migration schema does NOT provide:

- A `lifecycle_status` column with the Mission015 vocabulary
  (DISCOVERED/ACTIVE/UPDATED/UNCHANGED/EXPIRED/REMOVED/REINSTATED/REJECTED_INVALID).
- A `provenance` table with per-source withdrawal flags.
- A `checkpoints` table for durable cursor state.
- A `dead_letter` table for quarantined events.

## Migration boundary

The migration discrepancy remains **unresolved** and is NOT reconciled:

| | Count | Digest |
|---|-------|--------|
| Historical approved baseline | 50 | `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d281777777c01c8d75d5` |
| Current workspace | 40 | `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d` |

**Verified:** The 40-file inventory and digest remain unchanged. No
migration was created, applied, repaired, marked, or reconciled during
Mission015.

## What exists

- `supabase/migrations/` — 40 existing migration files (unchanged).
- `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`
  — pre-existing proposed migration, NOT applied (lives outside
  `supabase/migrations/`), untouched.

## What does NOT exist

- No Mission015 migration created.
- No `SupabaseJobRepository` implementation (only `InMemoryJobRepository`
  test double).
- No hosted database schema changes.
- No `supabase db push`.
- No production data modifications.

## Persistence boundary design

The `JobRepository` interface (`persistence-boundary.ts`) is designed so
a `SupabaseJobRepository` can be added later without changing the
orchestrator or adapters. The interface defines:

- `upsertJob`, `getByDedupeKey`, `getByInternalId`
- `appendTransition` (idempotent)
- `saveCheckpoint`, `getCheckpoint`
- `addDeadLetter`, `listDeadLetters`, `resolveDeadLetter`
- `countByStatus`, `countJobs`

The `InMemoryJobRepository` implements this interface for tests and
benchmarks. It is **NOT a production store** — it is a test double with
bounded capacity (`maxJobs`).

## Required for production persistence

1. Reconcile the 40-vs-50 migration discrepancy.
2. Obtain schema change approval for a migration adding the missing
   capabilities.
3. Implement `SupabaseJobRepository` against the governed schema.
4. Wire the `IngestionOrchestrator` to the Supabase-backed repository.
5. Backup/rollback plan for the migration.

None of these were done in Mission015. Production persistence remains
blocked pending separate governance approval.
