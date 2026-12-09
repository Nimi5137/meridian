# Mission012 — Assumptions and Limitations (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC). This document separates **modeled assumptions** from **verified facts** and states limitations explicitly.

## 1. Notation

- **[V]** = verified against an authoritative provider-primary source (citation provided).
- **[A]** = modeled assumption (clearly labeled; must be validated against real data).
- **[U]** = unverified / insufficient evidence (explicitly labeled; must be confirmed).

## 2. Key modeled assumptions [A]

1. **ATS boards dominate unique volume.** Each ATS board is a distinct employer's live openings; distribution APIs/aggregators largely re-surface the same postings. **Unvalidated** until real board counts are measured.
2. **Board counts** (1.5k / 25k / 60k) are **discoverability estimates**, not verified. The true number of discoverable ATS boards is **unknown**.
3. **Overlap rates** (45–65%) are **assumptions**. The single-rate model **cannot resolve overlap structure** and pairwise subtraction **double-counts** higher-order duplicates. **Must be measured from real data.**
4. **Freshness/expiry retention** (55–70%) assumes the lifecycle model correctly closes expired/removed vacancies. **Unvalidated against real data.**
5. **AI enrichment cost per listing** (~$0.001–$0.009) uses 2026 list-price token rates and assumes content-hash gating reduces recurring enrichment by ~70–80%. Actual cost depends on model, caching, retries, provider.
6. **Infrastructure sizing** is modeled from typical per-record sizes; **must be validated** against real payload sizes and retention policy.
7. **Per-listing acquisition cost** is a derived ratio; **not a vendor quote.**

## 3. Verified facts [V] (selected)

- **Adzuna**: commercial use requires a written licence after a 14-day evaluation trial; attribution + removal on termination [1](https://developer.adzuna.com/docs/terms_of_service).
- **USAJOBS**: Public Data may be copied, stored, reformatted, adapted, analyzed, published, redistributed and used for lawful commercial/noncommercial purposes without prior approval [20](https://developer.usajobs.gov/apirequest/).
- **Sweden JobTech**: published under **CC0 1.0** — commercial reuse and redistribution permitted, no attribution required [44](https://www.jobtechdev.se/en/docs/apis/jobsearch/) [45](https://data.jobtechdev.se/dataset/job-ads).
- **Norway NAV**: feed under **MIT**, free of charge; must remove inactive/expired ads [46](https://navikt.github.io/pam-stilling-feed/).
- **Finland Job Market Finland**: display/merge in own e-service permitted; **forwarding to third parties and marketing dataset-based software prohibited without KEHA permission** [48](https://tyomarktorini.fi/en/instructions-and-support/interfaces/interfaces-for-job-postings).
- **The Muse**: limited, non-exclusive, non-sublicensable, revocable licence; no cloning; redistribution prohibited [22](https://www.themuse.com/developers/api/v2/terms).
- **LoopCV**: licence for personal, non-commercial use only; commercial/public display prohibited [26](https://www.loopcv.pro/terms/).
- **JobsPipe**: display with original link permitted; bulk resale/sublicense/redistribution prohibited [28](https://jobspipe.dev/terms).
- **CleanJobData**: Starter/Pro allow a public job board + DB sync; redistribution/AI training needs Enterprise [30](https://cleanjobdata.com/enterprise).
- **Reed**: website terms prohibit copying for commercial/business use; API-specific terms not published [12](https://www.reed.co.uk/policies).
- **Indeed/LinkedIn/ZipRecruiter/SEEK**: no public read API (write-only/partner-closed) [4](https://docs.indeed.com/legal-terms/developer-agreement) [5](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) [7](https://www.ziprecruiter.com/partner/documentation/) [54](https://jobspipe.dev/blog/jobstreet-api).
- **Supabase pricing** and **pgvector included on all plans** [60](https://supabase.com/pricing) [61](https://flexprice.io/blog/supabase-pricing-breakdown).
- **Meilisearch Cloud** from $20/month; **Typesense Cloud** ~$21.60/month entry [62](https://www.meilisearch.com/pricing) [63](https://www.meilisearch.com/blog/typesense-pricing).
- **LLM list prices** (Haiku-class ~$0.10/$0.50 per M tokens; Sonnet-class ~$2/$10 per M) [66](https://geotoolbox.ai/blog/ai-token-cost) [68](https://bitscale.ai/blogs/ai-data-enrichment).

## 4. Unverified / unknown [U]

- **Jooble, Talent.com, ZipRecruiter** partner-program terms (negotiated, not published).
- **Careerjet** paid Job Data API exact storage/redistribution terms and price (quote-only).
- **China** legal/technical feasibility (no public API; regulatory constraints).
- **Africa** provider terms and coverage.
- **SEPE (Spain), Jobindex (Denmark)** API existence/terms — `last_verified_date = unknown`.
- **InfoJobs, JobKorea** terms not located — `last_verified_date = unknown` for JobKorea.
- Whether **Arbeitnow's** general site terms apply to its free API.
- Exact **freshness** of free remote feeds beyond published delays.

## 5. Limitations of this research

1. **Terms/pricing are time-sensitive.** Checked 2026-12-06; re-verify before production.
2. **Partner programs are opaque.** Approval criteria, SLAs, and pricing are not published for several key sources.
3. **Scraping routes were not validated by access.** Documented with legal/ToS risk; **not** recommended as primary; **not** exercised.
4. **The coverage model is assumption-driven.** Board counts, overlap, and retention are estimates; real measurements must replace them after Phase A.
5. **No synthetic benchmark is treated as evidence of real listing availability.**
6. **Not legal advice.** Legal conclusions require qualified counsel per jurisdiction.
7. **Mission012 is not claimed complete or accepted.**

## 6. What would improve confidence

- **Phase A measurement:** real board-token discovery counts; real per-source active-unique counts; measured overlap; measured freshness/closure latency.
- **Provider confirmation:** written terms/approvals for Adzuna, Jooble, Talent.com, ZipRecruiter, StepStone, Seek.
- **Legal review:** per-source rights matrix signed off by counsel; DPIA for any personal-data handling.
