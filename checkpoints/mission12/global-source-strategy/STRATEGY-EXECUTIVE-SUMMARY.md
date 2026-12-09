# Mission012 — Global Source Strategy: Executive Summary

**Research date:** 2026-11-21 (UTC). Evidence citations in `SOURCE-ACQUISITION-INVENTORY.csv` and the companion documents.
**Scope:** READ-ONLY research and planning. No code, tests, migrations, hosted services, or credentials changed.

---

## 1. The one-paragraph answer

Meridian can reach 1M–10M active listings only by combining **(a) employer ATS public job feeds as the primary, highest-volume, most-defensible supply** (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor, Workday, Oracle, plus the official Nordic APIs), **(b) a small number of licensed distribution APIs** (Adzuna, Reed, USAJOBS, The Muse, and approved Jooble/Talent.com/ZipRecruiter partnerships) for structured, paged, deduped reach, and **(c) regional/aggregator sources for gap coverage**. No single provider — and especially not the closed platforms (Indeed, LinkedIn, ZipRecruiter, Seek) — can be read for listings. The decisive engineering asset is a **board-token discovery layer** that turns tens of thousands of employer career sites into a maintainable corpus, and the decisive legal asset is **linking to the employer's original application page** rather than reproducing content.

---

## 2. Source ecosystem at a glance

- **Sources researched:** 47 (see `SOURCE-ACQUISITION-INVENTORY.csv`).
- **Access-status distribution (of the 47 inventoried):**

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | 8 (Adzuna, Reed, USAJOBS, The Muse, Nordics official, JobsPipe, CleanJobData, LoopCV) |
| AVAILABLE, APPROVAL REQUIRED | 6 (Jooble, ZipRecruiter, Careerjet, JSearch, Saramin, JobKorea) |
| PUBLIC ACCESS, RIGHTS UNCLEAR | 22 (ATS feeds, remote feeds, many regional boards, aggregators, Apify) |
| RESTRICTED | 9 (Indeed, LinkedIn, iCIMS, Jobvite, StepStone, InfoJobs, Naukri, Seek/JobStreet, China boards) |
| UNVERIFIED | 2 (SEPE, Jobindex) |

**The pattern:** the sources with the **largest technical accessibility** (ATS feeds, remote feeds, regional boards) are mostly in **PUBLIC ACCESS, RIGHTS UNCLEAR**; the sources with **clear commercial terms** are mostly **capped, snippet-only, or regional**. This is the central tension of the strategy.

---

## 3. Best initial acquisition opportunities

Ranked by **unique active listings × rights clearance × freshness × integration cost**:

1. **ATS public feeds** — Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor. Keyless, structured, global, employer-published. Needs board-token discovery. **Lowest cost, highest volume, strongest rights position (link-out model).**
2. **Adzuna** — licensed commercial API, 19 markets, structured, paged; snippet-only, attribution required. Best "licensed reach" backstop.
3. **Reed** — UK self-serve, 1,000 req/day, full descriptions via detail endpoint. Strong UK anchor.
4. **Nordics official APIs** — Sweden/Norway/Finland; free, official, structured, employer org numbers. Best regional uniqueness with clean rights.
5. **USAJOBS** — free, official, redistributable US federal data. High-quality, bounded (federal only).
6. **The Muse** — free API, company profiles, good US tech coverage.
7. **Workday + Oracle Recruiting** — very high volume (large enterprises) but undocumented + anti-bot; second wave.

**Avoid for reading:** Indeed, LinkedIn, ZipRecruiter, Seek/JobStreet (all write-only/partner-closed).

---

## 4. Strongest countries/regions

- **United Kingdom** (Reed, Adzuna, totaljobs via aggregators) — strongest self-serve coverage.
- **Nordics** (official APIs) — cleanest rights + good uniqueness.
- **Germany/Austria/Switzerland** (Arbeitnow, Talent.com, ATS feeds) — good via ATS + aggregator.
- **United States** (USAJOBS, The Muse, Adzuna US, ATS feeds) — strong.
- **Southeast Asia** (MyCareersFuture public API; ATS feeds) — partial.
- **South Korea** (Saramin/JobKorea APIs) — partial, approval-gated.
- **Middle East, India, China, Latin America** — mostly partner-gated or scraping; elevated risk, lower priority for the initial corpus.

---

## 5. Main legal and commercial blockers

1. **No public read API at the largest aggregators** (Indeed, LinkedIn, ZipRecruiter, Seek) — they are write-only or partner-closed [4](https://docs.indeed.com/legal-terms/developer-agreement) [6](https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview) [8](https://www.ziprecruiter.com/partner/documentation/) [38](https://jobspipe.dev/blog/jobstreet-api).
2. **Redistribution/storage restrictions** on free feeds (Adzuna, Remotive, Remote OK, Arbeitnow, Careerjet free tier, JSearch) — attribution, no reposting, no storage, or commercial licence required [1](https://developer.adzuna.com/docs/terms_of_service) [14](https://remotive.com/remote-jobs/api) [13](https://remoteok.com/api) [15](https://www.arbeitnow.com/terms) [9](https://www.careerjet.com/faqs).
3. **Copyright / database rights** in job descriptions — reproducing full descriptions at scale can infringe; the **link-out model** is the safest default (see `LEGAL-AND-DATA-RIGHTS-REVIEW.md`).
4. **Anti-bot / ToS risk** on undocumented endpoints (Workday, Oracle) and scraping routes (China, Middle East, India) — requires legal review and per-site robots.txt compliance.
5. **Provider approval lead times** — Jooble, Talent.com, ZipRecruiter, StepStone, Seek are approval/partner processes with no published SLAs.

---

## 6. Route to 1M / 5M / 10M (summary)

Quantitative modeling is in `GLOBAL-COVERAGE-MODEL.md`. Headline:

- **1M active unique:** achievable with ~5–10 licensed distribution APIs **+** a few thousand ATS boards + Nordic official APIs. Conservative scenario reaches ~0.6M, realistic ~1.3M, aggressive ~2M gross.
- **5M active unique:** requires scaling ATS board-token registry to ~10k–30k boards, adding regional boards (SEEA, LatAm, ME), and accepting aggregator overlap. Realistic ~4–6M.
- **10M active unique:** requires near-global ATS + regional coverage with aggressive dedupe; realistic is optimistic and depends on partnerships with the closed platforms or a fundamentally different supply (employer direct feeds / data cooperatives). This is a **multi-year, partnership-dependent** target.

---

## 7. Estimated monthly operating cost (summary)

See `INFRASTRUCTURE-AND-ECONOMICS.md` for full breakdown.

| Scenario | Data acquisition | Infrastructure | AI enrichment | Estimated monthly total |
|----------|------------------|----------------|---------------|--------------------------|
| Conservative (~100k active) | $0–$500 | $200–$600 | $200–$800 | **~$0.5k–$2k** |
| Realistic (~1M active) | $1k–$5k | $1k–$4k | $2k–$10k | **~$4k–$19k** |
| Aggressive (~5–10M active) | $5k–$30k | $5k–$20k | $20k–$100k | **~$30k–$150k** |

These are **modeled estimates** with explicit assumptions, not vendor quotes. AI enrichment dominates at scale; **content-hash-gated re-enrichment** (already implemented) is the key cost control.

---

## 8. Current Meridian architecture assessment

Reviewed directly against the repository (not only prior reports): `normalize.ts`, `lifecycle.ts`, `dedupe.ts`, `enrichment.ts`, `pipeline.ts`, `sources.ts`, `source-registry.ts`, `store-supabase.ts`, `worker.ts`, `observability.ts`, `scripts/ingestion-worker.ts`, proposed migrations, and schemas.

### What is already implemented

- **Normalization** (`normalize.ts`): dependency-free, format-standardizing; country/region/industry pass through without a hardcoded catalogue — explicitly designed to avoid capping global coverage. Preserves original facts in an `original` sub-object.
- **Deduplication** (`dedupe.ts`): multi-signal deterministic dedupe (canonical URL, title, location, description Jaccard, posted date); merge provenance preserves all source representations; conservative (won't merge different employers).
- **Lifecycle** (`lifecycle.ts`): deterministic state machine (ACTIVE_VERIFIED/UNVERIFIED/STALE/CLOSED/EXPIRED/SOURCE_UNAVAILABLE/REJECTED); adaptive verification schedule; close-after-misses; outage handling; never mass-expires; never resets age.
- **Enrichment** (`enrichment.ts`): evidence-backed structured extraction via injected AI adapter; **content-hash-gated re-enrichment** (cost-aware); degraded/fabrication-free fallback.
- **Pipeline** (`pipeline.ts`): normalize → dedupe → lifecycle → enrichment → record; idempotent upserts; lease-fenced commits; merge-before-yield stream safety (round 6).
- **Store** (`store-supabase.ts`): SupabaseRecordStore with **true keyset pagination** (`findBySourceBoard`, round 8): cursor `job_id > last`, ordered ascending, ≤500/page, bounded batches, `gt()` typing.
- **Source registry & adapters** (`source-registry.ts`, `sources.ts`): operator-managed registry with validation/scheduling/rate-limits; ATS adapters + hardened public JSON-feed adapter (SSRF guard, byte/record limits).
- **Worker** (`worker.ts`, `scripts/ingestion-worker.ts`): durable queue claim → registry resolve → adapter fetch → pipeline → lease-fenced commit → health event; optional Mission012 path via env.

### What is implemented but not operationally verified

- The full pipeline runs **only against local fixtures and in-memory stores**; **no real production listings have been collected or maintained**. The 100k benchmark is **synthetic**.
- Enrichment requires a **configured AI provider**; otherwise it logs a warning and persists jobs **without** enrichment.
- The **proposed migration** (`job_lifecycle_and_discovery.sql`) is **documentation only, NOT applied**; the hosted DB schema is the pre-Mission012 baseline.

### What requires a proposed schema change

- The lifecycle/discovery schema (status, lifecycle columns, `job_source_links`, `job_source_board_canonical` view, indexes) is **proposed but unapplied**. It is additive and idempotent but needs governance review (see the 40-vs-50 migration-file discrepancy noted in the migration header).

### What requires external credentials or approval

- **Licensed distribution APIs** (Adzuna licence, Jooble/Talent.com/ZipRecruiter approval, Reed key).
- **AI provider** for enrichment.
- **Partner programs** for StepStone, Seek, JobStreet, iCIMS, Jobvite.

### What requires new infrastructure

- **Board-token discovery** at scale (a discovery worker + a board-token registry).
- **Queue/worker horizontal scaling** beyond the current single-process claim loop.
- **Search infrastructure** (Typesense/Meilisearch or Postgres full-text) for candidate-facing search.
- **Object storage** for snapshots/archives.
- **Monitoring** for source health, freshness SLAs, and dedupe quality.

### What is missing entirely

- **Source breadth**: only 5 ATS adapters + 1 feed pattern registered. No Workday/Oracle/Workable/Recruitee/Personio/Teamtailor adapters; no licensed distribution-API adapters; no Nordic official adapters.
- **Board-token discovery**: no mechanism to enumerate employer boards at scale.
- **Regional board adapters**.
- **Operational runbook** for real crawls, rate-limit/backoff, and provider approval tracking.
- **Proven production listing collection** (the gap between "implemented connector" and "connector that collected real listings").

**Verdict:** Meridian's **ingestion engine is functionally complete for the data model**; the gap to global acquisition is **source breadth, board discovery, operational verification, and search/infra scale** — not the pipeline logic.

---

## 9. Recommended next implementation milestone

**Phase A — Source foundations** (separate authorization required): (1) build the **board-token discovery layer** + board-token registry; (2) register the **missing ATS adapters** (Workable, Recruitee, Personio, Teamtailor) and a **Workday/Oracle** adapter using the documented/undocumented public endpoints behind robots.txt; (3) wire **Adzuna + Reed + USAJOBS** as licensed distribution-API adapters behind the existing registry; (4) establish **source rights + reliability metadata** in the registry. Acceptance: a small, real, licensed set of sources collects and maintains live listings with freshness/observability, under legal review. See `GLOBAL-IMPLEMENTATION-ROADMAP.md`.

**Do not claim Mission012 is complete or accepted.** This is a research deliverable.
