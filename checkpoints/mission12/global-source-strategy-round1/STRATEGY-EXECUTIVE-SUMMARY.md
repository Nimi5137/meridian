# Mission012 — Global Job Data Acquisition Strategy — Executive Summary (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC) for re-verified classifications; original research 2026-11-21. **READ-ONLY research and planning.** **Mission012 is NOT claimed complete or accepted. No implementation has been started.**

## 1. The one-paragraph answer

Meridian can build a credible global job-data supply **primarily from employer ATS public feeds (volume) plus a small number of genuinely rights-clear sources (USAJOBS, Sweden JobTech, Norway NAV)**, with licensed distribution APIs and regional boards as reach/gap-fill. After correcting the source-rights classifications, **only 3 of 49 inventoried sources have genuinely verified commercial permissions**; most free APIs restrict storage/redistribution, and **no aggregator grants redistribution of underlying content**. Corrected modeling shows the **realistic scenario yields ~0.56M active unique listings — below the 1M target**; 1M is reachable only under optimistic assumptions and empirical validation, and **5M/10M are not reachable** from self-serve/partner sources alone.

## 2. Source inventory — corrected status totals (49 sources)

| Status | Count |
|--------|-------|
| **VERIFIED COMMERCIAL ACCESS** | **3** (USAJOBS, Sweden JobTech, Norway NAV) |
| **AVAILABLE, APPROVAL REQUIRED** | **6** (Adzuna, Jooble, Careerjet, JobKorea, Job Market Finland, CleanJobData) |
| **PUBLIC ACCESS, RIGHTS UNCLEAR** | **26** |
| **RESTRICTED** | **12** (Indeed, LinkedIn, ZipRecruiter, iCIMS, Jobvite, StepStone, InfoJobs, Naukri, SEEK/JobStreet, Saramin, Mynavi, LoopCV) |
| **UNVERIFIED** | **2** (SEPE, Jobindex) |

- **Sources with genuinely verified commercial permissions:** **3**.
- **Sources requiring written approval:** **17**.
- **Sources with unresolved redistribution rights:** **46** (redistribution explicitly permitted for only 3; explicitly prohibited or unclear for the rest).
- **Sources with API access verified:** 35 (31 fully + 2 undocumented + 1 per-customer + 1 credential-gated).

## 3. What changed and why (corrections)

| Prior claim | Corrected position |
|-------------|--------------------|
| 8 sources "VERIFIED COMMERCIAL ACCESS" | **3** genuinely verified. Adzuna (licence required), Reed (commercial copying barred), The Muse (revocable/non-sublicensable), and the three aggregators (LoopCV/JobsPipe/CleanJobData — no redistribution of underlying content) were **downgraded**. |
| Nordic APIs "verified commercial" (third-party evidence) | **Sweden JobTech (CC0)** and **Norway NAV (MIT)** confirmed via official sources; **Finland Job Market Finland** is **approval-required** (KEHA; no forwarding to third parties). |
| 1M "reachable" | Realistic scenario corrected to **~0.56M**; 1M requires **~2.2M–5.2M gross** (optimistic–central–pessimistic) and is **not** supported by central assumptions. |
| ATS feeds = "strongest rights position" | **Overstated.** Public accessibility ≠ commercial redistribution rights. ATS feeds are **rights unclear**, pending per-employer/platform terms. |
| Ingestion "production-ready" | **Not production-ready.** Schema proposed-not-applied; hosted DB and external provider access unverified; no real listings collected. |

## 4. Best initial opportunities (corrected)

1. **USAJOBS** (US federal; open licence; redistributable) — verified.
2. **Sweden JobTech** (CC0; redistributable) — verified.
3. **Norway NAV** (MIT; redistributable) — verified.
4. **Employer ATS public feeds** (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor) — highest unique volume, but **rights unclear**; treat as volume source pending terms review.
5. **Adzuna / Careerjet (paid) / CleanJobData (paid)** — licensed reach, **approval required**.

## 5. Corrected coverage model (see `GLOBAL-COVERAGE-MODEL.md`)

Formula: `active_unique = gross_collected × (1 − overlap_rate) × freshness_retention`.

| Scenario | Gross | Overlap | Freshness | **Active unique** |
|----------|-------|---------|-----------|-------------------|
| Conservative | ~290k | 45% | 60% | **~96k** |
| Realistic | ~1.94M | 55% | 65% | **~566k** |
| Aggressive | ~6.0M | 60% | 70% | **~1.7M** |

- **1M:** requires **~3.42M gross** (central yield) → **reachable only under optimistic assumptions**, needs empirical validation.
- **5M:** requires **~17.1M gross** → **not achievable** from self-serve/partner sources.
- **10M:** requires **~34.2M gross** → **not achievable** from accessible sources.

## 6. Corrected economics (see `INFRASTRUCTURE-AND-ECONOMICS.md`)

| Scenario | One-time (initial) | Recurring monthly |
|----------|--------------------|-------------------|
| Conservative (~96k) | ~$600–$6,100 | **~$50–$1,000** |
| Realistic (~566k) | ~$1,100–$10,300 | **~$1,700–$10,400** |
| Aggressive (~1.7M) | ~$2,400–$26,100 | **~$7,500–$44,000** |

One-time costs (initial enrichment, indexing, import, infra setup, legal/onboarding) are **separate** from recurring run-rate. Provider quotes are **not published**; figures are **modeled**, not vendor quotes.

## 7. Main legal blockers

- **Indeed, LinkedIn, ZipRecruiter, SEEK/JobStreet** have **no read API** (write-only/partner-closed).
- **Free APIs generally prohibit** commercial storing/aggregating/redistributing/AI-training (Adzuna, Careerjet free, LoopCV, Remotive, Arbeitnow, The Muse).
- **ATS feeds** are public but grant **no established commercial storage/display/redistribution rights**.
- **Aggregator licences do not convey underlying publisher rights** (no redistribution).
- **Finland Job Market Finland** prohibits forwarding to third parties without KEHA permission.
- **Scraping is not automatically permitted.** **NOT legal advice.**

## 8. Architecture (corrected)

The ingestion engine is **implemented and locally tested** for the data model, but **not production-ready**: schema proposed-not-applied, hosted DB unverified, external provider access unverified, **no real listings collected**. The gap is **source breadth, board discovery, and operational verification**, not pipeline logic.

## 9. Recommendation for the next milestone

**Phase A — Source Foundations**, with a measurable first milestone of **~100k verified-active listings**: (1) board-token discovery worker + registry; (2) missing ATS adapters; (3) USAJOBS + Sweden JobTech + Norway NAV adapters (the three verified-commercial sources) plus Adzuna/Careerjet/CleanJobData adapters; (4) provider-rights metadata in the registry. **Acceptance criterion:** real on-going collection from N sources with **measured** active-unique counts, dedupe ratios, and freshness — replacing every modeled assumption with measured data before committing scale spend.

**Remaining unknowns:** true ATS board discoverability; measured overlap/retention rates; negotiated terms for Adzuna/Jooble/Talent.com/ZipRecruiter; China/Africa feasibility; SEPE/Jobindex status.
