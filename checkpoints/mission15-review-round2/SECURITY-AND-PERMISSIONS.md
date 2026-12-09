# Mission015 Review Round 2 — Security and Permissions

**Date:** 2026-12-07

## Permission Model (10 Dimensions)

All 10 permission dimensions are enforced at actual execution boundaries, not just
declared as presets.

### Dimension Summary

| # | Dimension | Description | Enforcement Point |
|---|---|---|---|
| 1 | `automated_access` | Fetch provider data over the network | Orchestrator guardrail (fetch preset) |
| 2 | `commercial_use` | Commercial use of the data (subscriptions, paid features) | Orchestrator guardrail + search display for paying customers |
| 3 | `metadata_storage` | Store job metadata (source, title, employer, etc.) | Orchestrator guardrail (storeMetadata preset) |
| 4 | `full_description_storage` | Store full job descriptions | Orchestrator guardrail (checked when capability is true) |
| 5 | `user_facing_display` | Display listings to end users | Search display filter |
| 6 | `ai_processing` | Send listings to an AI provider for enrichment | `canAiProcess()` check function |
| 7 | `derived_data` | Create derived datasets (aggregations, analytics, embeddings) | `canDeriveData()` check function |
| 8 | `redistribution` | Redistribute data to third parties | `canRedistribute()` check function |
| 9 | `deep_linking` | Deep-link to the provider's original application/listing page | `canDeepLink()` check function |
| 10 | `application_facilitation` | Facilitate applications to the provider (link-out / apply flows) | `canFacilitateApplication()` check function |

## Fail-Closed Behavior

Every permission check fails closed:
- **UNKNOWN**: Blocks the operation.
- **PROHIBITED**: Blocks the operation.
- **CONDITIONAL**: Permits but surfaces conditions. The caller must honour the
  conditions — the enforcer does NOT silently treat CONDITIONAL as fulfilled.
- **Missing grant**: Treated as UNKNOWN (fail closed).
- **Missing profile**: All checks return `false` (fail closed).

## Revocation

The `PermissionEnforcer` supports revocation:
- `revokeDimension(state, dim)` — revokes a dimension for a provider.
- `reinstateDimension(state, dim)` — reinstates a previously revoked dimension.
- Revocation is checked INDEPENDENTLY of grants: a dimension that is ALLOWED but
  currently revoked blocks the operation.
- Revocation of one dimension does NOT block operations requiring other dimensions.

## Independence Guarantees

The following dimensions are enforced independently of each other:
- `deep_linking` is independent of `application_facilitation` (can allow one without the other).
- `application_facilitation` is independent of `deep_linking`.
- `ai_processing` is independent of `derived_data`.
- `commercial_use` is independent of `user_facing_display` (a provider may permit
  display but not commercial use).

## Security Boundaries

### Ingestion Boundary
- The orchestrator checks ALL required permissions before running any ingestion.
- Commercial ingestion is blocked without `commercial_use`.
- Full-description storage is blocked without `full_description_storage` (when the
  provider capability indicates it can store full descriptions).
- Blocked providers do NOT fetch any data (`counts.fetched === 0`).

### Search Boundary
- Records are excluded from search if `user_facing_display` is blocked.
- Records are excluded from commercial search if `commercial_use` is blocked.
- Deep-linking, application facilitation, AI processing, derived data, and
  redistribution each have dedicated check functions.

### No Credential Exposure
- The guardrail layer reads only permission metadata, never credentials.
- No credentials, API keys, or secrets are stored in any Mission015 module.
- The `PermissionProfile` contains only grant statuses, evidence strings, and conditions.

## Not Security-Claimed

- Production persistence is NOT claimed. The `InMemoryJobRepository` is a test double.
- No vulnerability is claimed as dev-only without verifying the dependency tree.
- The dependency audit found 2 vulnerabilities (1 critical, 1 low), both in
  devDependencies (transitive via eslint). See DEPENDENCY-AUDIT.md.
- No real provider connectivity is claimed.
