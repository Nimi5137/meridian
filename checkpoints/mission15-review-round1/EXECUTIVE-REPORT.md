# Mission015 — Independent Review Round 1: Executive Report

**Mission:** Foundation for outbound job-provider ingestion (Mission015)
**Branch:** `arena/260b01b3-meridian`
**Base commit:** `99017ee9ac2119e3680400809bf65040892c68ff`
**Review date:** 2026-12-07
**Verdict:** **READY FOR INDEPENDENT REVIEW**

## Summary

An independent review of the original Mission015 evidence archive identified
four categories of findings: missing source evidence, permission-model
documentation gaps, benchmark mathematics inconsistencies, and an incorrect
protected-hash explanation. This report documents the investigation, the
corrections made, and the resulting evidence package.

## Findings and corrections

### 1. Missing source evidence — CORRECTED

The original archive contained documentation and validation logs but did not
include complete source snapshots of the Mission015 implementation or test
files. The corrected archive now includes:

- Complete source snapshots of all 14 `src/lib/jobs/mission15/*.ts` files.
- Complete snapshots of all 14 Mission015 test files (including the new
  `mission15-dedupe-metrics.test.ts`).
- The benchmark generator script (`scripts/mission15-benchmark.ts`).
- All files preserved at their exact repository-relative paths.

### 2. Permission model — CORRECTED

The original implementation and documentation listed **nine** permission
dimensions and omitted **deep-linking**. The mission spec requires **ten**
independently represented dimensions.

**Correction:** Added `deep_linking` as the tenth permission dimension,
implemented consistently across:

- `permissions.ts` — added to `PERMISSION_DIMENSIONS`, `buildProfile`.
- `guardrails.ts` — added `ACTIVITY_PRESETS.deepLink`.
- `provider-registry.ts` — added `canDeepLink` capability and validation.
- Tests — added 7 deep-linking tests covering unknown/prohibited/allowed
  blocking, application-facilitation independence, and revocation.
- Documentation — `SECURITY-AND-PERMISSIONS.md` documents all ten dimensions.

Key invariants verified by tests:
- Unknown deep-linking blocks deep-linking (fail closed).
- Prohibited deep-linking blocks deep-linking.
- Allowed deep-linking permits it when other permissions are satisfied.
- Application facilitation does NOT automatically grant deep-linking.
- Permission revocation blocks subsequent operations.
- The NAV AI-enrichment restriction is preserved.

### 3. Benchmark mathematics — CORRECTED

The original benchmark documentation claimed a dedupe key space of
200 × 12 × 18 = 43,200 combinations, but the reported 1M benchmark claimed
532,783 unique records — mathematically impossible for that key space.

**Root cause investigation:**

1. **Actual dedupe key:** `canonicalKey(listing)` = `employer|title|country-city`
   (lowercased, whitespace collapsed to dashes). The location component
   includes BOTH country and city, not just city.
2. **Generator bug:** The original generator set `location: "${city}, ${country}"`
   (a combined string), which polluted the city field in the canonical key.
   Additionally, `meta.company` rotation collapsed the employer dimension —
   `normalizeListing` reads employer from `meta.company`, not from the raw
   record's `employerName` field.
3. **Theoretical key capacity:** The actual capacity is
   `200 employers × 12 titles × (12 countries × 18 cities)` = **518,400**,
   not 43,200.
4. **`uniqueRecords` metric:** The original `computeSourceMetrics` computed
   `uniqueRecords = accepted + merged`, which is mathematically incorrect —
   `merged` represents incoming representations merged INTO existing
   canonicals, not new canonical records.

**Corrections:**

- Rewrote the benchmark generator with clean location (city and country as
  separate fields), per-record employer grouping, and explicit theoretical
  key capacity.
- Fixed `computeSourceMetrics` to derive `uniqueRecords` from actual
  canonical records' provenance, not from `accepted + merged`.
- Added 9 metric invariant tests (capacity, duplicate count/rate, count
  reconciliation, cross-provider dedupe, determinism, canonical key shape).
- Re-ran benchmarks at 100k and 1M scales across 5 dataset modes
  (light, moderate, heavy, multi-provider, multilingual).
- The original 100k (85,862 unique) and 1M (532,783 unique) figures are
  **SUPERSEDED** — they were artifacts of the generator bug.

**Corrected benchmark results (synthetic in-memory, NOT production):**

| Scale | Mode | raw_fetched | unique_canonical | dup_rate | Capacity invariant |
|-------|------|-------------|-------------------|----------|--------------------|
| 100k | light | 100,000 | 86,903 | 13.1% | PASS |
| 100k | moderate | 100,000 | 78,460 | 21.5% | PASS |
| 100k | heavy | 100,000 | 47,568 | 52.4% | PASS |
| 100k | multi-provider | 100,000 | 78,460 | 21.5% | PASS |
| 100k | multilingual | 100,000 | 78,483 | 21.5% | PASS |
| 1M | moderate | 1,000,000 | 417,874 | 58.2% | PASS |

All results satisfy `unique_canonical ≤ 518,400` (theoretical capacity).

### 4. Protected-hash documentation — CORRECTED

The original Mission015 README contained an incorrect hash value
(`...9743...` instead of `...9734...`). The canonical Mission006 hash is:

```
f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5
```

**Correction:** Fixed the README and the protected-hash log. The original
log incorrectly claimed the expected value had a "transposition typo" — this
claim is removed. The canonical baseline value is the hash above, verified
three times via `sha256sum src/lib/jobs/match.ts`. The file was NOT modified
during Mission015 (mtime predates all Mission015 work).

### 5. Dependency audit — IMPROVED

The original archive recorded `npm audit` results without identifying the
affected packages or confirming dev-only status.

**Correction:** Ran full dependency tree analysis. Both vulnerabilities are
transitive dev-only:

| Package | Severity | Path | Dev-only? |
|---------|----------|------|-----------|
| cross-spawn@7.0.6 | critical | eslint → cross-spawn | YES (eslint is devDep) |
| minimatch@11.0.9 | low | eslint-config-next → @typescript-eslint → minimatch | YES (eslint-config-next is devDep) |

Neither affects shipped production code. Not auto-fixed per constraints.

## Validation summary

| Check | Result |
|-------|--------|
| TypeScript typecheck | PASS (exit 0) |
| ESLint | PASS (0 errors, 3 cosmetic warnings, exit 0) |
| Full test suite | 90 files / 1110 tests PASS |
| Mission015 tests | 14 files / 190 tests PASS |
| Mission006+007 regression | 11 files / 375 tests PASS |
| Production build | PASS (exit 0) |
| Dependency audit | 2 transitive dev-only (documented) |
| Benchmark capacity invariant | PASS (all modes) |
| Protected hash (3x) | EXACT MATCH |
| Migration inventory | 40 files, digest unchanged |

## Remaining blockers

- **Production persistence blocked** — requires governed DB migration
  (40-vs-50 migration discrepancy unresolved).
- **Provider activation blocked** — all permission dimensions UNKNOWN
  (fail closed) for all providers.
- **No production deployment** — not deployed, not pushed, not merged.

## Verdict

**READY FOR INDEPENDENT REVIEW.** All identified defects have been corrected
or documented. The evidence package is complete and independently
verifiable. This is NOT acceptance, and does NOT authorize Mission016.
