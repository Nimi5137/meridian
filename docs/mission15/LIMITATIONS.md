# Mission015 — Known Limitations

## Production persistence: BLOCKED

The Mission015 canonical model requires schema capabilities not present
in the existing 40-migration Supabase schema:

- `lifecycle_status` column with the Mission015 vocabulary
  (DISCOVERED/ACTIVE/UPDATED/UNCHANGED/EXPIRED/REMOVED/REINSTATED/
  REJECTED_INVALID)
- `provenance` table with per-source withdrawal flags
- `checkpoints` table for durable cursor state
- `dead_letter` table for quarantined events

The proposed Mission012 migration defines some of these but is NOT
APPLIED. No new migration was created or applied. Production persistence
requires a governed migration and a Supabase-backed `JobRepository`
implementation. See `PERSISTENCE.md`.

## Migration discrepancy (unresolved)

The workspace has 40 migrations (digest
`f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`)
while the historical baseline records 50 migrations (digest
`666b7a52aabc62a4aafab3d5c52b90acb42190a356387d28177777c01c8d75d5`).
This discrepancy is **unresolved** and was NOT reconciled by modifying
files. No migration work was performed.

## Mission012 integration boundary

Mission015 reuses Mission012's `NormalizedListing`, dedupe primitives,
and normalizer inputs, but does NOT modify Mission012's adapters,
worker, or contracts (Phase 3 protection). The Mission015 lifecycle
vocabulary is distinct from Mission012's `JobStatus`; a mapping layer
would be needed for full integration. Mission012 Phase 3 is NOT
accepted; corrective Round 2 is outstanding.

## 10M benchmark not completed

The 10M synthetic benchmark was attempted but killed by the sandbox
memory limit. The in-memory test double does not scale to 10M within
the sandbox. Production would use a paginated Supabase-backed
repository. See `BENCHMARKS.md`.

## In-memory test double

`InMemoryJobRepository` is a test double with a bounded capacity. It is
NOT a production store and is never wired as a production fallback.

## Provider facts unverified

Provider permission profiles in the registry are based on documented
license/contract terms where available. Where provider terms could not
be verified from fetchable sources (provider doc hosts were not
reachable from the sandbox), dimensions are marked UNKNOWN and fail
closed. See `SOURCE-INDEX.md`.

## Cost model

The cost model is extensible but no pricing was invented. Components
that are not configured are reported as unknown (null), not zero.

## Dependency vulnerabilities

`npm audit` reports 2 vulnerabilities (1 low, 1 critical), both
transitive dev-only (cross-spawn; minimatch via typescript-eslint). Not
production runtime. Not auto-fixed per constraints.
