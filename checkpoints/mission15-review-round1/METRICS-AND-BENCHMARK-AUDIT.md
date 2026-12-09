# Mission015 — Metrics and Benchmark Audit

**Review Round 1 — 2026-12-07**

## 1. Dedupe key: exact definition

The dedupe key is `canonicalKey(listing)` from `src/lib/jobs/dedupe.ts`:

```
employer | title | country-city
```

Where:
- `employer` = `listing.employer_name.toLowerCase()` with whitespace
  collapsed to dashes.
- `title` = `listing.title_normalized` with whitespace collapsed to dashes
  (already lowercased by `normalizeTitle` before reaching `canonicalKey`).
- `location` = `${listing.location.country ?? ''}-${listing.location.city ?? ''}`
  lowercased.

**This is the actual key used by the ingestion boundary**
(`ingestion-boundary.ts`) to look up existing canonical records via
`repository.getByDedupeKey(dedupeKey)`.

## 2. Theoretical unique-key capacity

The benchmark generator's theoretical unique-key capacity is:

```
capacity = employers × titles × (countries × cities)
         = 200 × 12 × (12 × 18)
         = 518,400
```

This is the **maximum** number of distinct canonical records the generator
CAN produce. If `unique_canonical` ever exceeds this capacity, the
generator or dedupe logic is broken. The benchmark asserts this invariant
(`capacityInvariantHolds`).

## 3. Original benchmark defects (SUPERSEDED)

The original benchmark documentation claimed a key space of
200 × 12 × 18 = **43,200**, but reported 1M unique = **532,783** —
mathematically impossible for that key space.

### Root causes

1. **Location pollution:** The original generator set
   `location: "${city}, ${country}"` (a combined string). `toRawListing`
   passed this to `normalizeListing`, which stored the entire string as
   `location.city`. This polluted the canonical key's location component.

2. **Employer collapse:** `normalizeListing` reads employer from
   `meta.company`, NOT from the raw record's `employerName` field. The
   original benchmark rotated `meta.company` per 1000-record batch, so
   all records in a batch shared the same employer. This collapsed the
   employer dimension from 200 distinct values to batch-level rotation.

3. **Wrong key space documentation:** The documentation assumed the
   location component was just city (18 values), but the actual key
   includes country (12 values), giving 12 × 18 = 216 location
   combinations, not 18.

4. **Wrong uniqueRecords metric:** `computeSourceMetrics` computed
   `uniqueRecords = accepted + merged`. This is mathematically incorrect:
   `merged` represents incoming representations merged INTO existing
   canonicals — they do not create new canonical records.

### Original figures marked SUPERSEDED

- Original 100k: 85,862 unique — **SUPERSEDED**.
- Original 1M: 532,783 unique — **SUPERSEDED**.

Both were artifacts of the generator bug. They cannot be reproduced with
the corrected generator because the original generator produced records
with polluted keys and collapsed employers.

## 4. Metric definitions (explicit, mathematically consistent)

```
raw_fetched      = number of provider listing representations received
unique_canonical = number of canonical jobs after deduplication
duplicate_count  = raw_fetched - unique_canonical
duplicate_rate   = duplicate_count / raw_fetched
```

### Record categories (distinguished)

| Category | Definition |
|----------|-----------|
| Raw source records | All records received from the adapter (`fetched`). |
| Unique source representations | Distinct source representations after validation. |
| Canonical jobs | Distinct canonical records in the store (`unique_canonical`). |
| New canonical jobs | Canonical records created for the first time (`accepted` where `existing` is null). |
| Updated canonical jobs | Existing canonical records with changed content (`accepted` where `existing` is non-null and content changed). |
| Merged source representations | Incoming representations merged into existing canonicals (`merged`). These do NOT create new canonicals. |
| Rejected records | Records that failed validation or lifecycle (`rejected`). |
| Skipped records | Records skipped with a reason (`skipped`). |

### Count reconciliation

```
fetched = validated + rejected
validated = accepted + merged + skipped
unique_canonical <= accepted (merged records don't create new canonicals)
```

## 5. Corrected benchmark results

All results are **synthetic in-memory** against `InMemoryJobRepository`.
**NOT production throughput.**

### 100k scale

| Mode | raw_fetched | unique_canonical | duplicate_count | dup_rate | Capacity invariant |
|------|-------------|-------------------|-----------------|----------|--------------------|
| light | 100,000 | 86,903 | 13,097 | 13.1% | PASS |
| moderate | 100,000 | 78,460 | 21,540 | 21.5% | PASS |
| heavy | 100,000 | 47,568 | 52,432 | 52.4% | PASS |
| multi-provider | 100,000 | 78,460 | 21,540 | 21.5% | PASS |
| multilingual | 100,000 | 78,483 | 21,517 | 21.5% | PASS |

### 1M scale

| Mode | raw_fetched | unique_canonical | duplicate_count | dup_rate | Capacity invariant |
|------|-------------|-------------------|-----------------|----------|--------------------|
| moderate | 1,000,000 | 417,874 | 582,126 | 58.2% | PASS |

### Notes

- The 1M duplicate rate (58.2%) is high because the synthetic key space
  (518,400) is saturated at 1M records — most records collide on a
  repeating key. This is a **generator limitation**, not a pipeline bug.
  A real provider with diverse listings would have a lower duplicate rate.
- The 10M benchmark remains **BLOCKED** by sandbox memory limits
  (documented in `KNOWN-LIMITATIONS.md`).

## 6. Metric invariant tests

`tests/mission15-dedupe-metrics.test.ts` (9 tests) enforces:

1. Unique canonical records never exceed mathematically possible key combinations.
2. Duplicate count is never negative.
3. Duplicate rate never exceeds 1.
4. Duplicate rate = duplicate_count / raw_fetched.
5. Raw counts reconcile with accepted, merged, skipped, rejected.
6. Cross-provider duplicates are NOT counted as independent canonical jobs.
7. Re-running the same dataset produces the same canonical count (determinism).
8. Canonical key uses employer|title|country-city.
9. Canonical key lowercases employer and location, collapses whitespace.

## 7. Source metrics corrections

`computeSourceMetrics` now derives `uniqueRecords` from **actual canonical
records' provenance**, not from `accepted + merged`. A canonical record
is associated with a source if any of its provenance links has that
`source_id`. This ensures `uniqueRecords` represents actual canonical
jobs, not a sum of counters that double-counts merged representations.

## 8. Observability claims verification

| Claim | Status | Evidence |
|-------|--------|----------|
| Search eligibility uses appropriate permissions | ✅ | `isLegallyDisplayable` checks `user_facing_display` |
| Lifecycle exclusions enforced | ✅ | `isSearchable` uses `isLive` |
| Cursor encoding unambiguous | ✅ | JSON+base64url, `decodeCursor` fail-closed |
| Keyset/cursor pagination | ✅ | `searchRecords` keyset pagination |
| Duplicate rate correct denominator | ✅ | raw_fetched vs unique_canonical |
| Rejection/merge rates correct | ✅ | Correct denominators |
| Freshness genuinely collected | ✅ | `avgAgeDays`, `avgVerificationAgeDays` from records |
| Unavailable measurements null | ✅ | null for unknown, not 0 |
| Provider health distinguishes states | ✅ | `summarizeProviderHealth` |
| Cost estimates null when unknown | ✅ | `estimateCost` null totals |
| No false median/p95 claims | ✅ | Only avg implemented, documented |
