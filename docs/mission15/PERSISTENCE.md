# Mission015 — Persistence Boundary

## JobRepository interface

The `JobRepository` (`persistence-boundary.ts`) is the single
persistence boundary. All persistence flows through this interface:

- `upsertJob(record)` — persist/update a canonical record
- `getByDedupeKey(key)` — fetch by dedupe key
- `getByInternalId(id)` — fetch by internal id
- `appendTransition(id, transition)` — append a lifecycle transition (idempotent)
- `saveCheckpoint(checkpoint)` / `getCheckpoint(scope)` — durable cursor state
- `addDeadLetter(entry)` / `listDeadLetters(filter)` / `resolveDeadLetter(id)`
- `countByStatus()` / `countJobs()` — metrics

## InMemoryJobRepository (test double)

A deterministic, bounded (`maxJobs`) in-memory implementation for unit
and integration testing. **NOT a production store.** It is explicitly a
test double with a documented capacity bound.

## Production persistence status: BLOCKED

The existing 40-migration Supabase schema provides the Mission007-era
`jobs` table and Mission012 ingestion tables, but does NOT provide the
schema capabilities the Mission015 canonical model requires:

- `lifecycle_status` column with the Mission015 vocabulary
- `provenance` table with per-source withdrawal flags
- `checkpoints` table for durable cursor state
- `dead_letter` table for quarantined events

The proposed Mission012 migration
(`docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`)
defines SOME of these, but it is NOT APPLIED (it lives outside
`supabase/migrations/`, and the 40-vs-50 migration discrepancy is
unresolved). Per mission constraints:

- No new migration was created or applied.
- The hosted/local database schema was not modified.

**Production persistence is BLOCKED pending DB governance.** A
Supabase-backed `JobRepository` implementation requires a governed
migration that adds the missing schema capabilities, followed by
deployment review.

## No fake in-memory production fallback

The `InMemoryJobRepository` is used ONLY for tests and benchmarks. It
is never wired as a production fallback. Production deployment requires
the governed migration and a Supabase-backed implementation.
