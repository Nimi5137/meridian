# Mission015 Review Round 2 — Known Limitations

**Date:** 2026-12-07

## Architectural Limitations

### 1. Production Persistence NOT Implemented
The `InMemoryJobRepository` is a test double with bounded capacity. Production
persistence requires a governed migration that adds:
- `lifecycle_status` column with Mission015 vocabulary
- `provenance` table with per-source withdrawal flags
- `checkpoints` table for durable cursor state
- `dead_letter` table for quarantined events

The existing 40-migration schema does NOT provide these capabilities. Per mission
constraints, no migration was created or applied.

### 2. No Real Provider Connectivity
All adapters are mock/test implementations. No real provider APIs were called.
The adapter contract defines the interface; actual adapter implementations for
real providers are future work.

### 3. Search Layer is In-Memory
The `searchRecords` function operates on in-memory records. In production, the
search layer would push filters down to the database (Postgres full-text + GIN
indexes). The query semantics are identical; only the execution engine differs.

### 4. No Production Throughput Claims
All benchmark numbers are from the in-memory pipeline against the test double.
They do NOT represent production throughput (which depends on Supabase, network,
and real provider latency).

## Data Limitations

### 5. Synthetic Benchmark Data
All benchmark data is synthetic and generated with a seeded PRNG (mulberry32,
seed 42). The data distributions are explicit and reproducible but do not
represent real job market data.

### 6. 10M Scale Benchmark Not Run
The 10M-scale benchmark was not attempted in Round 2 (prior OOM with 8GB heap).
The 1M scale benchmark passes with the capacity invariant. 10M scale may remain
blocked due to memory constraints.

### 7. Cost Model Pricing Unknown
The cost estimation framework is fully implemented, but no real provider pricing
is configured. All cost components return `null` (unknown) until pricing is
configured. The framework correctly handles unknown pricing (makes totals null
for used components, ignores unused components).

## Governance Limitations

### 8. 40-vs-50 Migration Discrepancy Unresolved
The repository has 40 migration files (digest verified unchanged). A historical
baseline references 50 migrations (digest `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d281777777c01c8d75d5`).
This discrepancy is NOT resolved per mission constraints. It is documented but
not reconciled.

### 9. Dev-Only Dependency Vulnerabilities
`npm audit` reports 2 vulnerabilities (1 critical: cross-spawn, 1 low: minimatch),
both in devDependencies (transitive via eslint). They are not reachable in
production runtime. See DEPENDENCY-AUDIT.md.

### 10. Git Tracking Incomplete
All work is on branch `arena/260b01b3-meridian` but files are untracked in Git.
Changes are persisted on disk but not committed or pushed (per constraints).

## Test Limitations

### 11. ESLint Warnings
ESLint passes with exit code 0 but has cosmetic warnings for unused `_`-prefixed
parameters in mock adapter implementations (intentional for interface compliance).

### 12. Permission Enforcement is Boundary-Level
Permission checks are wired into execution boundaries (orchestrator guardrail,
search filter, dedicated check functions). However, the actual operation
implementations (e.g., AI enrichment pipeline, redistribution endpoint) are not
implemented. The check functions define the guardrail that future integration
must use. This is documented, not invented.

## Not Claimed

- No production persistence exists.
- No real provider connectivity.
- No millions of live jobs.
- No production readiness.
- No Mission015 acceptance (this is corrective engineering, not acceptance).
- No Mission016 was started.
