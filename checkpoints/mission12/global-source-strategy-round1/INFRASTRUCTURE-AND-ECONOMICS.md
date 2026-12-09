# Mission012 — Infrastructure and Economics (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC) for re-verified prices; original calibration 2026-11-21. Cost figures are **[V] verified** list prices where a source is cited, and **[A] modeled estimates** otherwise. This is a planning model, not a quote.

> **Round-1 correction note.** One-time (initial) costs are now **separated** from recurring monthly run-rate. The executive summary and this document use **identical scenario definitions** (Conservative ~96k active; Realistic ~566k active; Aggressive ~1.7M active) and identical totals.

## 1. Architecture principle

**Do not recommend complexity before the data volume requires it.** The existing Meridian architecture (Supabase/PostgreSQL + worker + Next.js) can scale to ~1M active listings with modest additions (search engine, discovery worker, object storage). 5M/10M require re-evaluation but are not needed for the 1M milestone.

## 2. Scenario definitions (shared with the executive summary)

| Scenario | Active unique listings | Board registry | Notes |
|----------|------------------------|----------------|-------|
| Conservative | ~96k | ~1,500 | ATS subset + Adzuna + Reed + USAJOBS |
| Realistic | ~566k | ~25,000 | Full ATS set + verified-commercial + licensed + regional |
| Aggressive | ~1.7M | ~60,000 | All accessible sources at scale |

## 3. Supabase / PostgreSQL suitability

**[V] Supabase pricing** (supabase.com/pricing):
- **Free:** $0; 500 MB DB; paused after 1 week inactivity.
- **Pro:** $25/month/org, includes **$10 compute credit** (one Micro instance), 8 GB disk (then $0.125/GB), 100k MAU (then $0.00325/MAU), 250 GB egress (then $0.09/GB).
- **Team:** $599/month.
- Compute add-ons: Micro $10 → 16XL $3,730 [1](https://supabase.com/pricing.md) [2](https://flexprice.io/blog/supabase-pricing-breakdown).
- **pgvector ships on every plan including Free** — vector search costs only the compute/storage it consumes [2](https://flexprice.io/blog/supabase-pricing-breakdown).

**[A] Modeled DB sizing:**
- **~96k listings:** ~5–15 GB. Fits **Pro + Large** (~$135/month).
- **~566k listings:** ~30–90 GB. Fits **Pro + XL/2XL** (~$235–$435/month) or a dedicated **4XL** (~$984/month) if embeddings/search live in the same DB.
- **1.7M listings:** ~150–450 GB; requires **partitioning** and likely a dedicated DB host.

**Suitability verdict:** Supabase/Postgres is **well-suited** through ~1M. For 5M+, partition the `jobs` table (by region/status) and evaluate a dedicated Postgres host (RDS/Cloud SQL/self-hosted).

### Indexing and partitioning
- **Indexes (proposed migration defines):** `jobs_next_verification_idx`, `jobs_status_active_idx`, `jobs_dedupe_signals_idx`, `job_source_links_identity_idx`, `job_source_links_source_board_idx`, `job_source_links_job_idx`.
- **[A] Partitioning at 5M+:** partition `jobs` by `location_country` or status; partition `job_source_links` by `source_id` or time.
- **Vector/full-text:** `pgvector` + Postgres `tsvector`/`pg_trgm` adequate at ~1M; at 5M+ a dedicated search engine is better.

## 4. Queue infrastructure and worker architecture

- **Current:** durable queue is **Postgres tables** (`job_boards`, `ingestion_tasks`) + RPC functions with lease fencing (Postgres-as-queue). **[A]** Scales to thousands of boards; becomes a bottleneck at tens of thousands polled per cycle.
- **[A] Scale-out path:** at high volume, add a dedicated queue (BullMQ on Redis) fronting the Postgres claim, or run multiple worker processes against the same claim (`for update skip locked` + lease already supports concurrency).
- **Crawl scheduling:** per-source `intervalMinutes`; scheduler enqueues due boards. **[A]** For ~1M, a single scheduler + small worker pool suffices; for 5M+, a distributed scheduler with per-source token buckets.

**[A] Infrastructure options:**

| Option | Initial setup | Monthly fixed | Best for |
|--------|---------------|---------------|----------|
| Supabase Postgres (current) | low | $25–$984 | ≤1M; keep current stack |
| Dedicated Postgres (RDS/Cloud SQL) | medium | ~$199–$1,500 | 5M+; cost control |
| Redis + BullMQ queue | low-medium | ~$15–$100 | high crawl throughput |
| Managed queue service | low | per-op | if avoiding Redis ops |

## 5. Object storage

**[A]** Supabase Storage or a dedicated bucket (S3/GCS) for raw source snapshots, crawl archives, and large payloads. **[V]** Supabase storage: 1 GB included on Free; metered beyond. **[A]** At ~1M, expect ~100–300 GB of snapshots (~$15–$40/month).

## 6. Search infrastructure (full-text + multilingual)

**[V] Options and pricing:**
- **Typesense** — open source (GPL-3.0), self-host free; Typesense Cloud ~$21.60/month (0.5 GB) up to ~$230 [3](https://www.meilisearch.com/blog/typesense-pricing) [4](https://typesense.org/docs/overview/comparison-with-alternatives.html).
- **Meilisearch** — open source (MIT), self-host free; Meilisearch Cloud from **$20/month** [5](https://www.meilisearch.com/pricing).
- **Algolia** — SaaS; 10k searches/month free; $0.50/1k searches, $0.40/1k records [6](https://tech-insider.org/typesense-vs-algolia-vs-meilisearch-2026/).
- **Postgres full-text** — `tsvector`/`pg_trgm`; free; adequate at ≤1M.

**[A] Recommendation:** ≤1M → Postgres FTS + pgvector (no new service). 1M–5M → Typesense or Meilisearch. 5M+ → dedicated HA search cluster. **[A]** Search sizing: index ≈ 30–50% of raw JSON; 1 GB holds ~500k–1M jobs [7](https://railway.com/deploy/typesense-job-search).

## 7. AI enrichment costs

**[V] LLM token pricing (2026, list prices):**
- Output tokens cost 5–8× input. Blended extraction price ~$4/M tokens for a mid model [8](https://www.v7labs.com/blog/llm-cost-optimization) [9](https://geotoolbox.ai/blog/ai-token-cost).
- Small models (Haiku-class): ~$0.10 input / $0.50 output per M tokens. Larger (Sonnet-class): ~$2 / $10 per M [9](https://geotoolbox.ai/blog/ai-token-cost) [10](https://bitscale.ai/blogs/ai-data-enrichment).
- **[V]** Enrichment cost: ~3,000 input + ~300 output tokens per row → **~$0.45/1,000 rows** (small model) to **~$9/1,000 rows** (large model) [10](https://bitscale.ai/blogs/ai-data-enrichment).

**[A] Meridian-specific (content-hash-gated, already implemented):** re-enrichment happens **only** when the description content changes (`shouldEnrich`). This is the key cost control — most listings are **not** re-enriched each cycle.

**Token assumptions:** 3,000 input + 300 output tokens/listing; mid-tier model at ~$0.001–$0.009 per listing for initial enrichment; recurring enrichment reduced ~70–80% by content-hash gating.

## 8. Cost model

### 8.1 ONE-TIME (initial) costs — NOT in monthly run-rate

| Item | Conservative (~96k) | Realistic (~566k) | Aggressive (~1.7M) |
|------|----------------------|-------------------|---------------------|
| Initial enrichment / backfill | ~$100–$900 | ~$560–$5,040 | ~$1,700–$15,300 |
| Initial indexing (search setup) | $0–$100 | $20–$115 | $115–$400 |
| Initial data import | engineering (no direct $) | engineering (no direct $) | engineering (no direct $) |
| Initial infrastructure setup | $0–$100 | $20–$115 | $115–$400 |
| Legal / provider onboarding | ~$500–$5,000 | ~$500–$5,000 | ~$500–$10,000 |
| **One-time total (modeled)** | **~$600–$6,100** | **~$1,100–$10,270** | **~$2,430–$26,100** |

*Initial enrichment = active_unique × $0.001–$0.009/listing. Legal/onboarding is a modeled range, not a quote.*

### 8.2 RECURRING monthly costs

| Component | Conservative (~96k) | Realistic (~566k) | Aggressive (~1.7M) |
|-----------|----------------------|-------------------|---------------------|
| Provider licences | $0–$500 | $1,000–$5,000 | $5,000–$30,000 |
| Infrastructure / DB compute | $25–$200 | $235–$984 | $984–$2,800 |
| Storage & egress | $0–$15 | $15–$40 | $40–$150 |
| Search infrastructure | $0 (Postgres FTS) | $20–$115 | $115–$400 |
| Crawling / worker compute | $0–$100 | $100–$800 | $500–$3,000 |
| AI re-enrichment (gated) | $20–$80 | $200–$1,800 | $400–$5,400 |
| Monitoring & backups | $0–$50 | $50–$200 | $200–$800 |
| Operational maintenance | $0–$100 | $100–$500 | $300–$1,500 |
| **Recurring monthly total (modeled)** | **~$45–$1,045** | **~$1,720–$10,439** | **~$7,539–$44,050** |

### 8.3 Combined view (rounded, for the executive summary)

| Scenario | One-time (initial) | Recurring monthly |
|----------|--------------------|-------------------|
| Conservative (~96k) | ~$600–$6,100 | **~$50–$1,000** |
| Realistic (~566k) | ~$1,100–$10,300 | **~$1,700–$10,400** |
| Aggressive (~1.7M) | ~$2,400–$26,100 | **~$7,500–$44,000** |

### 8.4 Per-listing acquisition cost (modeled)

**[A]** Acquisition cost per unique active listing = (provider fees + crawl compute) / unique active.
- Conservative: ~$0.005–$0.05/listing.
- Realistic: ~$0.003–$0.10/listing.
- Aggressive: ~$0.004–$0.20/listing.

### 8.5 Token / listing-change assumptions

- Initial enrichment: 3,000 input + 300 output tokens/listing; mid-tier model.
- Listing-change rate (content-hash gating): ~20–30% of listings change per cycle → recurring enrichment ≈ 20–30% of initial, further reduced by caching.

## 9. Provider quotes vs modeled costs

- **Provider quotes** (Adzuna licence, Jooble/Talent.com/ZipRecruiter partner terms, CleanJobData Enterprise, StepStone/Seek partner) are **not published**; any figures are **modeled placeholders**, not vendor quotes.
- **Modeled costs** (compute, storage, AI, crawl) use published list prices and stated assumptions.
- **Separate the two explicitly**; do not present a modeled placeholder as a provider quote.

## 10. Data retention, backup, disaster recovery

- **Retention:** keep `ACTIVE_*` listings indefinitely; retain `CLOSED`/`EXPIRED` for a defined window (e.g., 90 days) then archive to object storage; retain provenance permanently. **[A]**
- **Backup:** Supabase includes backups on paid plans (7-day on Pro; PITR is a separate add-on) [11](https://dev.to/signalsilicon/the-index-is-the-bill-managed-postgres-and-pgvector-costs-in-late-2026-3e3o). **[V]**
- **DR:** at ~1M, Postgres backup + object-storage snapshots are adequate; at 5M+, add cross-region replication / PITR.

## 11. References
Inline citations are provider pricing pages and cost analyses. Full matrix: `SOURCE-ACQUISITION-INVENTORY.csv`.
