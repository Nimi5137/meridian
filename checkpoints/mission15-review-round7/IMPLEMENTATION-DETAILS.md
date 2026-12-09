# Mission015 Round 7 — Implementation Details

## Defect 1: Cohort completeness contract

### `SourceCohortMembership` (Round 7 interface)

```typescript
export interface SourceCohortMembership {
  /** Map of composite keys to run IDs in which the record participated. */
  entries: Map<string, string[]>;
  /**
   * Whether the membership data is complete for the selected window.
   * When true, absence of an entry proves non-participation (zero).
   * When false, absence of an entry is ambiguous (null/unavailable).
   */
  isComplete: boolean;
}
```

The `isComplete` flag is the verifiable cohort-completeness contract.
A Map object alone is NOT proof of completeness — the flag must be
explicitly set to `true` by the caller who can prove completeness.

### `validateCohortMembership()`

Validates the membership map structure:
- Composite keys must contain `::` separator
- Source IDs must be non-empty
- Dedupe keys must be non-empty
- Run IDs must be arrays of strings
- Run ID format must be `providerId:completedAt`
- Run ID provider must match the key's sourceId
- No duplicate run IDs within a single entry

Returns error string if invalid, null if well-formed.

### `checkCohortForSource()` (three-state)

```typescript
type CohortStatus = 'in' | 'out' | 'unknown';
```

- `'in'`: The (record, source) pair's membership includes a run in
  the selected window.
- `'out'`: The entry exists but no run matches the selected window,
  OR the entry is absent AND `isComplete` is true (proven non-participation).
- `'unknown'`: The entry is absent AND `isComplete` is false
  (ambiguous), OR the membership is missing/malformed.

### Step 2 counting logic

For each source:
- Track whether ALL its (record, source) pairs have a definitive status
- If any pair is `'unknown'` → `uniqueRecords = null`
- If all pairs are definitive:
  - If `isComplete` is true → `uniqueRecords = count` (0 if no matches)
  - If `isComplete` is false → `uniqueRecords = count` only if records
    matched; otherwise null (can't prove zero)

### Step 5 global unique count

- If any record has `'unknown'` status for any of its sources →
  `totalUniqueRecords = null`
- If all records are definitive → count distinct dedupe_keys where at
  least one source is `'in'`

### Snapshot/cumulative windows

For windows that don't need cohort membership (snapshot, cumulative
without membership), all records are counted directly from the
snapshot. This is the only case where the snapshot represents the
complete population without explicit membership proof.

## Defect 2: Trusted revocation validation

### `EXPECTED_REVOCATION_VERSION`

```typescript
export const EXPECTED_REVOCATION_VERSION = 'v1';
```

An independently configured constant. The state's `version` field must
match this constant. This makes tautological comparison (comparing a
value to itself) impossible — the expected value comes from outside
the state object.

### `validateRevocationState()` (Round 7 signature)

```typescript
export function validateRevocationState(
  state: RevocationState,
  expectedProviderId: string,
  nowMs: number,
): string | null
```

Validates:
1. State is an object with `revokedDimensions` Set
2. All dimensions in `revokedDimensions` are valid permission dimensions
   (checked against `ALL_PERMISSION_DIMENSIONS`)
3. `version` is a non-empty string matching `EXPECTED_REVOCATION_VERSION`
4. `loadedAt` is a valid ISO timestamp (not in the future)
5. `loadedAt` is not stale (within 10-minute window)
6. `providerId` matches expected provider

### `isValidPermissionDimension()`

```typescript
function isValidPermissionDimension(dim: unknown): dim is PermissionDimension {
  return typeof dim === 'string' && ALL_PERMISSION_DIMENSIONS.includes(dim as PermissionDimension);
}
```

Rejects unknown or malformed dimension names in `revokedDimensions`.

### `PermissionEnforcer` (Round 7)

The constructor now requires an explicit `revocation` parameter:

```typescript
constructor(
  private readonly _profile: PermissionProfile,
  private readonly revocation: RevocationState,  // NO default
  private readonly fulfilment: FulfilmentStore = createFulfilmentStore(),
) {}
```

There is no default empty revocation state. Missing revocation
information must block, not silently allow.

### Trust model limitations

The in-memory `RevocationRepository` interface does NOT provide
cryptographic authenticity:

- A caller who constructs a `RevocationState` directly can set any
  `version`, `loadedAt`, or `providerId` fields.
- Validation checks FORMAT and CONSISTENCY, not authenticity.
- True trust requires a server-side boundary (e.g., a Supabase query
  or signed blob) that the client cannot forge.
- Since no durable implementation exists without a migration/hosted
  DB change, operations requiring revocation verification remain
  BLOCKED when no repository is configured.
- `NoopRevocationRepository` explicitly throws, blocking operations
  rather than accepting a forged empty state.

This is the correct behavior: explicitly blocked/unavailable is
acceptable; falsely claiming trusted revocation is not.

## Defect 3: Migration reconciliation

### Method

1. Collected per-file SHA256 from all available inventories
2. Sorted filenames and hashes
3. Compared with `diff` — all 40 filenames and hashes identical
4. Recomputed both aggregate digests independently from actual files

### Digest reproduction results

| Value | Method | Reproduced | Status |
|-------|--------|------------|--------|
| `a70a42b4...` | sorted sha256sums | YES | VERIFIED |
| `f7395af0...` | concatenation | YES | VERIFIED |
| `c7bd356b...` | N/A | NO | UNRESOLVED |
| `666b7a52...` | N/A | NO | UNRESOLVED |

The 40-vs-50 discrepancy is NOT resolved. Round 6's claim of
resolution is retracted.

## Migration file preservation

All 40 `supabase/migrations/*.sql` files are byte-for-byte identical
to the pre-Mission007 baseline. No migration files were created,
deleted, renamed, modified, or reconciled.
