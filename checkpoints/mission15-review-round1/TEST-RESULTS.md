# Mission015 — Test Results

**Review Round 1 — 2026-12-07**

## Summary

| Suite | Files | Tests | Result |
|-------|-------|-------|--------|
| Full Vitest | 90 | 1,110 | ALL PASS |
| Mission015 | 14 | 190 | ALL PASS |
| Mission006+007 regression | 11 | 375 | ALL PASS |

## Mission015 test breakdown (14 files, 190 tests)

| Test file | Tests | Covers |
|-----------|-------|--------|
| mission15-permissions.test.ts | 9 | Ten dimensions, grant/profile, validation |
| mission15-guardrails.test.ts | 18 | Eligibility, deep-linking, presets, NAV restriction |
| mission15-provider-registry.test.ts | 12 | Registry, validation, capabilities |
| mission15-adapter-contract.test.ts | 8 | Adapter contract, cancel, retry |
| mission15-job-model.test.ts | 9 | Canonical record, completeness, quality |
| mission15-normalize.test.ts | 19 | Normalization, adversarial inputs |
| mission15-dedupe-layer.test.ts | 13 | Layered dedupe, merge with audit |
| mission15-dedupe-metrics.test.ts | 9 | Metric invariants (NEW in Round 1) |
| mission15-lifecycle.test.ts | 20 | Lifecycle state machine, transitions |
| mission15-persistence.test.ts | 13 | Repository, checkpoints, dead-letter |
| mission15-ingestion-boundary.test.ts | 15 | Validate→normalize→classify→dedupe→persist |
| mission15-orchestrator.test.ts | 12 | Guardrail gating, pagination, retry, cancellation |
| mission15-source-metrics.test.ts | 10 | Metrics, cost model, health summary |
| mission15-search-readiness.test.ts | 17 | Search eligibility, cursors, pagination |
| **Total** | **190** | |

Note: The fixture adapter (`mission15-fixture-adapter.ts`) is a helper,
not a test file.

## New tests added in Round 1

### Deep-linking permission tests (7 new in mission15-guardrails.test.ts)

1. UNKNOWN deep_linking blocks deep-linking (fail closed)
2. PROHIBITED deep_linking blocks deep-linking
3. ALLOWED deep_linking permits deep-linking when other permissions satisfied
4. application_facilitation does NOT automatically grant deep_linking
5. deep_linking ALLOWED does NOT automatically grant application_facilitation
6. permission revocation (PROHIBITED) blocks subsequent deep-linking
7. applyGuardrail returns BLOCKED for UNKNOWN deep_linking

### Dedupe metric invariant tests (9 new in mission15-dedupe-metrics.test.ts)

1. Unique canonical records never exceed mathematically possible key combinations
2. Duplicate count is never negative
3. Duplicate rate never exceeds 1
4. Duplicate rate = duplicate_count / raw_fetched
5. Raw counts reconcile with accepted, merged, skipped, rejected
6. Cross-provider duplicates NOT counted as independent canonical jobs
7. Re-running same dataset produces same canonical count (determinism)
8. Canonical key uses employer|title|country-city
9. Canonical key lowercases employer/location, collapses whitespace

### Source metrics correction tests (1 new in mission15-source-metrics.test.ts)

1. Merged records do NOT inflate the unique canonical count

## Validation commands and results

### TypeScript typecheck

```
Command: npx tsc --noEmit
Exit code: 0
Result: PASS
```

### ESLint

```
Command: npx eslint src/lib/jobs/mission15/ tests/mission15-*.test.ts tests/mission15-fixture-adapter.ts scripts/mission15-benchmark.ts
Exit code: 0
Result: PASS (0 errors, 3 cosmetic warnings — unused _ctx/_context test params)
```

### Full Vitest

```
Command: npx vitest run
Result: 90 files / 1,110 tests PASS
```

### Mission015 Vitest

```
Command: npx vitest run tests/mission15-*.test.ts
Result: 14 files / 190 tests PASS
```

### Mission006+007 regression

```
Command: npx vitest run tests/mission06-*.test.ts tests/mission07-*.test.ts
Result: 11 files / 375 tests PASS
```

### Production build

```
Command: npx next build
Exit code: 0
Result: PASS
```

### Protected hash (3x verification)

```
Command: sha256sum src/lib/jobs/match.ts  (run 3 times)
Result: f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5 (all 3 runs)
Result: EXACT MATCH (PASS)
```

### Migration inventory

```
Command: ls -1 supabase/migrations/*.sql | wc -l
Result: 40 files
Digest: f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d (unchanged)
```

## No tests weakened

No existing tests were weakened to make them pass. The three source-metrics
tests that encoded the old (incorrect) `accepted + merged` semantics were
updated to reflect the corrected metric definition (deriving `uniqueRecords`
from actual canonical records' provenance). The expected values were
corrected, not lowered.
