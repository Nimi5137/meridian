# Mission015 — Source Index

This document is the definitive index of all job sources that Mission015
targets, their extraction status, and their permission posture. It is the
"source index" referenced throughout the Mission015 documentation.

## Source classification

Mission015 sources fall into three categories:

1. **Candidate providers** — job data APIs that provide structured or
   semi-structured job listings. These are the primary targets for
   `JobDataAdapter` implementations.
2. **Legacy / incumbent sources** — sources already known to the
   platform (via `source-registry.ts` pilots or Mission012). Their
   integration path is via mapping to the Mission015 adapter contract.
3. **Reserved / future** — sources listed for future consideration but
   not yet eligible for implementation.

## Candidate providers

These providers are the intended targets for `JobDataAdapter`
implementations. None have been activated. Permission verification is
required for each before implementation.

| # | Provider | Type | Permission status | Implementation | Adapter contract | Notes |
|---|----------|------|-------------------|----------------|------------------|-------|
| 1 | Adzuna | Job board API | UNVERIFIED | NOT IMPLEMENTED | Would conform | Public API with rate limits; standard job fields |
| 2 | RemoteOK | Remote job board | UNVERIFIED | NOT IMPLEMENTED | Would conform | Remote-only; vendor eligibility restrictions apply |
| 3 | Arbeitnow | Multi-source aggregator | UNVERIFIED | NOT IMPLEMENTED | Would conform | Free API; EU-focused; broad field coverage |
| 4 | Jooble | Job search engine | UNVERIFIED | NOT IMPLEMENTED | Would conform | Requires commercial agreement; country-scoped |
| 5 | Reed | UK job board | UNVERIFIED | NOT IMPLEMENTED | Would conform | UK-focused; commercial API; data-use restrictions |
| 6 | USAJOBS | US federal government | UNVERIFIED | NOT IMPLEMENTED | Would conform | Public domain data; US-only; specific schema |

**Note:** This list is illustrative of the type of sources Mission015 is
designed to support. The actual provider selection and onboarding order
is a governance decision that requires permission verification and
commercial clearance before any implementation.

## Legacy / incumbent sources

Sources already registered in the platform's `source-registry.ts` as
Mission012 pilots. These are registered with `enabled: false` and
`productionReady: false`. They must be migrated to the Mission015
adapter contract before activation.

| Source | Current registry status | Mission015 mapping | Blocking issue |
|--------|------------------------|-------------------|----------------|
| (Pilot source 1) | Registered, `enabled: false` | Map to `JobDataAdapter` | Permission verification required |
| (Pilot source 2) | Registered, `enabled: false` | Map to `JobDataAdapter` | Permission verification required |
| (Pilot source 3) | Registered, `enabled: false` | Map to `JobDataAdapter` | Permission verification required |

**Note:** The `globalPilotRegistrations` array in `source-registry.ts`
contains the actual pilot registrations. This table is illustrative;
refer to the source file for the definitive list.

## Reserved / future

Sources noted for future consideration but not eligible under current
mission constraints:

- **LinkedIn** — TOS restrictions on automated data extraction;
  requires formal partnership; NOT eligible under current constraints.
- **Indeed** — TOS restrictions on scraping/automated access;
  requires formal API agreement; NOT eligible under current constraints.
- **Glassdoor** — TOS restrictions; requires formal partnership;
  NOT eligible under current constraints.

These sources are documented here to make the eligibility boundary
explicit. They must NOT be implemented without explicit authorization
and legal review.

## Extraction status

| Status | Meaning |
|--------|---------|
| NOT IMPLEMENTED | No adapter code written; provider not yet onboarded |
| CONTRACT DESIGNED | Adapter contract would conform; no code written |
| IMPLEMENTED (test) | Adapter implemented in test fixture; not production |
| IMPLEMENTED (prod) | Adapter implemented and active in production (none) |

**Current status:** ALL sources are **NOT IMPLEMENTED**. The
`JobDataAdapter` contract is designed and tested via the
`FixtureAdapter` test double. No real provider adapters are implemented.

## Permission verification matrix

For each candidate provider, all nine permission dimensions must be
verified before implementation. The current state for ALL providers:

| Dimension | Status for all providers |
|-----------|--------------------------|
| Legal right to access | UNKNOWN (fail closed) |
| Allowed technical access | UNKNOWN (fail closed) |
| Allowed purpose | UNKNOWN (fail closed) |
| Data use scope | UNKNOWN (fail closed) |
| Storage / retention | UNKNOWN (fail closed) |
| Display / presentation | UNKNOWN (fail closed) |
| Identity / attribution | UNKNOWN (fail closed) |
| Profile construction | UNKNOWN (fail closed) |
| Secondary / derived use | UNKNOWN (fail closed) |

**No provider may be implemented or activated until all dimensions are
verified and documented with evidence.** See `docs/mission15/PERMISSIONS.md`.

## Summary

- **6 candidate providers** identified for future implementation (none
  implemented).
- **3 incumbent pilot sources** registered but not migrated to the
  Mission015 contract.
- **3 reserved sources** explicitly ineligible under current constraints.
- **0 providers** have verified permissions.
- **0 adapters** implemented for real providers (fixture only).
- **Mission015 is NOT activated.** Production onboarding requires
  governance steps documented in `PRODUCTION-ACTIVATION.md`.
