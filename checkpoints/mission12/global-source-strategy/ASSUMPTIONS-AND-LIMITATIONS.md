# Assumptions and Limitations — Mission012 Global Source Strategy

**Research date:** 2026-11-21 (UTC). This document separates **modeled assumptions** from **verified facts** and states the limitations of this research explicitly.

## 1. Notation

- **[V]** = verified against an authoritative provider page (citation provided).
- **[A]** = modeled assumption (clearly labeled; must be validated against real data).
- **[U]** = unverified / insufficient evidence (explicitly labeled; must be confirmed with the provider/counsel).

## 2. Key modeled assumptions [A]

1. **ATS boards dominate unique volume.** Each ATS board is a distinct employer's live openings; distribution APIs/aggregators largely re-surface the same postings. This drives the coverage model but is **unvalidated** until real board counts are measured.
2. **Board counts** (1.5k / 8k / 25k / 60k across scenarios) are **discoverability estimates**, not verified. The true number of discoverable ATS boards is **unknown** and is a Phase A research question.
3. **Overlap rates** (45–60%) are **assumptions** calibrated to the syndication pattern (JSearch mirrors LinkedIn/Indeed; Talent.com aggregates employer feeds; aggregators ingest upstream boards). **Must be measured from real data.**
4. **Freshness/expiry retention** (60–70%) assumes the lifecycle model correctly closes expired/removed vacancies. **Unvalidated against real data.**
5. **AI enrichment cost per listing** (~$0.001–$0.009) uses 2026 list-price token rates and assumes content-hash gating reduces recurring enrichment by ~70–80%. Actual cost depends on model choice, caching, retries, and provider.
6. **Infrastructure sizing** (DB size, storage, search index) is modeled from typical per-record sizes; **must be validated** against real payload sizes and retention policy.
7. **Per-listing acquisition cost** is a derived ratio of modeled provider fees + crawl compute over modeled unique-active; **not a vendor quote.**

## 3. Verified facts [V] (selected)

- Adzuna default limits (25/min, 250/day, 1,000/week, 2,500/month) and licence/attribution/termination requirements [1](https://developer.adzuna.com/docs/terms_of_service).
- Indeed/LinkedIn/ZipRecruiter/Seek are **write-only or partner-closed** for reading [4](https://docs.indeed.com/legal-terms/developer-agreement) [6](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) [8](https://www.ziprecruiter.com/partner/documentation/) [38](https://jobspipe.dev/blog/jobstreet-api).
- Reed 1,000 req/day, 100/search [11](https://www.reed.co.uk/developers).
- USAJOBS Public Data redistributable for lawful commercial use [18](https://developer.usajobs.gov/apirequest/).
- Nordic official APIs (SE/NO/FI) are free and keyless [34](https://dev.to/victorforsman/how-to-find-companies-hiring-now-in-sweden-norway-and-finland-free-official-job-apis-319).
- ATS public feeds (Greenhouse/Lever/Ashby/etc.) are keyless and public [20](https://developers.greenhouse.io/job-board.html) [22](https://github.com/lever/postings-api) [23](https://api.ashbyhq.com/posting-api/job-board/).
- Supabase pricing and pgvector-included-on-all-plans [1](https://supabase.com/pricing.md) [2](https://flexprice.io/blog/supabase-pricing-breakdown).
- Meilisearch Cloud from $20/month; Typesense Cloud ~$21.60/month entry [5](https://www.meilisearch.com/pricing) [3](https://www.meilisearch.com/blog/typesense-pricing).
- LLM list prices (Haiku-class ~$0.10/$0.50 per M tokens; Sonnet-class ~$2/$10 per M) [8](https://geotoolbox.ai/blog/ai-token-cost) [9](https://bitscale.ai/blogs/ai-data-enrichment).

## 4. Unverified / unknown [U]

- **Jooble, Talent.com, ZipRecruiter** partner-program terms (negotiated, not published).
- **Careerjet** storage terms beyond the FAQ summary.
- **China** legal/technical feasibility (regulatory constraints + no public API).
- **Africa** provider terms and coverage.
- Whether **Arbeitnow's** general site terms (restricting commercial use/public display/mirroring) apply to its free API.
- **SEPE** (Spain), **Jobindex** (Denmark) API status.
- Exact **freshness** of free remote feeds beyond published delays.

## 5. Limitations of this research

1. **Terms/pricing are time-sensitive.** Checked on the research date; must be re-verified before production use.
2. **Partner programs are opaque.** Approval criteria, SLAs, and pricing are not published for several key sources.
3. **Scraping routes were not validated by access.** They are documented with their legal/ToS risk, not recommended as primary, and were **not** exercised.
4. **The coverage model is assumption-driven.** Board counts, overlap, and retention are estimates; real measurements must replace them after Phase A.
5. **No synthetic benchmark is treated as evidence of real listing availability.**
6. **This is not legal advice.** Legal conclusions require qualified counsel in each jurisdiction.
7. **Mission012 is not claimed complete or accepted.** This is a research/planning deliverable.

## 6. What would improve confidence

- **Phase A measurement:** real board-token discovery counts; real per-source active-unique counts; measured overlap; measured freshness/closure latency.
- **Provider confirmation:** written terms/approvals for Jooble, Talent.com, ZipRecruiter, StepStone, Seek.
- **Legal review:** per-source rights matrix signed off by counsel; DPIA for any personal-data handling.
