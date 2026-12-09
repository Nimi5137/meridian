# Mission012 — Global Implementation Roadmap

**Research date:** 2026-11-21 (UTC). Phased roadmap for building Meridian's global job-data supply. Each phase has deliverables, dependencies, acceptance criteria, effort, cost implications, risks, and evidence needed to declare completion.

**Note:** This is a **plan**. Implementation requires **separate authorization** and is **not** started by this mission.

---

## Phase A — Source foundations

**Goal:** verify current sources, secure legitimate access, establish the source registry with rights + reliability metadata, and build the board-token discovery layer.

**Deliverables:**
1. **Source registry with rights metadata** — extend `SourceRegistration` (or a companion table) to record: access status, licence/approval status, attribution requirements, storage permission, redistribution permission, retention/deletion obligations.
2. **Board-token discovery layer** — a discovery worker + persistent board-token registry that enumerates employer ATS boards (career-page embeds, Common Crawl, existing datasets).
3. **Missing ATS adapters** — Workable, Recruitee, Personio, Teamtailor (documented keyless feeds); a Workday + Oracle Recruiting adapter (undocumented endpoints, robots.txt-gated, legal review).
4. **Licensed distribution-API adapters** — Adzuna (licence), Reed, USAJOBS behind the existing registry + adapter pattern.
5. **Source reliability + rights scoring** — wire observability events into a reliability score (extend `observability.ts`).

**Dependencies:** legal review of provider terms; Adzuna licence; provider keys/approvals.

**Acceptance criteria:**
- At least **3 licensed/authorized sources** (e.g., Adzuna, Reed, USAJOBS) collect **real, live** listings through the registry → worker → pipeline → store path.
- Board-token registry holds **≥ 500 verified ATS boards**, each confirmed by a live fetch.
- Rights metadata populated for every registered source; attribution enforced in rendering.
- Source reliability score computed from real events.

**Estimated effort:** 2–4 weeks (engineering) + legal review.
**Cost implications:** minimal direct ($0–$500/month for keys); legal review time.
**Major risks:** legal terms not yet cleared; provider approval lead times; board-token discovery coverage unknown.
**Evidence needed for completion:** live ingestion logs, registry export, reliability dashboard, rights-metadata audit.

---

## Phase B — Initial global coverage

**Goal:** integrate the highest-value sources, add country/language coverage, establish recurring ingestion.

**Deliverables:**
1. **Expand ATS adapter set** to all documented keyless feeds (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor) + Nordic official APIs (JobTech, NAV, Työmarkkinatori).
2. **Recurring ingestion** for all Phase A + B sources, with per-source scheduling and rate limits.
3. **Multilingual normalization** validation (confirm `normalize.ts` handles non-English locations/titles).
4. **Freshness + lifecycle** operationalization: verification schedules, miss-based closure, outage handling.
5. **Dedupe + canonical identity** validation against real multi-source data.

**Dependencies:** Phase A complete; Nordic API access confirmed; multilingual search planning.

**Acceptance criteria:**
- **≥ 10 sources** collecting recurring real listings.
- **≥ 5 distinct countries/regions** with active coverage.
- Median verification age < 48h; > 90% of ACTIVE_VERIFIED within 7 days of a source change.
- Dedupe reduces multi-source overlap correctly (measured on real data).

**Estimated effort:** 4–6 weeks.
**Cost implications:** provider fees (Adzuna licence, aggregators) ~$500–$2k/month; infra $200–$600/month.
**Major risks:** provider quotas; multilingual data quality; dedupe thresholds mis-tuned on real data.
**Evidence needed for completion:** coverage dashboard by country, freshness metrics, dedupe-rate report, real-listing counts.

---

## Phase C — Scale

**Goal:** expand source coverage, improve queue/worker capacity, improve dedupe + lifecycle, introduce search infrastructure.

**Deliverables:**
1. **Search infrastructure** — Typesense or Meilisearch (or Postgres FTS at this stage) for candidate-facing search; multilingual.
2. **Worker horizontal scaling** — multiple worker processes against the Postgres claim (the lease design supports this); per-source rate-limit token buckets.
3. **Dedupe + lifecycle tuning** against measured real overlap and closure patterns.
4. **Regional board adapters** — MyCareersFuture, Saramin, JobKorea, Bayt/GulfTalent, Computrabajo (subject to legal review).
5. **Object storage** for snapshots/archives.
6. **Monitoring** — freshness SLAs, source concentration, coverage gaps, dedupe quality.

**Dependencies:** Phase B stable; search infra decision; legal review of regional/scraping sources.

**Acceptance criteria:**
- **≥ 25 sources**; **≥ 15 countries**.
- **~25,000 ATS boards** in the registry; recurring crawl of the full board set completes within the schedule.
- Search p95 latency acceptable; multilingual search returns relevant results.
- **~1M active unique listings** reached (real, measured — not synthetic).

**Estimated effort:** 8–12 weeks.
**Cost implications:** infra $1k–$4k/month; provider/aggregator fees $1k–$5k/month; AI enrichment $1k–$10k/month.
**Major risks:** crawl throughput bottleneck; search index cost; dedupe at scale; provider concentration risk.
**Evidence needed for completion:** measured active-unique count, crawl-completion metrics, search quality report, cost-per-active-listing.

---

## Phase D — Millions of active listings

**Goal:** expand toward 5M and 10M, improve freshness guarantees, monitor source concentration/gaps, optimize cost per active listing.

**Deliverables:**
1. **Source concentration monitoring** — detect over-reliance on any single provider; diversify.
2. **Freshness guarantees** — SLAs per source class; automated stale-listing pruning.
3. **Cost optimization** — content-hash-gated enrichment; snapshot retention; provider renegotiation.
4. **Closed-platform partnership exploration** — Indeed/LinkedIn/Seek/JobStreet partner routes (business development + legal), the only realistic path to 5M+ from aggregators.
5. **Employer data-sharing / cooperative model** exploration — a fundamentally different supply for the long tail.

**Dependencies:** Phase C stable; business development for closed-platform partnerships; significant legal work.

**Acceptance criteria:**
- **≥ 5M active unique** requires **closed-platform partnership or employer direct feeds** — not achievable from self-serve/partner sources alone (see `GLOBAL-COVERAGE-MODEL.md`).
- Cost per active listing tracked and optimized.
- Source concentration (top-5 share) below a defined threshold.

**Estimated effort:** 3–6 months (phased); **multi-year** for 10M with partnerships.
**Cost implications:** $30k–$150k+/month at aggressive scale (infra + data + AI).
**Major risks:** **structural** — 5M/10M not reachable from accessible sources without partnerships; partnership approval uncertainty; AI cost at scale.
**Evidence needed for completion:** measured active-unique count, partnership agreements, cost-per-active-listing trend.

---

## Prioritization of sources

Ranked by **expected unique active listings × geographic value × commercial rights × freshness × reliability × integration cost**:

**Tier 1 (do first — Phase A/B):** Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor (ATS); Adzuna, Reed, USAJOBS, The Muse (licensed); Nordic official APIs.
**Tier 2 (Phase B/C):** Workday, Oracle Recruiting (high volume, undocumented); MyCareersFuture, Saramin, JobKorea (regional APIs); JSearch (gap fill, legal review).
**Tier 3 (Phase C, legal review):** Bayt/GulfTalent, Computrabajo, regional boards via aggregators; JobsPipe/CleanJobData/LoopCV (gap fill).
**Avoid for reading (write-only/closed):** Indeed, LinkedIn, ZipRecruiter, Seek/JobStreet — unless a partnership changes their status.

## Effort and cost summary

| Phase | Effort | Direct cost | Active-unique target |
|-------|--------|-------------|----------------------|
| A — Source foundations | 2–4 weeks | $0–$500/mo | 0 (enablement) |
| B — Initial global coverage | 4–6 weeks | $0.7k–$2.6k/mo | ~100k |
| C — Scale | 8–12 weeks | $2.6k–$17.5k/mo | ~1M |
| D — Millions | 3–6 months+ | $30k–$150k+/mo | 5M–10M (partnership-dependent) |

## Next recommended milestone

**Phase A, starting with the board-token discovery layer + the three licensed distribution-API adapters (Adzuna, Reed, USAJOBS) + the missing ATS adapters (Workable, Recruitee, Personio, Teamtailor).** This is the highest-leverage, lowest-risk first step and exercises the entire existing pipeline against **real** listings for the first time.

**Do not claim Mission012 is complete or accepted.**
