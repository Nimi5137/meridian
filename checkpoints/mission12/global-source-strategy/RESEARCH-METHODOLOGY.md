# Research Methodology — Mission012 Global Source Strategy

**Research date:** 2026-11-21 (UTC).

## 1. Objective

Establish an evidence-based data-supply strategy for Meridian to acquire, normalize, deduplicate, enrich, and maintain 1M / 5M / 10M active job listings worldwide, **without modifying any application code, tests, migrations, hosted services, or credentials**.

## 2. Method

1. **Repository inspection (read-only).** Directly reviewed the actual Mission012 implementation to ground the architecture assessment: `src/lib/jobs/normalize.ts`, `lifecycle.ts`, `dedupe.ts`, `enrichment.ts`, `pipeline.ts`, `sources.ts`, `source-registry.ts`, `store-supabase.ts`, `worker.ts`, `observability.ts`, `connectors.ts`, `scripts/ingestion-worker.ts`, the proposed migration, the durable-queue migration, and the `supabase/migrations/` baseline. This was done **in the workspace**, not only from prior reports.

2. **Web research across the provider ecosystem.** Searched and fetched provider documentation, terms of service, and pricing pages for:
   - **Job distribution APIs / aggregators:** Adzuna, Jooble, Indeed, LinkedIn, ZipRecruiter, Careerjet, Talent.com, Reed, Arbeitnow, Remote OK, Remotive, JSearch, USAJOBS, The Muse, We Work Remotely, Jobicy, Working Nomads.
   - **ATS platforms:** Greenhouse, Lever, Ashby, SmartRecruiters, Workday, iCIMS, Workable, Personio, Recruitee, Teamtailor, Jobvite, Oracle Recruiting, SAP SuccessFactors.
   - **Regional boards:** Nordics (JobTech/NAV/Työmarkkinatori), UK/IE, Germany/AT/CH, France, Spain/PT/IT, NL/BE, CEE, India (Naukri), SEA (MyCareersFuture, JobStreet/SEEK), Japan/Korea (MyNavi, Saramin, JobKorea), China (51job/Zhaopin/Liepin), AU/NZ (Seek), Middle East (Bayt/GulfTalent), Africa, LatAm (Computrabajo).
   - **Infrastructure & economics:** Supabase/PostgreSQL, pgvector, Typesense, Meilisearch, Algolia, LLM token pricing.

3. **Per-source structured capture.** For each source, captured: provider, category, website, API/docs, geographic coverage, languages, access method, commercial-use status, storage/redistribution restrictions, pricing, rate limits, update capabilities, integration complexity, evidence URLs, confidence, and status. Output: `SOURCE-ACQUISITION-INVENTORY.csv` (47 sources).

4. **Status classification.** Each source was classified into one of five statuses using **authoritative evidence only** (see `SOURCE-ACQUISITION-INVENTORY.csv` and `GLOBAL-SOURCE-STRATEGY.md`). A source was **not** classified as commercially usable merely because its website is public.

5. **Modeling.** Built three scenarios (conservative/realistic/aggressive) with explicit assumptions, separating **[V] verified** provider facts from **[A] modeled** assumptions. Overlap, dedupe yield, and freshness retention were modeled explicitly and flagged as needing real-data validation.

6. **Evidence packaging.** Collected all documents, the CSV, bibliography, methodology, architecture assessment, assumptions/limitations, a SHA-256 manifest, validation evidence, and a ZIP archive into `checkpoints/mission12/global-source-strategy/`.

## 3. Evidence standards applied

- **No invented citations, prices, terms, statistics, or capabilities.** Every claim is tied to a cited source or explicitly labeled **[A] modeled / [U] unverified**.
- **Provider total-listing counts** are treated as marketing claims, not Meridian-accessible unique-active counts.
- **Inaccessible/unverified information** is explicitly labeled (see `ASSUMPTIONS-AND-LIMITATIONS.md`).
- **No scraping was performed** and **no external accounts/credentials** were created.

## 4. Limitations

- Provider terms and pricing are **time-sensitive** and were checked on the research date; they must be re-verified before production use.
- Some partner-program terms (Jooble, Talent.com, ZipRecruiter, StepStone, Seek) are **negotiated and unpublished** — recorded as approval-required.
- Scraping-based routes carry **legal risk** and were **not** validated by actual access; they are documented with their risk, not recommended as primary.
- The coverage model uses **modeled assumptions** (board counts, overlap rates, freshness retention) that **must be replaced with real measurements** after Phase A.

## 5. What was NOT done

- No application code, tests, dependencies, config, migrations, or runtime behavior was modified.
- No hosted Supabase access or modification.
- No Stripe/billing/auth/production configuration changes.
- No deploy/publish/push/merge/release.
- No actual crawls or external data collection.
- No external accounts, subscriptions, or provider-term acceptance.
- No Mission011 or other mission started.
- Mission012 is **not** claimed complete or accepted.
