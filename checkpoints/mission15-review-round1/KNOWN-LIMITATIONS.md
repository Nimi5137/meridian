# Mission015 — Known Limitations

**Review Round 1 — 2026-12-07**

## 1. Production persistence blocked

The `InMemoryJobRepository` is a test double, NOT a production store.
Production persistence requires a governed DB migration that adds
`lifecycle_status`, `provenance`, `checkpoints`, and `dead_letter`
capabilities. The 40-vs-50 migration discrepancy is unresolved. No
migration was created or applied.

## 2. 10M benchmark blocked by sandbox memory

The 10M benchmark could not complete in this sandbox. An 8GB heap
allocation (`--max-old-space-size=8192`) was killed by the sandbox memory
limit (exit 137). The in-memory test double does not scale to 10M records
in this environment. Production would use paginated, Supabase-backed
persistence that streams records and avoids loading all data into memory.
This is a sandbox constraint, not a pipeline design flaw.

## 3. Synthetic benchmark data

All benchmark results are from synthetic in-memory data against the
`InMemoryJobRepository` test double. They measure algorithmic scaling,
dedup behavior, and resource growth — NOT production throughput. Production
throughput depends on the Supabase-backed repository, network latency, and
real provider response times.

## 4. 1M benchmark duplicate rate saturation

The 1M benchmark's 58.2% duplicate rate is an artifact of the synthetic
key space (518,400) being saturated at 1M records. Most records collide
on a repeating key. A real provider with diverse listings would have a
lower duplicate rate. This is a generator limitation, not a pipeline bug.

## 5. All provider permissions UNKNOWN

All ten permission dimensions are UNKNOWN (fail closed) for all providers.
No provider may be activated until all dimensions are verified with
evidence. No real provider adapters are implemented (fixture adapter only).

## 6. No real provider integration

The `JobDataAdapter` contract is designed and tested via the
`FixtureAdapter` test double. No real provider adapters (Adzuna, RemoteOK,
etc.) are implemented. No external provider APIs were called. No real
credentials were used.

## 7. No median/p95 freshness metrics

Only average freshness (`avgAgeDays`, `avgVerificationAgeDays`) is
implemented. Median and p95 freshness are NOT implemented and are NOT
claimed. If those measurements are needed, they must be implemented
separately.

## 8. Migration discrepancy unresolved

The 40-vs-50 migration count discrepancy remains unresolved. It is
documented but NOT reconciled, per mission constraints. The 40-file
inventory and digest are verified unchanged.

## 9. Dependency vulnerabilities (dev-only, not fixed)

Two transitive dev-only vulnerabilities exist (`cross-spawn` critical,
`minimatch` low). They do not affect shipped production code. They were
NOT auto-fixed per constraints (would require upgrading unrelated
dependencies). See `DEPENDENCY-AUDIT.md` for full details.

## 10. No deployment, push, or merge

Mission015 was NOT deployed, NOT pushed, NOT merged. The branch
`arena/260b01b3-meridian` has an open PR but no deployment. No production
data was modified.
