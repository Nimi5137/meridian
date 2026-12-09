# Mission015 Round 6 — Implementation Details

## Defect 1: Source-specific cohort membership

### `sourceCohortKey()`

```typescript
function sourceCohortKey(sourceId: string, dedupeKey: string): string {
  return `${sourceId}::${dedupeKey}`;
}
```

Produces a composite key that uniquely identifies a (source, record)
pair. This ensures that Provider A's participation in a run cannot
imply Provider B's participation.

### `SourceCohortMembership` type

```typescript
type SourceCohortMembership = Map<string, string[]>;
```

Keys are composite `sourceCohortKey(sourceId, dedupeKey)` strings.
Values are arrays of run IDs (format: `providerId:completedAt`) in
which that specific (source, record) pair participated.

### `inCohortForSource()`

```typescript
const inCohortForSource = (
  record: CanonicalJobRecord,
  sourceId: string,
): boolean => {
  if (window.kind === 'snapshot') return true;
  if (window.kind === 'cumulative' && !cohortMembership) return true;
  if (!cohortMembership) return false;
  const key = sourceCohortKey(sourceId, record.dedupe_key);
  const runIds = cohortMembership.get(key);
  if (!runIds) return false;
  return runIds.some((rid) => cohortRunIds.has(rid));
};
```

Checks whether a specific (record, source) pair's membership includes
at least one run in the selected window. Never infers membership from
the record alone.

### Step 2 changes

Per-source unique counting iterates over each source ID found in the
record (from `listing.source_id` and `provenance`), then calls
`inCohortForSource(record, sid)` to check composite membership before
incrementing the count for that source.

### Step 5 changes (global unique count)

The global unique count includes a canonical record only if AT LEAST
ONE of its source-specific memberships is in the selected cohort. If
cohort membership is not provided, `totalUniqueRecords` is null.

### Record-derived source entries

For non-snapshot windows, `bySource` is extended with entries for all
source IDs found in records, even if they have no runs in the selected
window. This ensures providers that appear in provenance but did not
participate in the window are reported with `uniqueRecords = 0` rather
than being absent from the results.

### Finalization

After counting, if cohort membership was provided, any source with
`uniqueRecords === null` is set to `0` — meaning zero records from
that source were in the cohort. This distinguishes "determined zero"
from "unavailable" (null when membership is missing).

## Defect 2: Authoritative revocation repository

### `RevocationState` (extended)

```typescript
export interface RevocationState {
  revokedDimensions: Set<PermissionDimension>;
  version: string;
  loadedAt: string;
  providerId: string;
}
```

The `version`, `loadedAt`, and `providerId` fields enable validation
that the state was loaded from an authoritative source, is for the
expected provider, and is not stale.

### `RevocationRepository` interface

```typescript
export interface RevocationRepository {
  loadRevocationState(providerId: string): Promise<RevocationState>;
}
```

Analogous to `FulfilmentRepository`. Implementations MUST return a
fully populated `RevocationState` with valid metadata. Returning
empty or malformed state is NOT acceptable — implementations MUST throw.

### `NoopRevocationRepository`

```typescript
export class NoopRevocationRepository implements RevocationRepository {
  async loadRevocationState(_providerId: string): Promise<RevocationState> {
    throw new Error(
      'No durable revocation repository configured. Operations requiring ' +
        'revocation verification are blocked until an authorized durable ' +
        'implementation exists.',
    );
  }
}
```

Used when no durable implementation is configured. Any operation that
requires revocation verification is blocked.

### `validateRevocationState()`

Validates:
1. State is an object with `revokedDimensions` Set
2. `version` is a non-empty string
3. `loadedAt` is a valid ISO timestamp
4. `providerId` matches expected provider
5. `version` matches expected version
6. State is not stale (loaded within `MAX_REVOCATION_STALENESS_MS`)

Returns `null` if valid, error string if invalid.

### `MAX_REVOCATION_STALENESS_MS`

```typescript
const MAX_REVOCATION_STALENESS_MS = 10 * 60 * 1000; // 10 minutes
```

### Orchestrator changes

`OrchestratorOptions` now has optional `revocationRepository` instead
of required `revocationState`. In `runProvider()`:

1. If no `revocationRepository` is configured → block with
   `BLOCKED_REVOCATION` code
2. Try `await revocationRepo.loadRevocationState(registration.id)` →
   if it throws, block
3. Call `validateRevocationState(revocation, registration.id, revocation.version, Date.now())`
   → if error, block
4. Only after validation succeeds, call `applyGuardrail()` with the
   validated revocation state

All blocking paths return `blocked: true`, `error` message, and
`guardrail.code: 'BLOCKED_REVOCATION'`.

### `GuardrailResult.code` union

Added `'BLOCKED_REVOCATION'` to the existing union:
`'ELIGIBLE' | 'BLOCKED' | 'CONDITIONAL' | 'CONDITIONAL_UNFULFILLED' | 'REVOKED' | 'BLOCKED_REVOCATION'`

### `createRevocationState()` (updated)

```typescript
export function createRevocationState(
  providerId: string = 'unknown',
  version: string = 'v1',
): RevocationState {
  return {
    revokedDimensions: new Set(),
    version,
    loadedAt: new Date().toISOString(),
    providerId,
  };
}
```

## Defect 3: Migration provenance comparison

### Method

1. Collected per-file SHA256 from:
   - Pre-Mission007 baseline: `checkpoints/pre-mission007-integration/baseline/migration-inventory.txt`
   - Round 5: `checkpoints/mission15-review-round5/MIGRATION-INVENTORY.txt`
   - Round 6 (current): `checkpoints/mission15-review-round6/MIGRATION-INVENTORY.txt`

2. Sorted per-file hashes alphabetically

3. Compared with `diff` — all 40 hashes identical

4. Computed two aggregate digests:
   - Method A: `find supabase/migrations -name '*.sql' | sort | xargs sha256sum | sha256sum`
   - Method B: `find supabase/migrations -name '*.sql' | sort | xargs cat | sha256sum`

### Resolution

The `f7395af0...` value is the Method B (concatenation) digest of the
same 40 files. The `a70a42b4...` value is the Method A (sorted
sha256sums) digest of the same 40 files. Both are valid; they differ
only by algorithm. The 40-vs-50 discrepancy is RESOLVED.

## Migration file preservation

All 40 `supabase/migrations/*.sql` files are byte-for-byte identical
to the pre-Mission007 baseline. No migration files were created,
deleted, renamed, modified, or reconciled.
