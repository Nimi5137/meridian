# Mission015 — Legal Permission Model

## Nine permission dimensions

| Dimension | Meaning |
|-----------|---------|
| `automated_access` | Fetching provider data over the network |
| `commercial_use` | Using data in commercial products/subscriptions |
| `metadata_storage` | Storing job metadata (title, employer, etc.) |
| `full_description_storage` | Storing full job descriptions |
| `user_facing_display` | Displaying listings to end users |
| `ai_processing` | Sending data to AI providers for enrichment |
| `derived_data` | Creating derived datasets (analytics, embeddings) |
| `redistribution` | Redistributing data to third parties |
| `application_facilitation` | Facilitating applications to the provider |

## Four statuses

- **ALLOWED** — the provider's terms expressly permit the activity.
- **CONDITIONAL** — permitted subject to stated conditions (recorded).
- **PROHIBITED** — the provider's terms forbid the activity.
- **UNKNOWN** — not verified. **Fails closed** (treated as blocked).

## Fail-closed principle

UNKNOWN is NOT permission. The eligibility check treats UNKNOWN and
PROHIBITED identically (blocked). A technically-functional adapter is
blocked from running if the permissions it needs are unknown or
prohibited.

## Evidence

Every non-UNKNOWN grant must carry `evidence` (what was verified, from
where). UNKNOWN grants record what was (or was not) checked. CONDITIONAL
grants must list at least one condition.

## NAV AI-enrichment restriction

The existing Mission012 `AI_ENRICHMENT_BLOCKED_SOURCES` restriction for
NAV is preserved: NAV's AI-processing scope is unconfirmed (UNKNOWN),
so AI enrichment is blocked. The Mission015 permission model enforces
this structurally — a provider with `ai_processing: UNKNOWN` fails the
`aiEnrich` activity guardrail check.
