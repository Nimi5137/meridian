# Mission012 — Global Source Strategy

**Document:** Global job-data acquisition strategy for Meridian.
**Research date:** 2026-11-21 (UTC). Provider facts checked against provider documentation and pricing pages linked in this document and in `SOURCE-ACQUISITION-INVENTORY.csv`.
**Mission status:** READ-ONLY research and planning. No application code, tests, migrations, hosted services, or credentials were modified. This is a strategy document, not an implementation.

---

## 1. Purpose and framing

Meridian's long-term data objective is to hold **1M, 5M, and 10M active, legitimate job listings** worldwide. These are **targets, not claims** about current capability. The mission question is:

> How can Meridian reliably acquire, normalize, deduplicate, enrich, and continuously maintain millions of real job listings from employers around the world?

The answer this document establishes is that **no single source can supply millions of unique, active, commercially-cleared listings**, and that the dominant reliable supply is **employer ATS-published job data**, supplemented by a small number of **licensed distribution APIs**, with **regional boards** and **third-party aggregators** filling coverage gaps. The strategy is built around:

1. **Primary supply:** employer career sites and ATS public job feeds (Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Workable, Recruitee, Personio, Teamtailor, Oracle Recruiting, and the Nordic official APIs). These are the original postings, published by employers, with the fewest intermediary rights problems — but they require **board-token discovery at scale** and per-board polling.
2. **Secondary supply:** licensed/commercial job distribution APIs (Adzuna, Reed, USAJOBS, The Muse, JSearch, and approved Talent.com/Jooble/ZipRecruiter partnerships). These give structured, paged, deduped data in exchange for licensing, attribution, and redistribution terms.
3. **Gap supply:** regional boards and national public employment APIs (Nordics official APIs are the standout; SEA, LatAm, Middle East, and India require aggregator or scraping routes with higher legal risk).

---

## 2. Supply-tier model

The strategy classifies every source into four tiers by **unique active listings contribution** and **legal clearance**:

| Tier | Source class | Unique-active contribution | Rights clearance | Primary use |
|------|--------------|----------------------------|------------------|-------------|
| **T1 — Employer ATS feeds** | Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor, Workday, Oracle Recruiting, SuccessFactors | Highest potential unique volume; original postings | Employer-published; technically public; commercial redistribution rights per-employer/per-platform unclear | Core corpus; dedupe anchor |
| **T2 — Licensed distribution APIs** | Adzuna, Reed, USAJOBS, The Muse, JSearch | Moderate-high; structured, deduped | Explicit licence/attribution terms | Coverage and freshness backstop |
| **T3 — Regional/national boards** | Nordics official (JobTech/NAV/Työmarkkinatori), MyCareersFuture, Saramin, JobKorea, Bayt/GulfTalent, Computrabajo, InfoJobs, StepStone (partner) | High regional uniqueness; low global overlap | Varies; many partner-only or scraping-based | Regional coverage |
| **T4 — Aggregator/marketplace** | JobsPipe, CleanJobData, LoopCV, Apify actors | High gross, low unique (high overlap); convenience | Aggregator licence; inherits underlying board rights | Fill gaps; prototype; not the sole source |

**Key principle:** T1 is the only tier where the posting is the **employer's own**, which makes it both the highest-volume and the most defensible source for a candidate-facing product that **links users to the original application page** rather than reproducing content.

---

## 3. What the research established (by category)

### 3.1 Job distribution APIs and aggregators

- **Adzuna** is the clearest *commercial-licence* option: 19 country endpoints, free developer key, default limits 25/min, 250/day, 1,000/week, 2,500/month, but commercial analysis/resale/lead-gen requires a written licence; descriptions are **snippets only** and apply links redirect through Adzuna; attribution label required [1](https://developer.adzuna.com/docs/terms_of_service) [2](https://developer.adzuna.com/docs/search).
- **Jooble** issues a **separate key per country domain**, free plan ~500 requests lifetime per key, returns snippets and Jooble redirect links; no published paid pricing; approval-gated [3](https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation).
- **Indeed** retired its public job-search API. Today's APIs are **employer-side only** (Job Sync, Indeed Apply, Disposition Sync, Sponsored Jobs) — they **post** jobs, none **read** listings; access is partner-gated under a developer agreement [4](https://docs.indeed.com/legal-terms/developer-agreement) [5](https://jobspipe.dev/blog/indeed-api-key).
- **LinkedIn** has **no public read API**. The Job Posting API only writes; it is **not accepting new partners**; scraping is prohibited by the User Agreement [6](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) [7](https://www.linkedin.com/legal/l/job-posting-api-terms).
- **ZipRecruiter** Partner API posts jobs; the Publisher program is a **display affiliate** (tracked apply links, revenue share); **no read API** [8](https://www.ziprecruiter.com/partner/documentation/).
- **Careerjet** offers a free affiliate search API (IP whitelist, user IP/user-agent required, **no storage** of links/data) and a separate **paid Job Data API** that permits storage and full descriptions for commercial use [9](https://www.careerjet.com/faqs).
- **Talent.com** runs a **publisher program** (XML/API/DTL, 78 countries, 35M+ jobs claim) oriented to sites that display Talent.com jobs; no self-serve bulk export [10](https://www.talent.com/publishers).
- **Reed** is the best **self-serve UK** option: 1,000 requests/day, 100 results/search, full descriptions via a per-job detail endpoint; terms prohibit copying content for commercial/business use [11](https://www.reed.co.uk/developers) [12](https://scraperly.com/scrape/reed-uk).
- **Remote OK, Remotive, Arbeitnow, We Work Remotely, Jobicy, Working Nomads** are free keyless feeds with **attribution/link-back** requirements; several restrict commercial use or reposting to other boards [13](https://remoteok.com/api) [14](https://remotive.com/remote-jobs/api) [15](https://www.arbeitnow.com/terms).
- **JSearch** (OpenWeb Ninja/RapidAPI) returns **Google for Jobs** results (LinkedIn/Indeed/Glassdoor/ZipRecruiter as Google indexed them); free 200/month, paid tiers; **commercial redistribution rights are unclear** because they derive from underlying board content [16](https://www.openwebninja.com/api/jsearch) [17](https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch/pricing).
- **USAJOBS** (OPM) is a **free, official, redistributable** US-federal API; Public Data may be copied/stored/redistributed for lawful commercial use with attribution and a link back to USAJOBS [18](https://developer.usajobs.gov/apirequest/).
- **The Muse** offers a free API (500/hr anonymous, 3,600/hr registered) with a licence to display via Apps; **no cloning** [19](https://www.themuse.com/developers/api/v2/terms).

**Verdict:** Distribution APIs are excellent for **structured, paged, deduped coverage in licensed markets**, but they are **capped by request quotas, snippet-only descriptions, redirect links, and redistribution terms**. They cannot alone reach millions of *unique active* listings, and several (Indeed, LinkedIn, ZipRecruiter) are **closed to reading**.

### 3.2 ATS platforms and employer career pages

The decisive finding: **the largest reliable supply of original job postings is employer ATS public feeds**, which are **keyless, structured, and global**, but require **board-token discovery** and **per-board polling**:

- **Greenhouse** `boards-api.greenhouse.io/v1/boards/{token}/jobs` — public, unauthenticated, full board in one response (`?content=true`); **no directory of board tokens**; poll-only [20](https://developers.greenhouse.io/job-board.html) [21](https://jobspipe.dev/sources/greenhouse).
- **Lever** `api.lever.co/v0/postings/{site}?mode=json` (EU: `api.eu.lever.co`) — public, keyless, paged; robots.txt `Crawl-delay: 1` [22](https://github.com/lever/postings-api).
- **Ashby** `api.ashbyhq.com/posting-api/job-board/{name}` — public, keyless; `includeCompensation=true` [23](https://api.ashbyhq.com/posting-api/job-board/).
- **SmartRecruiters** Posting API — public, keyless or API key; per-company pagination (limit 100); no directory [24](https://developers.smartrecruiters.com/docs/posting-api).
- **Workable** `apply.workable.com/api/v1/widget/accounts/{slug}` — public widget API [25](https://apply.workable.com/api/v1/widget/accounts/).
- **Recruitee** `{slug}.recruitee.com/api/offers/` — public; **note: unauthenticated calls return 401 from Feb 2027** per its own docs [26](https://cavuno.com/blog/ats-platforms-public-job-posting-apis).
- **Personio** `{slug}.jobs.personio.de/xml` — public XML feed (must be activated by the employer) [27](https://cavuno.com/blog/ats-platforms-public-job-posting-apis).
- **Teamtailor** `{slug}.teamtailor.com/jobs.rss` / `.json` — public RSS/JSON feed [28](https://cavuno.com/blog/ats-platforms-public-job-posting-apis).
- **Workday** and **Oracle Recruiting** expose **undocumented** public JSON endpoints behind each tenant's career site; both are high-volume but require **per-tenant URL discovery** and carry anti-bot/Akamai risk [29](https://jobspipe.dev/blog/workday-api-guide) [30](https://dev.to/datadaemon/oracle-recruiting-cloud-jobs-api-the-public-json-endpoints-behind-every-oracle-hcm-career-site-5eal).
- **iCIMS** and **Jobvite** have **no public self-service API**; access is partner-program or per-customer-opt-in, making them poor for broad aggregation [31](https://jobspipe.dev/guides/icims-jobs-api) [32](https://jobspipe.dev/sources/jobvite).
- **SAP SuccessFactors** OData `JobRequisition` API requires **Recruiter Operator credentials**; career sites expose sitemap XML [33](https://fantastic.jobs/ats/successfactors).

**Verdict:** ATS feeds are the **backbone** of a global corpus. The engineering challenge is **not the fetch** (the endpoints are simple and keyless) but **discovery** (maintaining a registry of board tokens/tenant URLs) and **scale** (tens of thousands of boards × polling). Legally, each posting is the **employer's own published data**, which is the strongest position for a product that **links to the original apply page** — but **systematic commercial redistribution** of full descriptions still needs a rights review.

### 3.3 Regional job boards

- **Nordics are the standout:** Sweden (JobTech/Platsbanken), Norway (NAV), and Finland (Työmarkkinatori) publish **free, official, keyless** APIs; ads carry **employer org numbers** enabling joins to company registers [34](https://dev.to/victorforsman/how-to-find-companies-hiring-now-in-sweden-norway-and-finland-free-official-job-apis-319).
- **United Kingdom/Ireland:** Reed (self-serve API), totaljobs/Jobboard aggregators via LoopCV; Adzuna UK.
- **Germany/Austria/Switzerland:** StepStone is **partner-only on the read side** (feeds are inbound); Arbeitnow and Talent.com provide coverage [35](https://jobspipe.dev/blog/stepstone-api).
- **France:** Talent.com, Welcome to the Jungle (partner-only), JobTeaser.
- **Spain/Portugal/Italy:** InfoJobs (partner-only), SEPE (API status unverified).
- **Netherlands/Belgium:** Talent.com, StepStone partner.
- **Nordics/CEE:** Official APIs (SE/NO/FI); CEE boards are thinly documented.
- **India:** Naukri — **no public API**, Akamai bot protection, scraping prohibited [36](https://themineworks.com/blog/naukri-api-job-data-india/).
- **Southeast Asia:** MyCareersFuture (Singapore) has a **public search API**; JobStreet/Jobsdb (SEEK) is **write-only** via the SEEK API [37](https://www.secondtalent.com/resources/job-boards-to-hire-employees-in-singapore/) [38](https://jobspipe.dev/blog/jobstreet-api).
- **Japan/South Korea:** Saramin (self-serve API key), JobKorea (API on request); Japan boards (MyNavi) have no known public API.
- **China:** 51job/Zhaopin/Liepin — **no known public API**; legally and technically constrained.
- **Australia/New Zealand:** Seek — **partner program, write-only**, no listing read [39](https://jobspipe.dev/blog/stepstone-api).
- **Middle East:** Bayt/GulfTalent/NaukriGulf — no official read API; scraping/third-party aggregators [40](https://apify.com/blackfalcondata/gcc-jobs-api).
- **Africa:** thinly documented; primarily aggregator/scraping routes (unverified).
- **Latin America:** Computrabajo (18-19 countries) — public pages, no official read API [41](https://apify.com/tagadanar/computrabajo-scraper).

**Verdict:** The **Nordics offer genuinely open, official, high-quality supply**. Most other regions require **partner approval** (StepStone, Seek, JobStreet, Naukri) or **scraping with elevated legal risk** (China, Middle East, LatAm, India). Regional boards materially improve **unique coverage** but rarely offer self-serve APIs.

---

## 4. The strategy: acquire from the original, license for reach

1. **Build the ATS board-token discovery layer** — the single highest-leverage engineering asset. Maintain a registry of board tokens/tenant URLs across Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Oracle, Workable, Recruitee, Personio, Teamtailor. Discovery sources: career-page embeds, Common Crawl, company career links, and existing aggregator datasets. This converts the highest-volume, lowest-rights-risk source into a maintainable pipeline.
2. **License a small set of distribution APIs for structured reach** — Adzuna (licence), Reed (UK), USAJOBS (federal), The Muse, and (subject to approval) Jooble/Talent.com/ZipRecruiter. Use them for **paged, deduped, freshness-verified coverage** and as a **cross-check** on ATS-sourced data.
3. **Anchor canonical identity on the employer's own posting** — each canonical listing should link to the **employer's original application URL** wherever possible, so Meridian **discovers and links** rather than **reproduces**.
4. **Use aggregators (JobsPipe/CleanJobData/LoopCV) selectively** for gap coverage and prototypes, **not** as the sole source, because they **inherit underlying board rights** and have **high overlap**.
5. **Prioritize by unique active listings × rights × freshness × integration cost** — see `GLOBAL-IMPLEMENTATION-ROADMAP.md`.

---

## 5. How this connects to the current Meridian architecture

Meridian already implements the **ingestion machinery** this strategy needs: a modular **source-adapter** layer (`src/lib/jobs/sources.ts`) with ATS adapters (Greenhouse, Lever, Lever EU, Ashby, SmartRecruiters) plus a generic hardened **public JSON-feed** adapter; an **operator source registry** (`source-registry.ts`) with validation, scheduling, and rate limits; a **normalization → dedupe → lifecycle → enrichment → record** pipeline (`pipeline.ts`); a **lease-fenced durable queue** (`job_boards`/`ingestion_tasks` + `commit_ingestion_records`); and a **true keyset-paginated** `findBySourceBoard()` (`store-supabase.ts`, round 8). The gap is **not** the pipeline — it is **source breadth** (5 ATS adapters + 1 feed pattern) and **operational verification** (no real production listings collected). See `FRESHNESS-AND-LIFECYCLE-STRATEGY.md` and the architecture assessment in `STRATEGY-EXECUTIVE-SUMMARY.md`.

---

## 6. What is NOT claimed

- This is **not** a claim that any provider can supply millions of unique active listings on a self-serve plan.
- Provider **total listing counts** are marketing claims, **not** unique active listings accessible to Meridian.
- **Scraping** routes are **not** recommended as the primary strategy; where used, they carry ToS/legal risk requiring review (see `LEGAL-AND-DATA-RIGHTS-REVIEW.md`).
- **Synthetic benchmarks** in the existing Mission012 work are **not** evidence of real-world listing availability.

## 7. References

See inline citations above and `SOURCE-ACQUISITION-INVENTORY.csv` for the full per-source evidence matrix.
