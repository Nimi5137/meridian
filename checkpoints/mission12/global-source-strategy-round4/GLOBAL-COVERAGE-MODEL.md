# Mission012 — Global Coverage Model (Round-4 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified assumptions; original calibration 2026-11-21. This is a **model**, not measured data. Provider **total listing counts** are marketing claims and are **not** treated as unique active listings accessible to Meridian.

**Round-4 change:** all scenario arithmetic recalculated and reconciled; AI-eligible supply separated from legal republication supply; every scenario states its own overlap, freshness retention, yield, formula output, AI-enrichment inclusion, and operational/onboarding dependencies.

## 1. The formula

```
active_unique = gross × (1 − overlap) × freshness_retention
```

- **gross** = gross distinct source records in the scenario window.
- **overlap** = blended duplicate fraction (not pairwise subtraction; avoids double-counting 3-way+ duplicates).
- **freshness_retention** = fraction of deduplicated records still active at measurement time.

### 1.1 Central assumptions (explicit, self-consistent)

| Assumption | Value | Meaning |
|-----------|-------|---------|
| **overlap** (duplicate fraction) | **0.55** | 55% of gross records are duplicates across sources |
| **deduplication retention (1 − overlap)** | **0.45** | 45% of gross records survive deduplication |
| **freshness_retention** | **0.65** | 65% of deduplicated records remain active |
| **central yield** | **0.2925** | 0.45 × 0.65 |

> **Terminology note (Round-4):** the formula multiplier is **(1 − overlap) = 0.45**, i.e. **overlap = 0.55**. Round-3 used the correct multiplier (0.45) in its calculations but labeled the assumption ambiguously as "overlap (0.55)" in one place and "0.45" elsewhere. Round 4 fixes the labeling so that **overlap = 0.55** and the deduplication multiplier **(1 − overlap) = 0.45** are both explicit. **All three scenarios use the same central overlap (0.55) and freshness (0.65)**.

The model distinguishes: gross observations → gross distinct source records → unique canonical jobs → currently active → verified-active → stale/closed. **Monthly acquisition flow ≠ current active inventory stock**; only the latter is modeled.

## 2. AI-eligible supply (separated from legal republication)

Legal permission to republish and display is **not** the same as permission to run AI enrichment. The three Category A sources split into three distinct supply buckets:

| Bucket | Sources | Count | AI enrichment | Basis |
|--------|---------|-------|---------------|-------|
| **A. Rights-cleared republication supply** | USAJOBS, Sweden JobTech, NAV | 3 | Mixed — see B and C | All three have legal permission to republish/display on Meridian's own service. **NAV's AI restriction is visible:** NAV AI enrichment is **not** permitted until clarification. |
| **B. Explicitly AI-cleared supply** | USAJOBS, Sweden JobTech | 2 | **Included** — explicit AI-processing permission | USAJOBS (open licence) and Sweden JobTech (CC0 1.0) have explicit AI-processing permission in this research. Pending operational onboarding and production verification. |
| **C. Conditional AI supply** | NAV | 1 | **Excluded** until clarification | NAV AI processing is `Conditional` (statistical/analytical use explicit; generative-AI/LLM enrichment not expressly named). NAV may be used for permitted activities but **must not** be AI-enriched until its AI-processing scope is confirmed. |

**No source whose AI-processing permission is `Conditional`, `Unclear` or prohibited is silently included in AI enrichment.**

## 3. Scenarios — exact composition and arithmetic

### Scenario 1 — Rights-cleared republication (Category A only)

| Attribute | Value |
|-----------|-------|
| **Source categories** | A — Legally cleared only |
| **Source IDs** | `usajobs`, `sweden_jobtech`, `norway_nav` (3 sources) |
| **Legal status** | **Rights-cleared** (legal permission established by published terms). **Operational eligibility and production verification are NOT verified** for any of the three. |
| **Scenario type** | **Rights-cleared** (legal republication); **not** fully AI-cleared |
| **AI enrichment legally included?** | **Partial.** Only the explicitly AI-cleared subset (USAJOBS, Sweden JobTech) may be AI-enriched. **NAV AI enrichment is EXCLUDED** until NAV's AI-processing scope is confirmed. |
| **Gross planning assumption** | **450,000 — hypothetical planning placeholder** (no source-specific evidence; NOT a measured estimate) |
| **Overlap assumption** | 0.55 (deduplication multiplier 1 − 0.55 = 0.45) |
| **Freshness-retention assumption** | 0.65 |
| **Yield** | 0.45 × 0.65 = 0.2925 |
| **Active-unique output** | 450,000 × 0.45 × 0.65 = **131,625** |
| **Operational / onboarding dependencies** | NAV: consumer registration + written terms acceptance + production private JWT token. USAJOBS: API key registration. Sweden JobTech: API key / keyless access. Production authentication and collection **not yet performed** for any source. |

**The 450,000 is a hypothetical planning placeholder, not an estimate of actual available Category A listings.** Actual Category A volume remains **unquantified** and must be measured empirically. The ~131,625 output is a **planning placeholder**, not an estimate of real inventory.

### Scenario 2 — Conditional / licensed (Category A + licensed Category B)

| Attribute | Value |
|-----------|-------|
| **Source categories** | A + selected licensed Category B (the 6 AVAILABLE-APPROVAL-REQUIRED sources) |
| **Source IDs** | `usajobs`, `sweden_jobtech`, `norway_nav` + `adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata` (9 sources) |
| **Legal status** | **Conditional on future agreements.** Not currently rights-cleared. Excludes the 12 RESTRICTED sources (need negotiated partner agreements not secured) and all Category C. |
| **Scenario type** | **Conditional** (licensed supply, not legally cleared) |
| **AI enrichment legally included?** | **Only the explicitly AI-cleared subset (USAJOBS, Sweden JobTech).** NAV AI enrichment **EXCLUDED**. Category B AI scope depends on each source's own licence; none is assumed AI-cleared without written approval. |
| **Gross planning assumption** | **1,935,000 — hypothetical planning assumption** (no source-specific evidence) |
| **Overlap assumption** | 0.55 (deduplication multiplier 0.45) |
| **Freshness-retention assumption** | 0.65 |
| **Yield** | 0.2925 |
| **Active-unique output** | 1,935,000 × 0.45 × 0.65 = **565,987.5 ≈ 566,000** |
| **Operational / onboarding dependencies** | All 9 sources require operational eligibility (credentials/registration). Category B sources additionally require **written approval / commercial licence not yet secured**. NAV requires registration + terms acceptance + private token; NAV AI scope must be confirmed before any NAV enrichment. |

### Scenario 3 — Technical potential (full inventory, includes Category C)

| Attribute | Value |
|-----------|-------|
| **Source categories** | A + B + C (all 49 sources) |
| **Source IDs** | all 49 inventoried sources |
| **Legal status** | **Technical potential ONLY — NOT a licensed production scenario.** Includes Category C sources whose commercial rights are unclear. |
| **Scenario type** | **Technical-only** (not legally usable production supply) |
| **AI enrichment legally included?** | **Only the explicitly AI-cleared subset (USAJOBS, Sweden JobTech).** NAV AI enrichment **EXCLUDED**. Category B/C AI scope not established; no source is silently AI-enriched. |
| **Gross planning assumption** | **4,200,000 — hypothetical planning assumption** (no source-specific evidence) |
| **Overlap assumption** | 0.55 (deduplication multiplier 0.45) |
| **Freshness-retention assumption** | 0.65 |
| **Yield** | 0.2925 |
| **Active-unique output** | 4,200,000 × 0.45 × 0.65 = **1,228,500** |
| **Operational / onboarding dependencies** | All 49 sources require operational eligibility; Category B requires approvals/licences; Category C requires employer/permission clearance. None secured. |

**Category C sources are never included in a legally usable or licensed production-supply estimate.** Scenario 3 is labeled strictly as technical potential.

## 4. Scenario summary table

| Scenario | Categories / sources | Legal status | Type | Gross (basis) | Overlap | Freshness | Yield | Active unique | AI enrichment included |
|----------|----------------------|--------------|------|---------------|---------|-----------|-------|---------------|------------------------|
| 1 Rights-cleared republication | A (3) | Rights-cleared; ops not verified | Rights-cleared (partial AI) | 0.45M (hypothetical placeholder) | 0.55 | 0.65 | 0.2925 | **131,625** | USAJOBS + Sweden only; NAV excluded |
| 2 Conditional / licensed | A + licensed B (9) | Conditional on future agreements | Conditional | 1.94M (hypothetical) | 0.55 | 0.65 | 0.2925 | **565,987.5 ≈ 566,000** | USAJOBS + Sweden only; NAV excluded |
| 3 Technical potential | A + B + C (49) | Technical potential only | Technical-only | 4.2M (hypothetical) | 0.55 | 0.65 | 0.2925 | **1,228,500** | USAJOBS + Sweden only; NAV excluded |

## 5. Gross-volume basis (explicit)

**Every gross-volume figure in this model is a hypothetical planning assumption with no source-specific evidence.** No source's actual available listing volume has been measured or authoritatively published for this inventory. The figures exist only to exercise the formula transparently. They are **not estimates of actual available listings** and **not empirical validation**.

## 6. Required gross volume for 1M / 5M / 10M

Using central yield `(1 − overlap) × freshness_retention = 0.45 × 0.65 = 0.2925`:

| Target | Required gross distinct records | Basis |
|--------|-------------------------------|-------|
| 1M | **~3.42M** | central yield |
| 5M | **~17.1M** | central yield |
| 10M | **~34.2M** | central yield |

**1M sensitivity range** (dedup retention 0.40–0.50 × freshness 0.55–0.70):
- Best case: 0.50 × 0.70 = 0.35 → 1M / 0.35 = **~2.86M gross**
- Worst case: 0.40 × 0.55 = 0.22 → 1M / 0.22 = **~4.55M gross**
- Central: **~3.42M gross**

## 7. Corrected 1M / 5M / 10M conclusions (Round-4)

- **1M:** the realistic **conditional** scenario uses ~1.94M gross and yields ~566,000 active-unique. 1M requires **~3.42M gross** at central yield (~2.86M–4.55M across the sensitivity range). **The current realistic gross estimate does NOT demonstrate that 1M is achievable.** 1M is reachable only under optimistic assumptions **and** empirical validation; it is **not** supported by central assumptions. Additional supply needed to reach 1M from the conditional scenario: **+434,012.5 active-unique** (≈ **+1.48M gross** at central yield).
- **5M:** requires ~17.1M gross. **Not demonstrated by the current inventory; no credible, evidenced supply path established in this research; would require much larger source coverage and agreements not currently secured.** (Not claimed impossible — the research does not establish a complete worldwide source universe or the maximum volume available through future agreements.)
- **10M:** requires ~34.2M gross. **Not demonstrated by the current inventory; no credible, evidenced supply path established in this research; would require much larger source coverage and agreements not currently secured.**

**1M is not called reachable merely because a theoretical scenario can be constructed.** 5M/10M are qualified, not declared impossible.

## 8. ATS board rights (unchanged in substance)

ATS platforms expose **public technical access** to employer-published postings. This is **not** commercial rights. For each ATS source distinguish: public technical access (often Yes) ≠ employer authorization (not established) ≠ commercial storage (Unclear) ≠ user-facing display (Unclear) ≠ redistribution (Unclear). **ATS boards are not counted as commercially usable simply because their endpoints work**; they are Category C unless an employer-specific permission is obtained. **No gross-volume assumption is made from invented board counts.**

## 9. Assumptions and limitations

- **Overlap (0.55)** and **freshness retention (0.65)** are **assumptions with sensitivity ranges, not measured**. They must be validated empirically.
- All gross volumes are **hypothetical planning assumptions**, not measured inventory.
- **No empirical validation is claimed.** No live crawl or real listing acquisition was performed.
- Legally cleared (Category A) volume is **unquantified** pending measurement.
- **NAV AI enrichment is excluded** from all scenarios until NAV's AI-processing scope is confirmed.
- **Mission012 is NOT claimed complete or accepted.**
