# Mission015 Round 3 — Security & Permissions

## Condition-Fulfilment Security Model

### Fail-Closed Principle

Every permission check in Round 3 fails closed:

- **No fulfilment store provided** → CONDITIONAL conditions are unfulfilled → blocked.
- **No permission profile** → blocked.
- **UNKNOWN status** → blocked (treated identically to PROHIBITED).
- **Expired fulfilment** → blocked (`expiresAt <= now`).
- **Revocation** → blocks the dimension independently of grants.

### Fulfilment Integrity

- Each fulfilment record is tied to a specific `providerId`, `dimension`,
  `condition`, and `activity`. A fulfilment for one activity does NOT
  permit another activity.
- Fulfilment records can be revoked via `revokeFulfilment()` (per
  dimension) or `revokeAllFulfilments()` (per provider).
- Revocation overrides previous fulfilment — the next operation checks
  the current revocation state.

### No Operator Acknowledgement as Proof

The fulfilment mechanism requires EXPLICIT, verifiable fulfilment records.
An operator acknowledgement is NOT proof of fulfilment unless the condition
text explicitly requires acknowledgement. The `ConditionFulfilment.evidence`
field records what was verified.

## Description Storage Security

### Strip Before Normalize

Descriptions are stripped at the raw-record level in `processOne()` —
before `normalizeForMission15()` is called. This ensures:

- The stripped description never enters the normalization pipeline.
- The stripped description never reaches the canonical record.
- The stripped description never reaches the raw snapshot.
- The stripped description never reaches the quarantine or dead-letter
  queue.

### Permission Check at Persistence Boundary

The `canStoreFullDescription()` method is called for every record processed
through the `IngestionBoundary`. If the provider's `full_description_storage`
dimension does not permit storage:

- ALLOWED → description kept.
- CONDITIONAL + fulfilled → description kept.
- CONDITIONAL + unfulfilled → description stripped.
- PROHIBITED → description stripped.
- UNKNOWN → description stripped (fail closed).
- No profile → description stripped (fail closed).

## Provenance-Aware Display Security

### All Contributing Sources Checked

`isLegallyDisplayable()` checks the permission profile for EVERY contributing
source — not just the primary `listing.source_id`. A record is NOT
displayable if ANY contributing source has a blocking grant.

### Commercial-Use Independence

`user_facing_display` and `commercial_use` are checked independently. A
provider may permit display but not commercial use. The `isCommercialUse`
flag toggles the additional `commercial_use` check across all contributing
sources.

### CONDITIONAL Fulfilment Per Source

When a contributing source has CONDITIONAL `user_facing_display` or
`commercial_use`, fulfilment is checked per source using the
`fulfilmentBySource` map. A missing fulfilment store for any source
results in fail-closed (not displayable).

## Dependency Security

### npm audit (exit 1, 2 vulnerabilities)

| Package | Severity | Installed | Range | Dev-only? | Fix Available? |
|---------|----------|-----------|-------|-----------|----------------|
| cross-spawn | critical | 7.0.6 | >=7.0.0 <7.1.0 | Yes (via eslint) | Yes (npm audit fix) |
| minimatch | low | 11.0.9 | >=11.0.6 <=11.0.9 | Yes (via @typescript-eslint/typescript-estree) | Yes |

- cross-spawn: Windows command injection. Not in production runtime
  dependency tree. The installed version (7.0.6) is in the vulnerable range —
  NOT fixed.
- minimatch: Cache-key bypass. Low severity. Dev-only transitive.

### Not Applied

- `npm audit fix` was NOT run (would modify dependencies beyond the scope
  of this corrective round).
- No dependency versions were changed.

## No Credentials or External Calls

- No real provider credentials were used or stored.
- No external provider API calls were made.
- The benchmark uses synthetic in-memory data against `InMemoryJobRepository`.
- All permission metadata is test/synthetic data, clearly labeled.
