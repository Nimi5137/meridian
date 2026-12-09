# Mission012 — Global Coverage Model (Round-3 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified assumptions; original calibration 2026-11-21. This is a **model**, not measured data. Provider **total listing counts** are marketing claims and are **not** treated as unique active listings accessible to Meridian.

**Round-3 change:** every scenario now lists its **exact source composition**, distinguishes **rights-cleared / conditional / technical-only**, and labels every gross-volume figure as a **hypothetical planning assumption** (no source-specific volume evidence exists).

## 1. The formula

```
active_unique = gross × (1 − overlap) × freshness_retention
```

- **gross** = gross distinct source records in the scenario window.
- **overlap** = blended duplicate fraction (not pairwise subtraction; avoids double-counting 3-way+ duplicates).
- **freshness_retention** = fraction of deduplicated records still active at measurement time.

The model distinguishes: gross observations → gross distinct source records → unique canonical jobs → currently active → verified-active → stale/closed. **Monthly acquisition flow ≠ current active inventory stock**; only the latter is modeled.

## 2. Scenarios — exact source composition and legal status

### Scenario 1 — Rights-cleared (Category A only)

| Attribute | Value |
|-----------|-------|
| **Source categories** | A — Legally cleared only |
| **Source IDs** | `usajobs`, `sweden_jobtech`, `norway_nav` (3 sources) |
| **Legal status** | **Rights-cleared** (legal permission established by published terms). **Operational eligibility and production verification are NOT verified** for any of the three. |
| **Gross volume** | **Unquantified.** No authoritative listing-volume figure exists for USAJOBS, NAV or JobTech. |
| **Active unique** | **Not reliably quantified.** |

**Resolution of the prior contradiction:** the earlier conservative scenario assigned 450,000 gross while also stating Category A volume was unquantified. That contradiction is resolved here: the 450k is a **hypothetical planning placeholder**, **not** an estimate of actual available Category A listings. For planning illustration only, a hypothetical 0.45M gross × 0.45 × 0.65 yields **~0.096M** active-unique; this is a **planning placeholder, not an estimate of real inventory**. Actual Category A volume remains **unquantified** and must be measured empirically.

### Scenario 2 — Conditional / licensed (Category A + licensed Category B)

| Attribute | Value |
|-----------|-------|
| **Source categories** | A + selected licensed Category B (the 6 AVAILABLE-APPROVAL-REQUIRED sources) |
| **Source IDs** | `usajobs`, `sweden_jobtech`, `norway_nav` + `adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata` (9 sources) |
| **Legal status** | **Conditional on future agreements.** Not currently rights-cleared. Excludes the 12 RESTRICTED sources (which need negotiated partner agreements not secured) and all Category C. |
| **Gross volume** | **1.94M — hypothetical planning assumption** (no source-specific evidence). |
| **Active unique** | **~0.566M** (1,935,000 × 0.45 × 0.65). **Technical/conditional scenario, not legally cleared supply.** |

### Scenario 3 — Technical potential (full inventory, includes Category C)

| Attribute | Value |
|-----------|-------|
| **Source categories** | A + B + C (all 49 sources) |
| **Source IDs** | all 49 inventoried sources |
| **Legal status** | **Technical potential ONLY — NOT a licensed production scenario.** Includes Category C sources whose commercial rights are unclear. |
| **Gross volume** | **4.2M — hypothetical planning assumption** (no source-specific evidence). |
| **Active unique** | **~1.7M** (4,200,000 × 0.45 × 0.65). **Technical potential only.** |

**Category C sources are never included in a legally usable or licensed production-supply estimate.** Scenario 3 is labeled strictly as technical potential.

## 3. Scenario summary table

| Scenario | Categories / sources | Legal status | Gross (basis) | Active unique |
|----------|----------------------|--------------|---------------|---------------|
| 1 Rights-cleared | A (3) | Rights-cleared; ops not verified | unquantified (0.45M hypothetical placeholder) | not quantified (~0.096M hypothetical) |
| 2 Conditional / licensed | A + licensed B (9) | Conditional on future agreements | 1.94M (hypothetical) | ~0.566M (conditional/technical) |
| 3 Technical potential | A + B + C (49) | Technical potential only | 4.2M (hypothetical) | ~1.7M (technical only) |

## 4. Gross-volume basis (explicit)

**Every gross-volume figure in this model is a hypothetical planning assumption with no source-specific evidence.** No source's actual available listing volume has been measured or authoritatively published for this inventory. The figures exist only to exercise the formula transparently. They are **not estimates of actual available listings** and **not empirical validation**.

## 5. Required gross volume for 1M / 5M / 10M

Using central yield `(1 − overlap) × freshness_retention = 0.45 × 0.65 = 0.2925`:

| Target | Required gross distinct records | Basis |
|--------|-------------------------------|-------|
| 1M | ~3.42M | central yield; ~2.2M–5.2M across optimistic–pessimistic ranges |
| 5M | ~17.1M | central yield |
| 10M | ~34.2M | central yield |

## 6. Corrected 1M / 5M / 10M conclusions (Round-3)

- **1M:** the realistic **conditional** scenario uses ~1.94M gross and yields ~0.566M active-unique. The optimistic sensitivity requires **~2.2M gross** to reach 1M. **The current realistic gross estimate does NOT demonstrate that 1M is achievable.** 1M is reachable only under optimistic assumptions **and** empirical validation; it is **not** supported by central assumptions. Additional supply needed to reach 1M: roughly **+0.44M active-unique** above the conditional scenario (≈ +1.5M gross at central yield).
- **5M:** requires ~17.1M gross. **Not demonstrated by the current inventory; no credible, evidenced supply path established in this research; would require much larger source coverage and agreements not currently secured.** (Not claimed impossible — the research does not establish a complete worldwide source universe or the maximum volume available through future agreements.)
- **10M:** requires ~34.2M gross. **Not demonstrated by the current inventory; no credible, evidenced supply path established in this research; would require much larger source coverage and agreements not currently secured.**

**1M is not called reachable merely because a theoretical scenario can be constructed.** 5M/10M are qualified, not declared impossible.

## 7. ATS board rights (unchanged in substance)

ATS platforms expose **public technical access** to employer-published postings. This is **not** commercial rights. For each ATS source distinguish: public technical access (often Yes) ≠ employer authorization (not established) ≠ commercial storage (Unclear) ≠ user-facing display (Unclear) ≠ redistribution (Unclear). **ATS boards are not counted as commercially usable simply because their endpoints work**; they are Category C unless an employer-specific permission is obtained. **No gross-volume assumption is made from invented board counts.**

## 8. Assumptions and limitations

- Overlap (0.55) and freshness retention (0.65) are **assumptions with sensitivity ranges, not measured**. They must be validated empirically.
- All gross volumes are **hypothetical planning assumptions**, not measured inventory.
- **No empirical validation is claimed.** No live crawl or real listing acquisition was performed.
- Legally cleared (Category A) volume is **unquantified** pending measurement.
- **Mission012 is NOT claimed complete or accepted.**
