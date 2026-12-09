# Source Bibliography — Mission012 Global Source Strategy

**Research date:** 2026-11-21 (UTC). All URLs are provider documentation, terms, or pricing pages used as evidence for the source inventory and strategy. Each entry is cited inline in the companion documents and `SOURCE-ACQUISITION-INVENTORY.csv`.

## Job distribution APIs and aggregators

1. Adzuna — Terms of Service (limits, attribution, licence): https://developer.adzuna.com/docs/terms_of_service
2. Adzuna — Search API documentation: https://developer.adzuna.com/docs/search
3. Jooble — REST API Documentation: https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation
4. Indeed — Developer Agreement: https://docs.indeed.com/legal-terms/developer-agreement
5. Indeed API guide (retired publisher API history): https://jobspipe.dev/blog/indeed-api-key
6. LinkedIn — Job Posting API Overview (Microsoft Learn): https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview
7. LinkedIn — Job Posting API Terms: https://www.linkedin.com/legal/l/job-posting-api-terms
8. ZipRecruiter — Partner Integration Toolkit: https://www.ziprecruiter.com/partner/documentation/
9. Careerjet — FAQ (API, storage, commercial use): https://www.careerjet.com/faqs
10. Talent.com — Publisher programs: https://www.talent.com/publishers
11. Reed — Developers (API): https://www.reed.co.uk/developers
12. Reed data access notes: https://scraperly.com/scrape/reed-uk
13. Remote OK — API terms / FAQ: https://remoteok.com/api ; https://remoteok.com/faq
14. Remotive — Remote Jobs API: https://remotive.com/remote-jobs/api
15. Arbeitnow — Terms: https://www.arbeitnow.com/terms
16. JSearch (OpenWeb Ninja): https://www.openwebninja.com/api/jsearch
17. JSearch pricing (RapidAPI): https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch/pricing
18. USAJOBS — API request / terms: https://developer.usajobs.gov/apirequest/
19. The Muse — API Terms of Use: https://www.themuse.com/developers/api/v2/terms

## ATS platforms

20. Greenhouse — Job Board API: https://developers.greenhouse.io/job-board.html
21. Greenhouse API reference: https://jobspipe.dev/sources/greenhouse
22. Lever — Postings API (GitHub): https://github.com/lever/postings-api
23. Ashby — Job Postings API: https://api.ashbyhq.com/posting-api/job-board/
24. SmartRecruiters — Posting API: https://developers.smartrecruiters.com/docs/posting-api
25. Workable — Widget API: https://apply.workable.com/api/v1/widget/accounts/
26. ATS public job-posting APIs (11 platforms): https://cavuno.com/blog/ats-platforms-public-job-posting-apis
27. Recruitee / Personio / Teamtailor endpoints: https://cavuno.com/blog/ats-platforms-public-job-posting-apis
28. Teamtailor RSS: https://cavuno.com/blog/ats-platforms-public-job-posting-apis
29. Workday public job API guide: https://jobspipe.dev/blog/workday-api-guide
30. Oracle Recruiting Cloud public JSON endpoints: https://dev.to/datadaemon/oracle-recruiting-cloud-jobs-api-the-public-json-endpoints-behind-every-oracle-hcm-career-site-5eal
31. iCIMS jobs API reference: https://jobspipe.dev/guides/icims-jobs-api
32. Jobvite API reference: https://jobspipe.dev/sources/jobvite
33. SAP SuccessFactors jobs API: https://fantastic.jobs/ats/successfactors

## Regional job boards

34. Nordic official APIs (JobTech/NAV/Työmarkkinatori): https://dev.to/victorforsman/how-to-find-companies-hiring-now-in-sweden-norway-and-finland-free-official-job-apis-319
35. StepStone API (read-side closure): https://jobspipe.dev/blog/stepstone-api
36. Naukri API / anti-bot: https://themineworks.com/blog/naukri-api-job-data-india/
37. MyCareersFuture / Singapore boards: https://www.secondtalent.com/resources/job-boards-to-hire-employees-in-singapore/
38. JobStreet / SEEK API (write-only): https://jobspipe.dev/blog/jobstreet-api
39. Seek partner program (write-only): https://jobspipe.dev/blog/stepstone-api (SEEK parallel)
40. GCC Jobs API (Bayt/GulfTalent/NaukriGulf): https://apify.com/blackfalcondata/gcc-jobs-api
41. Computrabajo (LatAm): https://apify.com/tagadanar/computrabajo-scraper
42. Job Board Atlas directory: https://jobboardlist.com/
43. Jobindex / SEPE / regional directory entries: https://jobboardlist.com/

## Aggregators / marketplaces

44. JobsPipe — best jobs APIs 2026: https://jobspipe.dev/blog/best-jobs-api-2026
45. CleanJobData — free job APIs: https://cleanjobdata.com/articles/best-free-job-apis-2026
46. LoopCV — job board aggregator API: https://www.loopcv.pro/developers/
47. Apify — actor API: https://docs.apify.com/api/v2
48. Working Nomads / remote feeds: https://dev.to/structmint/what-three-remote-job-feeds-actually-disclose-about-pay-and-location-4ho9
49. We Work Remotely RSS: https://weworkremotely.com/remote-job-rss-feed
50. Jobicy API: https://jobicy.com/api/jobs

## Infrastructure & economics

51. Supabase pricing: https://supabase.com/pricing.md
52. Supabase pricing breakdown: https://flexprice.io/blog/supabase-pricing-breakdown
53. Managed Postgres / pgvector costs: https://dev.to/signalsilicon/the-index-is-the-bill-managed-postgres-and-pgvector-costs-in-late-2026-3e3o
54. Typesense pricing: https://www.meilisearch.com/blog/typesense-pricing
55. Meilisearch pricing: https://www.meilisearch.com/pricing
56. Typesense vs Algolia vs Meilisearch: https://tech-insider.org/typesense-vs-algolia-vs-meilisearch-2026/
57. Typesense comparison with alternatives: https://typesense.org/docs/overview/comparison-with-alternatives.html
58. Typesense job search on Railway: https://railway.com/deploy/typesense-job-search
59. LLM cost optimization: https://www.v7labs.com/blog/llm-cost-optimization
60. AI token cost 2026: https://geotoolbox.ai/blog/ai-token-cost
61. AI data enrichment cost: https://bitscale.ai/blogs/ai-data-enrichment

## Notes on evidence quality

- Provider **total listing counts** (e.g., Talent.com "35M+ jobs") are **vendor marketing claims**, not verified unique-active counts, and are treated as such.
- Terms and pricing were checked against the cited provider pages on the research date; provider terms change and must be re-verified before any production use.
- Third-party analyses (JobsPipe, CleanJobData, DEV Community, Apify) are used for **access mechanics and endpoint shapes** where provider docs are incomplete; they are cross-checked against provider pages where possible.
