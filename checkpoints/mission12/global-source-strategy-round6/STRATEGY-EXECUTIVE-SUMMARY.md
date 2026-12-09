# Mission012 — Strategy Executive Summary (Round-4 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified classifications; original research 2026-11-21. **READ-ONLY research and planning. Mission012 is NOT claimed complete or accepted. No implementation has been started.**

## 1. Headline

**How many real job listings can Meridian legally acquire, store, enrich and show to paying users today?**

**Three sources** have established **legal permission** today — **USAJOBS, Sweden JobTech (CC0) and NAV (contractual API terms)**. However, **legal permission is not the same as operational readiness**: Meridian has **not** completed onboarding (registration, terms acceptance, private token) and has **not** production-verified collection for **any** source. The **legally cleared active-unique volume cannot yet be reliably quantified** — no authoritative listing-volume figure exists for the three Category A sources, and none is invented. It must be measured empirically.

**Not all three Category A sources are cleared for the complete acquire → store → AI-enrich → display workflow:** USAJOBS and Sweden JobTech have explicit AI-processing permission; **NAV's AI processing is `Conditional`** (statistical/analytical use explicit; generative-AI/LLM enrichment not expressly named) and must not proceed without NAV confirmation.

## 2. Corrected source totals (49 sources)

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | **3** |
| AVAILABLE, APPROVAL REQUIRED | **6** |
| PUBLIC ACCESS, RIGHTS UNCLEAR | **26** |
| RESTRICTED | **12** |
| UNVERIFIED | **2** |
| **Total** | **49** |

**Supply categories:** A — Legally cleared **3**; B — Conditional supply **18**; C — Technical potential **28**.

## 3. Corrected permission totals

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| **User-facing republication** | **4** | **11** | **28** | **6** |
| **Third-party redistribution / sublicensing** | **2** | **17** | **28** | **2** |
| AI processing | 2 | 7 | 36 | 4 |

**Separate counts (Round-3/4):**
- **4 sources** have explicit permission for commercial in-service republication/display (USAJOBS, Sweden, NAV, Job Market Finland).
- **2 sources** have explicit AI-processing permission (USAJOBS, Sweden). **NAV is `Conditional`.**

## 4. AI-eligible supply (Round-4)

Legal republication permission is separated from full AI-enrichment eligibility:

| Bucket | Sources | Count | AI enrichment |
|--------|---------|-------|---------------|
| **Rights-cleared republication supply** | USAJOBS, Sweden JobTech, NAV | 3 | Mixed — USAJOBS + Sweden AI-cleared; **NAV AI restricted** |
| **Explicitly AI-cleared supply** | USAJOBS, Sweden JobTech | 2 | **Included** — explicit AI permission, pending onboarding + production verification |
| **Conditional AI supply** | NAV | 1 | **Excluded** until NAV confirms AI-processing scope |

## 5. Corrected onboarding totals

| Onboarding field | Yes | No | Unclear |
|---|---|---|---|
| Discretionary approval required (licence / partner agreement) | **20** | 27 | 2 |
| Terms acceptance required (written acceptance of published terms) | **45** | 1 | 3 |
| Credentials / registration required | **25** | 19 | 5 |

**Operational eligibility:** Not verified for all 49. **Production verification:** Not verified for all 49. Meridian has **not** registered or authenticated with any source.

**NAV:** written acceptance of terms and private-token registration are **prerequisites, not discretionary commercial approval** (`discretionary_approval_required = No`). **Category B restricted sources are not guaranteed obtainable** — a future partner agreement or new licence would be needed and is not secured.

## 6. Volume scenarios — exact composition and arithmetic

**Central assumptions: overlap = 0.55 (deduplication multiplier 1 − 0.55 = 0.45); freshness retention = 0.65; central yield = 0.45 × 0.65 = 0.2925.** All three scenarios use the same central assumptions.

| Scenario | Categories / source IDs | Legal status | Type | Gross (basis) | Overlap | Freshness | Active unique | AI enrichment included |
|----------|-------------------------|--------------|------|---------------|---------|-----------|---------------|------------------------|
| **1 Rights-cleared republication** | A: `usajobs`, `sweden_jobtech`, `norway_nav` | Rights-cleared; ops not verified | Rights-cleared (partial AI) | 0.45M (hypothetical placeholder) | 0.55 | 0.65 | **131,625** | USAJOBS + Sweden only; NAV excluded |
| **2 Conditional / licensed** | A (3) + licensed B: `adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata` | Conditional on future agreements | Conditional | 1.94M (hypothetical) | 0.55 | 0.65 | **565,987.5 ≈ 566,000** | USAJOBS + Sweden only; NAV excluded |
| **3 Technical potential** | A + B + C (all 49) | **Technical potential only** | Technical-only | 4.2M (hypothetical) | 0.55 | 0.65 | **1,228,500** | USAJOBS + Sweden only; NAV excluded |

- **All gross volumes are hypothetical planning assumptions** with no source-specific evidence — **not estimates of actual available listings**.
- **Category C is never in a legally usable / licensed production estimate.** Scenario 3 is technical potential only.
- The realistic **conditional** ~566,000 is retained only as a conditional/technical scenario; its sources require agreements Meridian does not have.
- **NAV AI enrichment is excluded from all scenarios** until NAV's AI-processing scope is confirmed.

## 7. Corrected 1M / 5M / 10M conclusions

- **1M** requires **~2.86M–4.55M gross** (**~3.42M central**, yield 0.2925). The current realistic ~1.94M gross (~566,000 active-unique) **does NOT demonstrate 1M is achievable.** 1M is reachable only under optimistic assumptions **and** empirical validation. **Not called reachable.** Additional supply needed: **+434,012.5 active-unique** (≈ **+1.48M gross**).
- **5M** (~17.1M gross): **not demonstrated by the current inventory; no credible, evidenced supply path established in this research; would require much larger source coverage and agreements not currently secured.**
- **10M** (~34.2M gross): same qualified conclusion. **Not claimed impossible** — the research does not establish a complete worldwide source universe or maximum future-agreement volume.

## 8. Economics (one-time vs recurring)

| Scenario | One-time | Recurring monthly |
|----------|----------|------------------|
| Conservative (rights-cleared republication) | ~$600 – $6,100 | ~$50 – $1,000 |
| Realistic (conditional / licensed) | ~$1,100 – $10,300 | ~$1,700 – $10,400 |
| Aggressive (technical potential) | ~$2,400 – $26,100 | ~$7,500 – $44,000 |

One-time enrichment/backfill is **not** in the recurring run-rate. Costs are mapped to supply categories; **no source is guaranteed supply while its licence is unapproved**. **AI token cost includes only the explicitly AI-cleared sources (USAJOBS, Sweden JobTech); NAV AI enrichment is excluded** from all baseline figures and shown only as a conditional future add-on gated on NAV confirmation. Unquoted provider prices are preserved as transparent modeled ranges.

## 9. Corrections made in Round 4

| Issue | Round-3 | Round-4 |
|-------|---------|---------|
| Scenario 1 arithmetic | superseded Round-3 figure "~0.096M" | **450,000 × 0.45 × 0.65 = 131,625** |
| Scenario 2 arithmetic | superseded Round-3 figure "566,287" | **1,935,000 × 0.45 × 0.65 = 565,987.5 ≈ 566,000** |
| Scenario 3 arithmetic | superseded Round-3 figure "1.7M" | **4,200,000 × 0.45 × 0.65 = 1,228,500** |
| Overlap labeling | Ambiguous (0.55 vs 0.45) | **overlap = 0.55; deduplication multiplier (1 − overlap) = 0.45**, explicit |
| AI-eligible supply | Conflated with legal republication | **Separated:** 3 republication, 2 AI-cleared, 1 conditional AI (NAV) |
| NAV AI cost | Not explicitly excluded | **Excluded** from baseline AI token cost; shown as conditional future add-on |
| 1M sensitivity | "~2.2M–5.2M" | **~2.86M–4.55M** (recalculated) |
| Additional supply to 1M | "+0.44M / +1.5M" | **+434,012.5 active-unique / +1.48M gross** |

## 10. Main legal blockers

- Public/employer ATS data does **not** grant commercial redistribution rights (Category C until cleared).
- Free job APIs restrict storage, commercial use, redistribution and AI training.
- **No aggregator** grants redistribution of underlying content.
- Written approvals mandatory for several (e.g. Job Market Finland KEHA); several prohibit commercial use (LoopCV, Saramin).
- **NAV AI-processing scope** must be confirmed before AI enrichment.

## 11. Remaining unknowns

- Legally cleared active-unique volume (must be measured for the 3 Category A sources).
- NAV AI-processing scope (pending confirmation); NAV third-party sublicensing (unclear).
- Operational eligibility / production verification for **all** sources (not verified).
- Redistribution/sublicensing for all non-verified sources.
- 4 sources with `unknown` last-verified date (InfoJobs, SEPE, JobKorea, Jobindex).
- Overlap and freshness rates are assumptions, not measured.

## 12. Recommendation

Proceed with **Phase A**: complete onboarding for the three Category A sources (NAV registration + terms acceptance + private token; USAJOBS and Sweden API keys), **measure** the real legally cleared volume and empirical overlap/freshness rates, and **confirm NAV's AI-processing scope** before any AI enrichment. Grow the number through **Category B** written approvals/licences and **negotiated agreements**, not by assuming rights-unclear sources are usable.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
