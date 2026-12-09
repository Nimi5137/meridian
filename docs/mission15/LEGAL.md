# Mission015 — Legal & Operational Guardrails

## Reusable eligibility check

`guardrails.ts` provides a reusable eligibility check per permission
dimension. Given a provider's permission profile and a requested
activity (a subset of permission dimensions), it determines whether the
activity may proceed.

## Fail-closed enforcement

Any dimension that is PROHIBITED or UNKNOWN blocks the activity. The
check is fail-closed: unknown terms are not permission.

## Activity presets

Standard activity presets encode the mission's permission dimensions into
concrete activities:

- `fetch` — automated_access
- `storeMetadata` — metadata_storage
- `storeDescriptions` — full_description_storage
- `displayToUsers` — user_facing_display
- `aiEnrich` — ai_processing
- `deriveData` — derived_data
- `redistribute` — redistribution
- `facilitateApplication` — application_facilitation
- `commercialUse` — commercial_use

## Enforcement points

Guardrails are consulted at every action boundary:

1. **Orchestrator** — before running a provider (fetch + storage
   activities)
2. **Ingestion boundary** — implicitly via the adapter contract
3. **Search** — `isLegallyDisplayable()` excludes records from search
   when `user_facing_display` is blocked

## NAV AI-enrichment restriction (preserved)

The existing Mission012 `AI_ENRICHMENT_BLOCKED_SOURCES` restriction for
NAV is preserved and structurally enforced. NAV's `ai_processing`
dimension is UNKNOWN (contractual terms don't expressly permit
generative-AI enrichment), so the `aiEnrich` activity guardrail check
blocks it. This restriction is NOT weakened.

## Auditability

Every guardrail decision returns a structured result with a stable code
(`ELIGIBLE` / `CONDITIONAL` / `BLOCKED`) and a reason safe to log (no
secrets).
