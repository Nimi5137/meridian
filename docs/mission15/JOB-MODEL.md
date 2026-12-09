# Mission015 — Canonical Job Data Model

## Overview

The canonical job record (`job-model.ts`) is the provider-neutral record
the ingestion boundary produces and the store persists. It embeds a
`NormalizedListing` (from Mission012's `normalize.ts`) and adds
lifecycle, provenance, and semantic-presence layers.

## CanonicalJobRecord

- **Identity:** `internal_id`, `dedupe_key`
- **Data:** `listing` (the `NormalizedListing`)
- **Lifecycle:** `status`, `transitions` (append-only audit), `last_transition_at`
- **Provenance:** `provenance` (per-source links with withdrawal flags),
  `source_count`
- **Semantic presence:** `expires_at_presence`, `compensation_presence`,
  `description_presence`
- **Quality:** `quality_score`, `completeness`
- **Timestamps:** `first_discovered_at`, `last_fetched_at`,
  `last_verified_at`, `last_changed_at`, `next_verification_at`

## Semantic presence

Distinguishes four states for operationally significant fields:

- **present** — the field has a value
- **unknown** — we don't know if the provider omitted it
- **not_provided** — the field exists in the schema but this record omits it
- **not_applicable** — structurally irrelevant for this record
- **explicitly_absent** — the provider signalled absence/removal

## Lifecycle statuses

`DISCOVERED / ACTIVE / UPDATED / UNCHANGED / EXPIRED / REMOVED /
REINSTATED / REJECTED_INVALID`

## Quality scoring

`computeQualityScore()` computes a weighted completeness score in [0,1].
Identity fields (title, employer, location) weigh more than optional
fields (salary, skills). Deterministic.
