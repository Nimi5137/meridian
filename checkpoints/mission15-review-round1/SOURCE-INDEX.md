# Mission015 — Source Index

**Review Round 1 — 2026-12-07**

## Source classification

Mission015 sources fall into three categories:

1. **Candidate providers** — job data APIs that provide structured or
   semi-structured job listings. Primary targets for `JobDataAdapter`
   implementations.
2. **Legacy / incumbent sources** — sources already known to the platform
   (via `source-registry.ts` pilots or Mission012).
3. **Reserved / future** — sources listed for future consideration but
   not yet eligible.

## Candidate providers

These are the intended targets for `JobDataAdapter` implementations.
None have been activated. Permission verification is required for each.

| # | Provider | Type | Permission status | Implementation | Notes |
|---|----------|------|-------------------|----------------|-------|
| 1 | Adzuna | Job board API | UNVERIFIED (all 10 dims UNKNOWN) | NOT IMPLEMENTED | Public API with rate limits |
| 2 | RemoteOK | Remote job board | UNVERIFIED | NOT IMPLEMENTED | Remote-only; vendor eligibility applies |
| 3 | Arbeitnow | Multi-source aggregator | UNVERIFIED | NOT IMPLEMENTED | Free API; EU-focused |
| 4 | Jooble | Job search engine | UNVERIFIED | NOT IMPLEMENTED | Requires commercial agreement |
| 5 | Reed | UK job board | UNVERIFIED | NOT IMPLEMENTED | UK-focused; commercial API |
| 6 | USAJOBS | US federal government | UNVERIFIED | NOT IMPLEMENTED | Public domain data; US-only |

**Note:** This list is illustrative. Actual provider selection requires
permission verification and commercial clearance.

## Legacy / incumbent sources

Sources registered in `source-registry.ts` as Mission012 pilots
(`enabled: false`, `productionReady: false`). Must be migrated to the
Mission015 adapter contract before activation.

| Source | Registry status | Mission015 mapping | Blocking issue |
|--------|------------------|-------------------|----------------|
| Pilot source 1 | Registered, `enabled: false` | Map to `JobDataAdapter` | Permission verification |
| Pilot source 2 | Registered, `enabled: false` | Map to `JobDataAdapter` | Permission verification |
| Pilot source 3 | Registered, `enabled: false` | Map to `JobDataAdapter` | Permission verification |

## Reserved / future (ineligible under current constraints)

- **LinkedIn** — TOS restrictions on automated data extraction;
  requires formal partnership. NOT eligible.
- **Indeed** — TOS restrictions on scraping/automated access;
  requires formal API agreement. NOT eligible.
- **Glassdoor** — TOS restrictions; requires formal partnership.
  NOT eligible.

## Extraction status

| Status | Meaning | Count |
|--------|---------|-------|
| NOT IMPLEMENTED | No adapter code written | 6 candidate + 3 incumbent |
| CONTRACT DESIGNED | Adapter contract would conform | 6 candidate |
| IMPLEMENTED (test) | Adapter in test fixture only | 0 (FixtureAdapter is generic) |
| IMPLEMENTED (prod) | Active in production | 0 |

**Current status:** ALL sources are **NOT IMPLEMENTED** for real
providers. The `JobDataAdapter` contract is designed and tested via the
`FixtureAdapter` test double.

## Permission verification matrix

For each candidate provider, all **ten** permission dimensions must be
verified before implementation:

| Dimension | Status for all providers |
|-----------|--------------------------|
| automated_access | UNKNOWN (fail closed) |
| commercial_use | UNKNOWN (fail closed) |
| metadata_storage | UNKNOWN (fail closed) |
| full_description_storage | UNKNOWN (fail closed) |
| user_facing_display | UNKNOWN (fail closed) |
| ai_processing | UNKNOWN (fail closed) |
| derived_data | UNKNOWN (fail closed) |
| redistribution | UNKNOWN (fail closed) |
| deep_linking | UNKNOWN (fail closed) |
| application_facilitation | UNKNOWN (fail closed) |

**No provider may be implemented or activated until all dimensions are
verified with evidence.**

## Summary

- **6 candidate providers** identified (none implemented).
- **3 incumbent pilot sources** registered but not migrated.
- **3 reserved sources** explicitly ineligible.
- **0 providers** with verified permissions.
- **0 real adapters** implemented (fixture only).
- **Mission015 is NOT activated.**
