# Mission012 — Legal, Compliance, and Data Rights Review

**Research date:** 2026-11-21 (UTC).
**This is NOT legal advice.** It is a research synthesis of provider terms, documentation, and general legal principles. It identifies where **legal review or provider agreements are required** and explicitly labels what is **unverified**. Meridian must obtain qualified legal counsel in each target jurisdiction before relying on any conclusion here.

---

## 1. The critical distinction: levels of use

The legal risk of job data is **not monotonic** — it depends on **what Meridian does** with it. These levels must be treated separately:

| Level | What it means | Typical risk | Examples of sources permitting it |
|-------|---------------|--------------|----------------------------------|
| **L1 — Discover** | Fetch a public job listing | Low | Almost all public sources |
| **L2 — Store structured metadata** | Persist title, company, location, salary, dates, URLs | Low–Medium | ATS feeds, most APIs |
| **L3 — Store the full job description** | Persist the full text/HTML | **Medium–High** (copyright/database rights) | USAJOBS (explicitly), some APIs; **many free APIs prohibit** |
| **L4 — Display the listing to Meridian users** | Show the listing in the product | Medium (terms + display rules) | Subject to each source's display/attribution terms |
| **L5 — Reproduce employer content** | Copy/republish the employer's description verbatim or substantially | **High** (copyright) | Generally **not** permitted without permission |
| **L6 — Link users to the original application page** | Send the user to the employer's own apply URL | **Lowest** | The **recommended** default |

**Core recommendation:** design Meridian around **L1/L2 + L6** — **discover**, **store structured metadata**, and **link users to the employer's original application page** — and treat **L3/L4/L5** as requiring **explicit per-source permission**. This is the **safest and most scalable** posture and aligns with the strategy of anchoring on the employer's own posting.

---

## 2. Website terms of service (ToS)

- **Indeed** prohibits bots, scrapers, and AI agents accessing the site in bulk without written permission; allows crawling only as set out in robots.txt; prohibits building databases or permanent copies [4](https://docs.indeed.com/legal-terms/developer-agreement) [5](https://jobspipe.dev/blog/indeed-api-key).
- **LinkedIn** User Agreement §8.2 prohibits scraping, automated access, and copying/distributing information from the Services [7](https://www.linkedin.com/legal/l/job-posting-api-terms).
- **Naukri** ToS prohibits automated scraping [36](https://themineworks.com/blog/naukri-api-job-data-india/).
- **Workday/iCIMS** site terms forbid scraping their sites (per third-party guidance); **respect robots.txt** and each employer's own rules [29](https://jobspipe.dev/blog/workday-api-guide).

**Implication:** **scraping** is a **ToS-risk** activity, not automatically lawful. The **official/authorized API** route is strongly preferred wherever it exists.

## 3. API licensing and redistribution restrictions

- **Adzuna:** commercial analysis/resale/lead-gen require a **written licence**; data must be **removed on termination**; attribution label required; no contacting third-party content providers [1](https://developer.adzuna.com/docs/terms_of_service).
- **Jooble/ZipRecruiter/Talent.com:** **approval/partner** required; terms are **negotiated per partner**, not published [3](https://help.jooble.org/en/support/solutions/articles/60001448238-rest-api-documentation) [8](https://www.ziprecruiter.com/partner/documentation/) [10](https://www.talent.com/publishers).
- **Reed:** API use is authorized, but terms **prohibit copying content for commercial/business use** — store/display the **metadata and link**, not the content [11](https://www.reed.co.uk/developers).
- **Careerjet:** **free** API prohibits **storage** of links/data and **commercial/AI-training** use; the **paid Job Data API** permits storage and full descriptions [9](https://www.careerjet.com/faqs).
- **Remotive/Remote OK/Arbeitnow/We Work Remotely/Jobicy:** require **attribution/link-back**; some **prohibit reposting to other job boards** or **commercial use** [14](https://remotive.com/remote-jobs/api) [13](https://remoteok.com/api) [15](https://www.arbeitnow.com/terms).
- **USAJOBS:** **Public Data may be copied, stored, reformatted, analyzed, published, redistributed** for lawful commercial/noncommercial use, with attribution and a link back to USAJOBS [18](https://developer.usajobs.gov/apirequest/).
- **The Muse:** licence to use/display via Apps; **no cloning** of Muse Content [19](https://www.themuse.com/developers/api/v2/terms).
- **JSearch:** API access under RapidAPI terms, but the **underlying job data** (LinkedIn/Indeed/Glassdoor content) may carry **those platforms' own distribution restrictions** — **legal review required** before a commercial product [16](https://www.openwebninja.com/api/jsearch).

## 4. Copyright in job descriptions

- Job descriptions are **creative works** authored by the employer. **Reproducing** them (L5) can infringe copyright.
- **[A]** The **link-out model (L6)** avoids reproduction: Meridian stores **metadata** and sends the user to the employer's page. This is the **strongest** default.
- **[A]** Storing the **full description (L3)** for internal matching/enrichment is a **different** question from displaying it; even internal storage can raise copyright/database-right issues in some jurisdictions and is **prohibited** by several free APIs (Careerjet free tier, Adzuna snippet-only).
- **Short quotations** for matching/enrichment are lower-risk but still need a rights review.

## 5. EU database rights

- The **EU Database Right** (and its UK equivalent post-Brexit) protects the **substantial investment** in compiling a database. **Extracting** or **re-utilizing** the **substantial part** of a database's contents can infringe — **even if the individual entries are not copyrighted**.
- **[A]** Aggregating from many sources and republishing large portions of a board's contents can implicate database rights. The **link-out + metadata** model mitigates this; bulk reproduction does not.
- **[A]** This is a key reason the **Nordics official APIs** and **USAJOBS** (which grant redistribution rights) are attractive, and why **free aggregator feeds with storage bans** are not.

## 6. GDPR and personal data

- Job listings are mostly **not** personal data, but descriptions can **name individuals** (recruiters, hiring managers) and contain contact details.
- **[A]** Meridian must have a **lawful basis** and **retention policy** for any personal data it stores; apply **data minimization** (e.g., strip recruiter emails/phones from descriptions — already a concern noted in ATS feeds).
- **[A]** If enrichment or matching touches candidate profiles (out of scope here), GDPR/CCPA apply fully.
- **[V]** The existing normalization preserves original facts; any **personal-data handling** needs a **DPIA** and legal review.

## 7. Robots.txt and anti-bot controls

- **Robots.txt** is a **contract/policy signal**, not a law, but violating it is a ToS/reputation risk and can be evidence of bad faith.
- **[A]** Respect `robots.txt` per-site. **Lever**'s `api.lever.co` robots.txt sets `Crawl-delay: 1` [22](https://github.com/lever/postings-api). **Workday/Oracle** use **Akamai bot management** — sustained scraping gets blocked [29](https://jobspipe.dev/blog/workday-api-guide).
- **[A]** **Do not** rotate IPs or use stealth to circumvent access controls — that is both a ToS breach and can raise legal exposure.

## 8. Rate limits and anti-bot controls

- Respect documented limits (Adzuna 25/min/250/day; Reed 1,000/day; Remotive ~4/day; Lever 1 req/s). **Excessive requests can terminate access** (Remotive, Remote OK) [14](https://remotive.com/remote-jobs/api) [13](https://remoteok.com/api).
- **[A]** The registry's `rateLimits.requestsPerMinute` and the worker's backoff/retry logic are the enforcement points.

## 9. Attribution requirements

- **Adzuna:** "Adzuna" label ≥116×23 px, linked to Adzuna domain [1](https://developer.adzuna.com/docs/terms_of_service).
- **Remotive/Remote OK/We Work Remotely/Jobicy:** link-back + source credit [14](https://remotive.com/remote-jobs/api) [13](https://remoteok.com/api).
- **USAJOBS:** credit USAJOBS, link to the announcement, disclose non-endorsement [18](https://developer.usajobs.gov/apirequest/).
- **[A]** Build **per-source attribution metadata** into the registry and rendering layer so attribution is enforced automatically.

## 10. Data retention and deletion

- **Adzuna:** remove all acquired data on termination [1](https://developer.adzuna.com/docs/terms_of_service).
- **[A]** Implement a **source-removal** workflow: when a source agreement ends or a source is de-prioritized, purge or anonymize that source's data per its terms. This must be tracked per-source (the provenance table supports this).

## 11. Provider restrictions on redistribution — summary

| Provider | Redistribution / storage | Storage of full description | Commercial use |
|----------|--------------------------|----------------------------|----------------|
| Adzuna | Licence required for commercial/resale | Snippet only | Licence |
| Reed | Terms prohibit commercial copying | Detail endpoint (terms) | API authorized, content copying restricted |
| USAJOBS | Explicitly permitted (with credit) | Yes (Public Data) | Lawful commercial use |
| The Muse | Display via Apps; no cloning | Per API | Per terms |
| Careerjet (free) | **No storage** | **No** | **No** (paid API for this) |
| Jooble/ZipRecruiter/Talent.com | Approval/partner | Per partner | Per partner |
| Remotive/Remote OK/Arbeitnow | Attribution; some no-repost | Varies | Varies / unclear |
| JSearch | Underlying board rights unclear | Varies | Legal review required |
| ATS feeds | Employer-published; per-employer | Employer data | Per-employer/per-platform review |

## 12. Where legal review or provider agreements are required

**Legal review required (before any production use):**
1. **Scraping** any source without an authorized API (Workday, Oracle, China, Middle East, India, LatAm).
2. **Storing full descriptions** from any source that restricts it (Careerjet free, Adzuna).
3. **JSearch** data for a commercial product (underlying board rights).
4. **EU/UK database rights** for any bulk republishing.
5. **GDPR/personal data** handling for descriptions naming individuals.

**Provider agreements required:**
1. **Adzuna** commercial licence.
2. **Jooble, Talent.com, ZipRecruiter** partner approval.
3. **StepStone, Seek, JobStreet, iCIMS, Jobvite** partner programs.
4. **Any** source whose terms require written consent for commercial/resale use.

## 13. Unverified / unknown

- **[U]** Exact current terms of **Jooble, Talent.com, ZipRecruiter** partner programs (negotiated, not published).
- **[U]** **Careerjet** storage terms beyond the FAQ summary.
- **[U]** **China** legal/technical feasibility for job data (regulatory + no public API).
- **[U]** **Africa** provider terms and coverage.
- **[U]** Whether **Arbeitnow's** general site terms (restricting commercial use/public display/mirroring) apply to its free API.

**These must be confirmed with the providers and counsel before use.**

## 14. References

Inline citations are provider terms/documentation and analyses. Full matrix: `SOURCE-ACQUISITION-INVENTORY.csv`.
