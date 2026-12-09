# Mission015 — Security and Permissions

**Review Round 1 — 2026-12-07**

## Permission model: ten independently represented dimensions

The Mission015 permission model defines **ten** independently enforceable
permission dimensions. Each dimension has one of four statuses:

- **ALLOWED** — the provider's terms expressly permit the activity.
- **CONDITIONAL** — permitted subject to stated conditions.
- **PROHIBITED** — the provider's terms forbid the activity.
- **UNKNOWN** — not verified; **fails closed** (treated as blocked).

### The ten dimensions

| # | Dimension | Description | Enforced in |
|---|-----------|-------------|-------------|
| 1 | `automated_access` | Automated access to provider data (fetching). | `ACTIVITY_PRESETS.fetch` |
| 2 | `commercial_use` | Commercial use of the data (subscriptions, paid features). | `ACTIVITY_PRESETS.commercialUse` |
| 3 | `metadata_storage` | Storage of job metadata (source, title, employer, etc.). | `ACTIVITY_PRESETS.storeMetadata` |
| 4 | `full_description_storage` | Storage of full job descriptions. | `ACTIVITY_PRESETS.storeDescriptions` |
| 5 | `user_facing_display` | Displaying listings to end users. | `ACTIVITY_PRESETS.displayToUsers` |
| 6 | `ai_processing` | Sending listings to an AI provider for enrichment. | `ACTIVITY_PRESETS.aiEnrich` |
| 7 | `derived_data` | Creating derived datasets (aggregations, analytics, embeddings). | `ACTIVITY_PRESETS.deriveData` |
| 8 | `redistribution` | Redistributing data to third parties. | `ACTIVITY_PRESETS.redistribute` |
| 9 | `deep_linking` | Deep-linking to the provider's original application/listing pages. | `ACTIVITY_PRESETS.deepLink` |
| 10 | `application_facilitation` | Facilitating applications to the provider (apply flows). | `ACTIVITY_PRESETS.facilitateApplication` |

### Source references

- **Type definitions:** `src/lib/jobs/mission15/permissions.ts` —
  `PERMISSION_DIMENSIONS` array (10 entries), `PermissionDimension` type,
  `PermissionGrant`, `PermissionProfile`.
- **Guardrail enforcement:** `src/lib/jobs/mission15/guardrails.ts` —
  `checkEligibility`, `applyGuardrail`, `ACTIVITY_PRESETS` (10 presets).
- **Registry validation:** `src/lib/jobs/mission15/provider-registry.ts` —
  `validateProvider` checks capabilities against permissions, including
  `canDeepLink` vs `deep_linking`.
- **Search gating:** `src/lib/jobs/mission15/search-readiness.ts` —
  `isLegallyDisplayable` checks `user_facing_display`.

## Fail-closed behavior

`BLOCKING_STATUSES` = `{PROHIBITED, UNKNOWN}`. Both block activity.
`UNKNOWN` is never treated as permitted. This is enforced in:

- `permits(status)` — returns true only for ALLOWED/CONDITIONAL.
- `blocks(status)` — returns true for PROHIBITED/UNKNOWN.
- `checkEligibility` — any blocking dimension makes the whole activity
  ineligible.
- `isDimensionBlocked` — returns true for PROHIBITED/UNKNOWN/missing.

## Deep-linking independence

`deep_linking` and `application_facilitation` are **independent** dimensions.
A provider may permit application facilitation (e.g., link-out to apply)
without permitting deep-linking to original listing pages, and vice versa.

Tests verifying independence:
- `application_facilitation does NOT automatically grant deep_linking`
- `deep_linking ALLOWED does NOT automatically grant application_facilitation`

## Conditional permissions

A CONDITIONAL grant requires at least one condition (enforced by
`validateProfile`). Conditions are surfaced in the `EligibilityDecision`
and `GuardrailResult` so callers must honour them.

## Permission revocation

Permission profiles are snapshots. Revoking a permission (changing from
ALLOWED to PROHIBITED) immediately blocks the activity on the next check.
Tested by `permission revocation (PROHIBITED) blocks a subsequent
deep-linking operation`.

## NAV AI-enrichment restriction

The NAV AI-enrichment restriction is preserved: when `ai_processing` is
UNKNOWN (the NAV scenario), `ACTIVITY_PRESETS.aiEnrich` is blocked.
Tested by `blocks ai_processing when UNKNOWN (the NAV scenario)`.

## Credential separation

Permission metadata is stored in the registry (`PermissionProfile`).
Credentials (API keys, tokens) are **never** stored in metadata, logs, or
tests. The registry stores only the NAMES of environment variables
(`credentialsEnv`), not their values.

## Provider status

All providers currently have **UNKNOWN** permissions for all ten
dimensions (fail closed). No provider may be activated until all
dimensions are verified with evidence.
