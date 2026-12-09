# Mission015 Review Round 2 — Acceptance Matrix

**Date:** 2026-12-07
**Branch:** `arena/260b01b3-meridian`

## Round 2 Requirements vs. Implementation

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1 | Non-negotiable constraints respected | **PASS** | No prohibited ops; protected hash match; migration digest match |
| 2 | Complete permission enforcement (10 dimensions) | **PASS** | All 10 wired into execution boundaries; 48 permission tests pass |
| 3 | Multi-page orchestrator accounting | **PASS** | `accumBoundaryCounts()` cumulative; 11 accounting tests pass |
| 4 | Correct source and dataset metrics | **PASS** | Freshness averages, real timestamps, global unique count, validation rates; 16 new tests pass |
| 5 | Correct cost estimation | **PASS** | Bulk gating, unused components don't invalidate; 6 new tests pass |
| 6 | Rebuilt multi-provider benchmark | **PASS** | Independent provider identity, overlapping canonicals, provenance preserved; all modes pass |
| 7 | Evidence and validation corrections | **PASS** | All 15 evidence items present; counts/manifests/report agree |
| 8 | Required validation | **PASS** | tsc 0, ESLint 0, Vitest 0, mission015 0, regression 0, build 0 |
| 9 | Final evidence package | **PASS** | All required docs, snapshots, logs, benchmarks, manifests present |
| 10 | Final report | **PASS** | This document + EXECUTIVE-REPORT.md |

## Permission Dimension Coverage

| Dimension | Blocks UNKNOWN | Blocks PROHIBITED | Permits ALLOWED | CONDITIONAL surfaces | Revocation blocks | Independent check |
|---|---|---|---|---|---|---|
| automated_access | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| commercial_use | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| metadata_storage | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| full_description_storage | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| user_facing_display | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| ai_processing | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| derived_data | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| redistribution | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| deep_linking | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (independent of application_facilitation) |
| application_facilitation | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (independent of deep_linking) |

## Orchestrator Accounting Coverage

| Requirement | Status | Test |
|---|---|---|
| Counts accumulate cumulatively (not overwritten) | ✓ | `counts accumulate cumulatively across 3+ pages` |
| recordsProcessed increases cumulatively | ✓ | `recordsProcessed increases cumulatively after each page` |
| Resume preserves prior cumulative count | ✓ | `resume preserves prior cumulative count` |
| Failed page does not advance checkpoint | ✓ | `failed page does not advance checkpoint` |
| Retry does not double-count committed records | ✓ | `retry does not double-count committed records in the store` |
| Idempotency preserved | ✓ | `retry does not double-count committed records in the store` |
| All 10 counter categories tracked | ✓ | Cumulative counting test verifies all 11 |

## Metrics Correctness

| Metric | Correct Behavior | Test |
|---|---|---|
| lastSuccessfulCrawl | Real ISO timestamp from completedAt | `lastSuccessfulCrawl is a real ISO timestamp from completedAt` |
| avgAgeDays | Arithmetic average, null when no observations | `avgAgeDays is arithmetic average with observation count` |
| avgVerificationAgeDays | Arithmetic average, null when no observations | `avgVerificationAgeDays is arithmetic average` |
| totalUniqueRecords | Globally distinct canonical jobs | `totalUniqueRecords counts globally distinct canonical jobs (cross-provider)` |
| overallValidationFailureRate | Computed from actual counters | `overallValidationFailureRate is computed from actual counters` |
| overallRejectionRate | Computed from actual counters | `overallRejectionRate is computed from actual counters` |
| duplicateRate | null when no observations (not zero) | `duplicate rate is null for empty input (unavailable, not zero)` |

## Cost Estimation Correctness

| Requirement | Status | Test |
|---|---|---|
| No bulk → bulk doesn't affect total | ✓ | `bulk does not affect total when bulkUsed is false` |
| Bulk with known pricing contributes | ✓ | `bulk contributes correctly when bulkUsed is true` |
| Bulk with unknown pricing makes total null | ✓ | `bulk with unknown pricing makes total null when bulkUsed` |
| Used component with unknown pricing → null | ✓ | `used component with unknown pricing makes total null` |
| Unused component doesn't invalidate | ✓ | `unused component with unknown pricing does NOT nullify total` |
| No components used → total null | ✓ | `returns null total when no components are used` |

## Benchmark Correctness

| Requirement | Status | Evidence |
|---|---|---|
| Provider identity independent of employer | ✓ | 5 independent provider IDs, not derived from employer |
| Overlapping canonicals from multiple providers | ✓ | 15,063 multi-provider canonicals at 100k |
| Provider-specific source IDs/URLs can differ | ✓ | Each provider has unique source_job_id and URLs |
| Canonical stored once | ✓ | uniqueCanonical=19,646 (not sum of per-provider) |
| All source provenance links preserved | ✓ | totalProvenanceLinks=100,000 (= rawFetched) |
| Repeated imports same provider not independent | ✓ | same-provider duplicates tracked separately |
| Cross-provider duplicate cases | ✓ | crossProviderDuplicates=15,063 |
| Same-provider duplicate cases | ✓ | sameProviderDuplicates=24,686 |
| Capacity invariant retained | ✓ | All modes: uniqueCanonical <= 518,400 |
| Multi-provider differs from moderate | ✓ | 19,646 vs 78,460 unique at 100k |
| Synthetic labeled in-memory | ✓ | All outputs note in-memory test double |
