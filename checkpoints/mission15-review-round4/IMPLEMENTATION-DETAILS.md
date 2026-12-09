# Mission015 Round 4 — Implementation Details

## 1. Conditional Permission Fulfilment (guardrails.ts)

### New Types and Interfaces

**`FulfilmentRepository`** — Interface for loading fulfilment records. The orchestrator receives its fulfilment store through this interface, not by silently creating an empty store.

**`NoopFulfilmentRepository`** — Returns an empty store. Conditional providers fail closed with this repository.

**`RevocationState`** — Tracks revoked dimensions per provider. Revocation blocks operations requiring the revoked dimension.

**`validateFulfilment()`** — Validates every field of a fulfilment record:
- providerId: non-empty, matches expected
- dimension: valid permission dimension, matches expected
- condition: non-empty (after trim), matches expected (case-insensitive)
- activity: non-empty, matches expected
- evidence: non-empty (after trim)
- fulfilledAt: valid ISO timestamp, not in the future
- expiresAt: valid ISO timestamp, later than now (when present)

**`isConditionFulfilled()`** — Now fully validates the record before accepting it. Returns false for:
- No fulfilment record exists
- Record is invalid (any validation error)
- Record is expired
- Empty condition

**`PermissionEnforcer.check()`** — Checks eligibility considering BOTH permission grants AND active revocations AND condition fulfilment.

**`PermissionEnforcer.guard()`** — Guards an operation: checks eligibility, then either runs the operation (if eligible AND all conditions fulfilled) or returns null.

### Integration (ingestion-orchestrator.ts)

`OrchestratorOptions` now includes:
- `fulfilmentRepository?: FulfilmentRepository` — Loads fulfilment records for each provider
- `revocationState?: RevocationState` — Tracks revoked dimensions

In `runProvider()`, the orchestrator loads fulfilment records from the configured repository (or uses `NoopFulfilmentRepository` if none configured) and passes them to `applyGuardrail()`. The fulfilment store is also passed to the `IngestionBoundary` for CONDITIONAL `full_description_storage` checks.

## 2. Description Sanitization (ingestion-boundary.ts)

### `sanitizeDescription(raw)`

Mutates the raw record object (does NOT return a copy):
- Strips top-level `description` field
- Strips description from nested `raw` payload (any key containing "description")
- Strips nested description-like fields in sub-objects

### Boundary Flow

In `processBatch()`:
1. Save `savedDescription = raw.description` before sanitization
2. Call `sanitizeDescription(raw)` — strips description from the actual object
3. Validate the sanitized record
4. If invalid, quarantine with sanitized payload
5. If valid, call `processOne(raw, savedDescription)`

In `processOne(raw, savedDescription)`:
1. Check `canStoreFullDescription()`:
   - Provider capability must be explicitly `true`
   - Permission profile must exist
   - `full_description_storage` dimension must be ALLOWED or CONDITIONAL with valid fulfilment
2. If permitted: restore `raw.description = savedDescription` (mutates the actual object)
3. If not permitted: description stays stripped (null)
4. Normalize and persist

### Key Design Decisions

- Sanitization happens BEFORE validation, so quarantine/dead-letter never contain descriptions
- The description is restored by mutating the original object, so subsequent batches see the correct state
- `canStoreFullDescription()` requires provider capability — ALLOWED legal permission does NOT override capability=false
- Missing profile or missing capability both fail closed

## 3. Paid-Product Display Fail Closed (search-readiness.ts)

### `isLegallyDisplayable()` Changes

- `isCommercialUse` parameter now defaults to `true` (fail closed)
- Non-commercial/internal path must explicitly pass `false`
- Every contributing source (from provenance) is checked for BOTH `user_facing_display` AND `commercial_use`
- Revocation is checked via `revocationBySource` map
- Merged records cannot bypass a restricted contributor

### Threading Through Functions

- `filterSearchable()` — `isCommercialUse` defaults to `true`
- `searchRecords()` — `isCommercialUse` defaults to `true`
- `SearchReadinessBoundary` — `isCommercialUse` defaults to `true`, accepts `revocationBySource`

## 4. Metric Population Semantics (source-metrics.ts)

### Changes

- **Default time:** `new Date().toISOString()` (real current time), not epoch
- **Duplicate rate:** `null` when `uniqueRecords > rawFetched` (disjoint populations), NOT clamped to 0
- **Timestamp validation:** Window start/end timestamps validated; invalid windows return empty metrics
- **`computeEmptyMetrics()`:** Helper for invalid windows, returns null for all raw-based rates

### Population Distinctions

- `rawFetched`: records fetched in the window (from run results)
- `uniqueRecords`: distinct canonical records associated with the source (from store)
- `totalUniqueRecords`: globally distinct canonical jobs (not sum of per-source)
- Multi-provider canonicals counted once globally, once per source

## 5. Multi-Provider Benchmark (scripts/mission15-benchmark-round4.ts)

### Canonical Pool with Provider ID

Each `CanonicalPoolEntry` stores:
- employer, title, city, country, description
- **originalProviderId**: the provider that first reported this canonical

### Duplicate Generation

- 40% cross-provider duplicate: pick a canonical, use a DIFFERENT provider
- 20% same-provider duplicate: pick a canonical, use the SAME provider
- 40% new canonical: create a new canonical entry

### Metric Definitions

```
raw_fetched             = total provider listing representations received
distinct_canonicals     = distinct canonical job records after dedup
distinct_provider_reps  = distinct (provider_id, source_job_id) pairs
multi_provider_canonicals = canonicals with >1 distinct provider in provenance
excess_same_provider_reps = excess reps beyond the first per (canonical, provider)
total_provenance_links  = sum of provenance links across all canonicals
cross_provider_duplicates = canonicals reported by >1 DIFFERENT provider
same_provider_duplicates = canonicals with >1 source_job_id from the SAME provider
```

## 6. Full Regression Gate

The FULL accepted Mission006+007 regression set is 14 files:
- 10 `tests/mission06-*.test.ts` files
- `tests/mission07-integration.test.ts`
- `tests/job-search.test.ts`
- `tests/jobs.test.ts`
- `tests/match.test.ts`

All 396 tests pass. `match.ts` SHA256 preserved exactly.

## 7. Evidence Package Structure

```
checkpoints/mission15-review-round4/
├── source/                    # Changed source snapshots (5 files)
├── tests/                     # New/modified tests (8 files)
├── benchmarks/                # Benchmark generator + output
├── logs/                      # Full validation logs with exit codes
├── package.json               # Package manifest
├── dependency-tree.txt        # Dependency tree evidence
├── npm-audit.json             # Full npm audit JSON
├── PROTECTED-HASHES.txt       # Protected hash verification
├── CHANGED-FILES.md           # Changed-file inventory
├── EXECUTIVE-REPORT.md        # Executive report
├── ACCEPTANCE-MATRIX.md       # Acceptance matrix
├── IMPLEMENTATION-DETAILS.md  # Implementation details
└── SHA256-MANIFEST.txt        # SHA256 manifest (one entry per file except itself)
```

## Key Design Decisions

1. **No migration for durable fulfilment storage** — The `FulfilmentRepository` interface is clearly defined, but no schema change is applied. Conditional providers are kept disabled until an authorized durable implementation exists.

2. **No caller-supplied boolean as proof** — Fulfilment records must be validated with evidence, timestamps, and matching fields. A caller-supplied `true` is never accepted.

3. **Sanitization mutates the original** — `sanitizeDescription()` mutates the raw record object, ensuring no sanitized-copy-but-unsanitized-reference can later be persisted.

4. **Commercial use defaults to true** — The default is fail-closed for a commercial product. Non-commercial paths must explicitly opt out.

5. **No clamping** — When canonical membership cannot be established (unique > raw), the duplicate rate is `null` (unavailable), not clamped to 0.

6. **No self-referential hash** — The ZIP's own SHA256 is NOT inside the ZIP. It is reported in a separate handoff document outside the archive.
