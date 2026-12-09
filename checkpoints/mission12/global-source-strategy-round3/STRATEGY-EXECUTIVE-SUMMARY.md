# Mission012 — Strategy Executive Summary (Round-3 corrected)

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

**Separate counts (Round-3):**
- **4 sources** have explicit permission for commercial in-service republication/display (USAJOBS, Sweden, NAV, Job Market Finland).
- **2 sources** have explicit AI-processing permission (USAJOBS, Sweden). **NAV is `Conditional`.**

## 4. Corrected onboarding totals

| Onboarding field | Yes | No | Unclear |
|---|---|---|---|
| Discretionary approval required (licence / partner agreement) | **20** | **27** | **2** |
| Terms acceptance required (written acceptance of published terms) | **45** | **1** | **3** |
| Credentials / registration required | **25** | **19** | **5** |

**Operational eligibility:** Not verified for all 49. **Production verification:** Not verified for all 49. Meridian has **not** registered or authenticated with any source.

**NAV:** written acceptance of terms and private-token registration are **prerequisites, not discretionary commercial approval** (`discretionary_approval_required = No`). **Category B restricted sources are not guaranteed obtainable** — a future partner agreement or new licence would be needed and is not secured.

## 5. Volume scenarios — exact composition

| Scenario | Categories / source IDs | Legal status | Gross (basis) | Active unique |
|----------|-------------------------|--------------|---------------|---------------|
| **1 Rights-cleared** | A: `usajobs`, `sweden_jobtech`, `norway_nav` | Rights-cleared; ops not verified | unquantified (0.45M hypothetical placeholder) | not quantified (~0.096M hypothetical) |
| **2 Conditional / licensed** | A (3) + licensed B: `adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata` | Conditional on future agreements | 1.94M (hypothetical) | ~0.566M (conditional/technical) |
| **3 Technical potential** | A + B + C (all 49) | **Technical potential only** | 4.2M (hypothetical) | ~1.7M (technical only) |

- **All gross volumes are hypothetical planning assumptions** with no source-specific evidence — **not estimates of actual available listings**.
- **Category C is never in a legally usable / licensed production estimate.** Scenario 3 is technical potential only.
- The realistic **conditional** ~0.566M is retained only as a conditional/technical scenario; its sources require agreements Meridian does not have.

## 6. Corrected 1M / 5M / 10M conclusions

- **1M** requires **~2.2M–5.2M gross** (~3.42M central). The current realistic ~1.94M gross **does NOT demonstrate 1M is achievable.** 1M is reachable only under optimistic assumptions **and** empirical validation. **Not called reachable.**
- **5M** (~17.1M gross): **not demonstrated by the current inventory; no credible, evidenced supply path established in this research; would require much larger source coverage and agreements not currently secured.**
- **10M** (~34.2M gross): same qualified conclusion. **Not claimed impossible** — the research does not establish a complete worldwide source universe or maximum future-agreement volume.

## 7. Economics (one-time vs recurring)

| Scenario | One-time | Recurring monthly |
|----------|----------|------------------|
| Conservative (rights-cleared) | ~$600 – $6,100 | ~$50 – $1,000 |
| Realistic (conditional / licensed) | ~$1,100 – $10,300 | ~$1,700 – $10,400 |
| Aggressive (technical potential) | ~$2,400 – $26,100 | ~$7,500 – $44,000 |

One-time enrichment/backfill is **not** in the recurring run-rate. Costs are mapped to supply categories; **no source is guaranteed supply while its licence is unapproved**. Unquoted provider prices are preserved as transparent modeled ranges.

## 8. Corrections made in Round 3

| Issue | Round-2 | Round-3 |
|-------|---------|---------|
| NAV legal vs operational | Conflated | **Legal permission** (established) separated from **operational eligibility** (not verified) and **production verification** (not verified). |
| NAV AI enrichment | `Conditional` but workflow claim broad | **Stays `Conditional`**; NAV **not** cleared for full AI-enrich workflow; AI enrichment ≠ model training. |
| Redistribution field | Single `redistribution_verified` (too broad) | **Split** into `user_facing_republication_verified` + `third_party_redistribution_or_sublicensing_verified`. NAV: own-service `Yes`, third-party `Unclear`. |
| Approval field | Single `written_approval_required` (19, included NAV) | **Split** into `discretionary_approval_required` (20), `terms_acceptance_required` (45), `credentials_registration_required` (25). NAV acceptance/registration are prerequisites, not discretionary approval. |
| Scenario composition | Contradictory (coverage vs economics) | **Exact source IDs per scenario**; rights-cleared / conditional / technical-only clearly labeled. |
| Conservative gross | 450k assigned while Category A "unquantified" | **450k labeled hypothetical planning placeholder**, not an estimate of actual listings. |
| 5M/10M | "not achievable" | **Qualified**: not demonstrated; no evidenced supply path; would require much larger coverage/agreements. Not claimed impossible. |

## 9. Main legal blockers

- Public/employer ATS data does **not** grant commercial redistribution rights (Category C until cleared).
- Free job APIs restrict storage, commercial use, redistribution and AI training.
- **No aggregator** grants redistribution of underlying content.
- Written approvals mandatory for several (e.g. Job Market Finland KEHA); several prohibit commercial use (LoopCV, Saramin).
- **NAV AI-processing scope** must be confirmed before AI enrichment.

## 10. Remaining unknowns

- Legally cleared active-unique volume (must be measured for the 3 Category A sources).
- NAV AI-processing scope (pending confirmation); NAV third-party sublicensing (unclear).
- Operational eligibility / production verification for **all** sources (not verified).
- Redistribution/sublicensing for all non-verified sources.
- 4 sources with `unknown` last-verified date (InfoJobs, SEPE, JobKorea, Jobindex).
- Overlap and freshness rates are assumptions, not measured.

## 11. Recommendation

Proceed with **Phase A**: complete onboarding for the three Category A sources (NAV registration + terms acceptance + private token; USAJOBS and Sweden API keys), **measure** the real legally cleared volume and empirical overlap/freshness rates, and **confirm NAV's AI-processing scope** before any AI enrichment. Grow the number through **Category B** written approvals/licences and **negotiated agreements**, not by assuming rights-unclear sources are usable.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
