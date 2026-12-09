# Mission015 Review Round 2 — Metrics and Benchmark Audit

**Date:** 2026-12-07

## Metric Definitions (Corrected)

### Duplicate Rate
```
duplicate_count = raw_fetched - unique_canonical
duplicate_rate  = duplicate_count / raw_fetched
```
- `raw_fetched` = number of provider listing representations received.
- `unique_canonical` = number of distinct canonical jobs after deduplication.
- Returns `null` when `raw_fetched === 0` (unavailable, not zero).

### Validation Failure Rate
```
validationFailureRate = validationFailureCount / rawFetched
```
- `validationFailureCount` = sum of `run.counts.invalid` (records that failed validation).
- This is a SUBSET of `rejectedCount`.
- Returns `null` when `rawFetched === 0`.

### Rejection Rate
```
rejectionRate = rejectedCount / rawFetched
```
- `rejectedCount` = sum of `run.counts.rejected` (all rejected records).
- Returns `null` when `rawFetched === 0`.

### Freshness (Arithmetic Averages)
```
avgAgeDays = sum(ageDays) / count(valid observations)
avgVerificationAgeDays = sum(verificationAgeDays) / count(valid observations)
```
- Both return `null` when `count === 0` (no valid observations).
- Invalid observations (non-finite, negative age) are skipped without incrementing count.
- These are true arithmetic averages, NOT accumulated sums.

### Global Unique Count
```
totalUniqueRecords = count(distinct dedupe_key values across ALL records)
```
- A canonical with 3 providers counts ONCE globally.
- Per-source `uniqueRecords` counts distinct canonicals associated with that source.

### lastSuccessfulCrawl
- Real ISO timestamp from `run.completedAt`.
- `null` when the run did not complete successfully.
- NOT the cursor value (`run.finalCursor` is preserved separately).

## Benchmark Results

### Capacity Invariant
Theoretical unique-key capacity: **518,400** (200 employers × 12 titles × (12 countries × 18 cities)).
All benchmark modes assert `uniqueCanonical <= 518,400`. This invariant is retained
but not used alone as dedupe proof.

### Light Mode (100k)
| Metric | Value |
|---|---|
| Raw fetched | 100,000 |
| Unique canonical | 86,903 |
| Duplicate count | 13,097 |
| Duplicate rate | 0.131 |
| Capacity invariant | PASS |

### Moderate Mode (100k)
| Metric | Value |
|---|---|
| Raw fetched | 100,000 |
| Unique canonical | 78,460 |
| Duplicate count | 21,540 |
| Duplicate rate | 0.215 |
| Capacity invariant | PASS |

### Moderate Mode (1M)
| Metric | Value |
|---|---|
| Raw fetched | 1,000,000 |
| Unique canonical | 417,874 |
| Duplicate count | 582,126 |
| Duplicate rate | 0.582 |
| Capacity invariant | PASS |

### Heavy Mode (100k)
| Metric | Value |
|---|---|
| Raw fetched | 100,000 |
| Unique canonical | 47,568 |
| Duplicate count | 52,432 |
| Duplicate rate | 0.524 |
| Capacity invariant | PASS |

### Multi-Provider Mode (100k) — Round 2 Rebuilt
| Metric | Value |
|---|---|
| Raw fetched | 100,000 |
| Unique canonical | 19,646 |
| Duplicate count | 80,354 |
| Duplicate rate | 0.804 |
| Capacity invariant | PASS |
| Providers | 5 (provider-a through provider-e) |
| Multi-provider canonicals | 15,063 |
| Single-provider canonicals | 4,583 |
| Cross-provider duplicates | 15,063 |
| Same-provider duplicates | 24,686 |
| Total provenance links | 100,000 |
| Distinct source reps | 100,000 |

**Key verification:** Multi-provider mode produces demonstrably different results
from moderate single-provider (19,646 vs 78,460 unique at 100k). This confirms
independent provider identity with overlapping canonicals.

### Multilingual Mode (100k)
| Metric | Value |
|---|---|
| Raw fetched | 100,000 |
| Unique canonical | 78,483 |
| Duplicate count | 21,517 |
| Duplicate rate | 0.215 |
| Capacity invariant | PASS |

## Benchmark Honesty

All benchmark results are from the in-memory pipeline against the
`InMemoryJobRepository` test double. They do NOT represent production throughput
(which depends on the Supabase-backed repository, network, and real provider latency).
The synthetic data is clearly labeled as synthetic in all outputs.

## Benchmark Outputs

All benchmark outputs are in `benchmarks/`:
- `benchmark-light-100k.json`
- `benchmark-moderate-100k.json`
- `benchmark-moderate-1m.json`
- `benchmark-heavy-100k.json`
- `benchmark-multiprovider-100k.json`
- `benchmark-multilingual-100k.json`
- `mission15-benchmark.ts` (generator)
