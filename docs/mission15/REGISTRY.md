# Mission015 — Provider Registry

## Purpose

The canonical provider registry (`provider-registry.ts`) is the single
source of truth for provider configuration. It describes each provider's
operational characteristics AND its legal-permission profile. It
separates configuration from runtime credentials.

## ProviderRegistration fields

- **Identity:** `id`, `displayName`, `category`
- **Coverage:** `geoCoverage` (ISO-3166 alpha-2), `languages` (BCP-47)
- **Technical:** `sourceType`, `authType`, `syncMode`, `paginationStrategy`,
  `removalCapability`, `updateFrequency`, `rateLimits`, `maxBatch`,
  `retryPolicy`
- **Legal:** `permissions` (full `PermissionProfile`)
- **Capabilities:** `capabilities` (storage + processing)
- **Operational:** `status`, `operationalReadiness`
- **Credentials:** `credentialsEnv` (env var NAMES only, never values)

## Permission model

Each provider has a `PermissionProfile` with grants for all nine
dimensions. See `PERMISSIONS.md` for the full dimension list.

- `ALLOWED` — expressly permitted unconditionally
- `CONDITIONAL` — permitted subject to conditions (recorded)
- `PROHIBITED` — forbidden
- `UNKNOWN` — not verified; **fails closed**

## Validation

`validateProvider()` checks structural validity, permission profile
validity, and consistency (capabilities must not exceed permissions).
`ProviderRegistry.validateAll()` validates every registered provider.

## Credential separation

The registry stores only the NAMES of environment variables that hold
credentials (`credentialsEnv`). The values are never stored in the
registry, metadata, logs, or tests. Credentials are injected at adapter
construction time from the environment.
