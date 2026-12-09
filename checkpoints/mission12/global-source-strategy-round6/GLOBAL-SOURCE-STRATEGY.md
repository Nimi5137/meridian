# Mission012 — Global Source Strategy (Round-4 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified classifications; original research 2026-11-21. **READ-ONLY research and planning. Not legal advice. Mission012 is NOT claimed complete or accepted.**

## 1. Core strategy

Meridian builds a global job-data supply **primarily from a small number of genuinely rights-clear sources (Category A), with conditional (Category B) and technical-potential (Category C) sources that must be cleared before their volume counts**. Only **3 of 49** inventoried sources have established **legal permission**; **none has been operationally onboarded or production-verified**. Board-token discovery remains a key asset for identifying employer ATS feeds, but ATS volume is **not** legally cleared supply until employer permissions are obtained.

## 2. Four-tier source strategy (aligned to supply categories)

| Tier | Supply category | Sources | Use |
|------|----------------|---------|-----|
| **T1** | A — Legally cleared | USAJOBS, Sweden JobTech, NAV | Legal permission established; **operational eligibility and production verification NOT yet verified**. Complete onboarding before activation. |
| **T2** | B — Conditional, licensed reach | Adzuna, Careerjet (paid), CleanJobData, Jooble, JobKorea, Job Market Finland | Reach after written approval / commercial licence (**not guaranteed obtainable**). |
| **T3** | B — Conditional, negotiated | Indeed, LinkedIn, iCIMS, StepStone, SEEK, ZipRecruiter, Jobvite, etc. | Reach only via partner/closed-platform agreements (**not secured, not guaranteed**). |
| **T4** | C — Technical potential / gap-fill | ATS platforms, remote boards, regional boards, aggregators | Technical discovery research only; **not** legally cleared supply. |

## 3. Rights standard

A source is counted as **legally cleared supply** only when **commercial access, storage, display and republication** permissions are **supported by authoritative evidence**. A public endpoint, a free key, a documentation page or a paid subscription is **not** proof of commercial redistribution rights. **Own-service republication permission is not an unrestricted data redistribution licence.** Where evidence does not establish a right, it is marked `Unclear` or `Conditional`, never assumed.

## 4. AI-eligible supply (Round-4) — legal republication ≠ AI enrichment

Legal permission to republish and display is **not** the same as permission to run AI enrichment. The three Category A sources split into three supply buckets:

| Bucket | Sources | Count | AI enrichment |
|--------|---------|-------|---------------|
| **Rights-cleared republication supply** | USAJOBS, Sweden JobTech, NAV | 3 | Mixed — USAJOBS + Sweden AI-cleared; **NAV AI restricted** |
| **Explicitly AI-cleared supply** | USAJOBS, Sweden JobTech | 2 | **Included** — explicit AI permission, pending onboarding + production verification |
| **Conditional AI supply** | NAV | 1 | **Excluded** until NAV confirms AI-processing scope |

**The conservative (rights-cleared) scenario must not imply that all three sources are cleared for the complete acquire → store → AI-enrich → display workflow.** Only USAJOBS and Sweden JobTech are AI-cleared; NAV AI enrichment is excluded until clarification. **No source whose AI permission is `Conditional`, `Unclear` or prohibited is silently AI-enriched.** The source-rights classification is not changed to make the cost model easier.

## 5. NAV correction (Round-3/4) — permission boundaries

NAV / Arbeidsplassen is **not MIT-licensed**. Its job data is governed by **contractual API terms**: free of charge, consumers may **republish and display** job ads on their **own services** and use them for **statistical/analytical** purposes, subject to mandatory immediate removal of inactive ads, immediate update of changed ads, direct deep-linking, personal-data compliance, and consumer registration with written acceptance + private token.

**Three distinct concepts:**
- **Legal permission** — established by the published terms.
- **Operational eligibility** — **NOT verified** (Meridian has not registered, accepted terms, or obtained a production private token).
- **Production verification** — **NOT verified** (no production authentication or collection).

**Permission split:** user-facing republication on own service = `Yes`; third-party sublicensing/redistribution = `Unclear`. **AI processing = `Conditional`** — statistical/analytical use is explicit, but generative-AI/LLM enrichment is not expressly named; NAV must not be sent through AI enrichment without confirmation. AI enrichment ≠ model training.

NAV remains **Category A** for legal permission, but is **not** described as operationally activated, and is **not** AI-enriched until its scope is confirmed.

## 6. Volume discipline (Round-4, recalculated)

**Central assumptions: overlap = 0.55 (deduplication multiplier 1 − 0.55 = 0.45); freshness retention = 0.65; central yield = 0.45 × 0.65 = 0.2925.** All three scenarios use the same central assumptions.

| Scenario | Categories / sources | Gross (basis) | Active unique | Type |
|----------|----------------------|---------------|---------------|------|
| **Rights-cleared republication (A)** | `usajobs`, `sweden_jobtech`, `norway_nav` (3) | 0.45M (hypothetical placeholder) | **131,625** | Rights-cleared (partial AI) |
| **Conditional / licensed (A + licensed B)** | A (3) + `adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata` (9) | 1.94M (hypothetical) | **565,987.5 ≈ 566,000** | Conditional |
| **Technical potential (all 49)** | A + B + C (49) | 4.2M (hypothetical) | **1,228,500** | Technical-only |

- **Rights-cleared (Category A only):** gross volume **unquantified**; the 450,000 and its 131,625 output are **hypothetical planning placeholders**, not estimates of real inventory.
- **Conditional / licensed (A + licensed B):** ~566,000 — **conditional/technical**, not legally cleared.
- **Technical potential (all 49):** ~1,228,500 — **technical potential only**, not a licensed production scenario.
- **NAV AI enrichment is excluded** from all scenarios until NAV's AI-processing scope is confirmed.
- **1M** is **not demonstrated** by the realistic conditional scenario (~566,000); requires ~3.42M gross central (~2.86M–4.55M range). Reachable only under optimistic assumptions + empirical validation.
- **5M / 10M** are **not demonstrated by the current inventory**; no credible, evidenced supply path is established; they would require much larger coverage and agreements not currently secured. **Not claimed impossible.**

## 7. Recommended sequencing

1. **Phase A:** complete onboarding for the three Category A sources (NAV registration + terms acceptance + private token; USAJOBS/Sweden API keys); confirm NAV's AI-processing scope; **measure** real legally cleared volume and empirical overlap/freshness rates.
2. **Phase B:** secure the highest-value Category B written approvals/licences (not guaranteed); re-model volume.
3. **Phase C:** pursue negotiated Category B agreements (closed-platform partnerships) for reach.
4. **Phase D:** treat Category C as technical discovery only; convert to cleared supply via employer permissions as feasible.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
