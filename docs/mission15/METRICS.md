# Mission015 — Source Quality, Freshness & Cost Metrics

## Quality & freshness metrics

`computeSourceMetrics()` computes per-source and dataset-level metrics
from run results and stored records.

### Correct denominators

The **duplicate rate** is defined as: raw listings fetched vs unique
canonical records. This is the correct denominator — counting duplicates
as a fraction of stored records would understate the duplication
problem.

```
duplicate_rate = (raw_fetched - unique_canonical) / raw_fetched
```

### Metrics per source

- `rawFetched` — records the adapter returned
- `uniqueRecords` — accepted + merged records
- `duplicateRate` — raw fetched vs unique canonical
- `rejectionRate` — rejected records / raw fetched
- `mergeRate` — merged records / raw fetched
- `avgAgeDays` — average time since posting (null if unavailable)
- `avgVerificationAgeDays` — average time since verification
- `consecutiveFailures` — consecutive failed runs
- `lastSuccessfulCrawl` — timestamp of last successful crawl

### Honest reporting

A metric that cannot be determined is reported as **null**, never as
zero. Zero is a real measurement; "we don't know" is not zero.

## Extensible cost model

`estimateCost()` computes an estimated cost from a provider's cost model
and run counts. Each cost component is either a configured number or
null (unknown).

### Cost components

| Component | Meaning |
|-----------|---------|
| `perRequest` | Cost per API request |
| `perCredit` | Cost per credit |
| `bulk` | Bulk download cost |
| `perRecord` | Processing cost per record |
| `perRecordPerMonth` | Storage cost per record per month |
| `perSearch` | Search cost per query |
| `perAiRecord` | AI processing cost per record |

### No invented pricing

If a cost is not configured, it is **unknown** (null), not zero. The
total is null if any used component is unknown.

## Provider health summary

`summarizeProviderHealth()` summarizes a provider's operational health
from its run history: successful/partial/failed/blocked run counts,
total records fetched and accepted.
