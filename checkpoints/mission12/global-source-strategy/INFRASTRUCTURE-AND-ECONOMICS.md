# Mission012 — Infrastructure and Economics

**Research date:** 2026-11-21 (UTC). Cost figures are **[V] verified** list prices where a source is cited, and **[A] modeled estimates** otherwise. This is a planning model, not a quote.

---

## 1. Architecture principle

**Do not recommend complexity before the data volume requires it.** The existing Meridian architecture is **Supabase/PostgreSQL + a worker + the Next.js app**. That stack can scale from the current baseline to ~1M active listings with **modest additions** (a search engine, a discovery worker, object storage). **5M and 10M** require a re-evaluation (dedicated search, partitioning, separate worker fleet) but are **not** needed for the 1M milestone.

---

## 2. Supabase / PostgreSQL suitability

**[V] Supabase pricing** (supabase.com/pricing, verified):
- **Free:** $0; 500 MB DB, 2 active projects, paused after 1 week inactivity.
- **Pro:** $25/month/org, includes **$10 compute credit** (covers one Micro instance), 8 GB disk/project (then $0.125/GB), 100k MAU (then $0.00325/MAU), 250 GB egress (then $0.09/GB).
- **Team:** $599/month.
- Compute add-ons: Micro $10, Small $15, Medium $60, Large $110, XL $210, 2XL $410, 4XL $960, 8XL $1,870, 12XL $2,800, 16XL $3,730 [1](https://supabase.com/pricing.md) [2](https://flexprice.io/blog/supabase-pricing-breakdown).
- **pgvector ships on every plan including Free at no extra charge** — vector search costs only the compute/storage it consumes [2](https://flexprice.io/blog/supabase-pricing-breakdown).

**[A] Modeled DB sizing for the jobs corpus:**
- **100k listings:** ~5–15 GB (metadata + descriptions + provenance + snapshots). Fits **Pro + Large** (~$135/month) comfortably.
- **1M listings:** ~50–150 GB. Fits **Pro + XL/2XL** (~$235–$435/month) or a dedicated **4XL** (~$984/month) if embeddings/search live in the same DB.
- **5–10M listings:** ~200–600 GB+; requires **partitioning** and likely a dedicated DB host.

**Suitability verdict:** Supabase/Postgres is **well-suited** through the 1M milestone. For 5M+, **partition** the `jobs` table (by region or status) and evaluate a dedicated Postgres host (RDS/Cloud SQL/self-hosted) for cost control.

### Indexing and partitioning
- **Indexes (proposed migration already defines):** `jobs_next_verification_idx` (partial, `active=true`), `jobs_status_active_idx`, `jobs_dedupe_signals_idx` (employer, title), `job_source_links_identity_idx` (unique), `job_source_links_source_board_idx`, `job_source_links_job_idx`.
- **[A] Partitioning at 5M+:** partition `jobs` by `location_country` or by status; partition `job_source_links` by `source_id` or time. Keeps the active working set small and keyset pagination cheap.
- **Vector/full-text:** `pgvector` (embeddings for semantic matching) + Postgres `tsvector`/`pg_trgm` for multilingual full-text are adequate at 1M; at 5M+ a dedicated search engine is better.

---

## 3. Queue infrastructure and worker architecture

- **Current:** the durable queue is **Postgres tables** (`job_boards`, `ingestion_tasks`) + RPC functions (`enqueue_due_boards`, `claim_ingestion_task`, `finish_ingestion_task`) with lease fencing. This is **Postgres-as-queue** — simple, transactional, no new infra. **[A]** It scales to thousands of boards but becomes a bottleneck at tens of thousands of boards polled per cycle.
- **[A] Scale-out path:** at high volume, introduce a dedicated queue (BullMQ on Redis, or a managed queue) **fronting** the Postgres claim, OR run **multiple worker processes** against the same Postgres claim (the `for update skip locked` + lease design already supports concurrency). The **worker architecture** (registry → adapter → fetch → pipeline → lease-fenced commit) is already process-agnostic.
- **Crawl scheduling:** per-source `intervalMinutes` in the registry; a scheduler enqueues due boards. **[A]** For 1M, a single scheduler + a small worker pool is sufficient; for 5M+, a distributed scheduler with per-source rate-limit token buckets.

**[A] Infrastructure options comparison:**

| Option | Initial setup | Monthly fixed | Usage | Best for |
|--------|---------------|---------------|-------|----------|
| Supabase Postgres (current) | low | $25–$984 | compute/storage/egress | ≤1M; keep current stack |
| Dedicated Postgres (RDS/Cloud SQL) | medium | ~$199–$1,500 | compute/storage | 5M+; cost control |
| Redis + BullMQ queue | low-medium | ~$15–$100 | compute | high crawl throughput |
| Queue service (managed) | low | per-op | messages | if avoiding Redis ops |

---

## 4. Object storage

**[A]** Use **Supabase Storage** (included in plans, metered beyond quota) or a dedicated bucket (S3/GCS). Use for:
- **Raw source snapshots** (for replay/debug).
- **Crawl archives** (historical listings).
- **Large description payloads** if moving them out of the DB (not required at 1M).
**[V]** Supabase storage: 1 GB included on Free; metered beyond; egress pooled [1](https://supabase.com/pricing.md). **[A]** At 1M, expect ~100–300 GB of snapshots; ~$15–$40/month.

---

## 5. Search infrastructure (full-text + multilingual)

**[V] Options and pricing:**
- **Typesense** — open source (GPL-3.0), self-host free; Typesense Cloud ~$21.60/month (0.5 GB) up to ~$230 (4–8 GB); in-memory, typo-tolerant, built-in Raft clustering [3](https://www.meilisearch.com/blog/typesense-pricing) [4](https://typesense.org/docs/overview/comparison-with-alternatives.html).
- **Meilisearch** — open source (MIT), self-host free; Meilisearch Cloud from **$20/month** (XS 0.5 vCPU/1 GB); disk $0.165/GiB, bandwidth $0.15/GB [5](https://www.meilisearch.com/pricing).
- **Algolia** — SaaS; 10k searches/month free; $0.50/1k searches, $0.40/1k records [3](https://tech-insider.org/typesense-vs-algolia-vs-meilisearch-2026/).
- **Postgres full-text** — `tsvector`/`pg_trgm`; free; adequate at ≤1M.

**[A] Recommendation:**
- **≤1M:** **Postgres full-text** + `pgvector` (no new service) — keep it simple.
- **1M–5M:** add **Typesense or Meilisearch** (self-hosted or Cloud) for candidate-facing search; both support **multilingual** search and are far cheaper than Algolia at job-board volume. Typesense's salary-range faceting and HA are advantages; Meilisearch has better zero-config defaults.
- **5M+:** dedicated search cluster with HA (Typesense 3-node Raft, or Meilisearch Cloud HA); consider per-region indices.

**[A] Search sizing:** index ≈ 30–50% of raw JSON; 1 GB holds ~500k–1M jobs [6](https://railway.com/deploy/typesense-job-search).

---

## 6. AI enrichment costs

**[V] LLM token pricing (2026, list prices):**
- Output tokens cost 5–8× input. Reasoning tokens bill as output. Blended extraction price ~$4/M tokens for a mid model [7](https://www.v7labs.com/blog/llm-cost-optimization) [8](https://geotoolbox.ai/blog/ai-token-cost).
- Small models (Haiku-class): ~$0.10 input / $0.50 output per M tokens. Larger (Sonnet-class): ~$2 / $10 per M [8](https://geotoolbox.ai/blog/ai-token-cost) [9](https://bitscale.ai/blogs/ai-data-enrichment).
- **[V]** Enrichment cost: ~3,000 input tokens + ~300 output tokens per row → **~$0.45/1,000 rows** (small model) to **~$9/1,000 rows** (large model) [9](https://bitscale.ai/blogs/ai-data-enrichment).

**[A] Meridian-specific (content-hash-gated, already implemented):** re-enrichment happens **only** when the description content changes (`shouldEnrich`). This is the key cost control — most listings are **not** re-enriched each cycle.

**[A] Modeled AI cost by scenario** (using a mid-tier model, ~$0.001–$0.009 per listing, with content-hash gating reducing recurring enrichment by ~70–80%):

| Scenario | Active listings | Initial enrichment | Recurring enrichment | AI monthly |
|----------|----------------|--------------------|-----------------------|------------|
| Conservative (~100k) | 100k | ~$100–$900 | ~$20–$80 | **~$120–$980** |
| Realistic (~1M) | 1M | ~$1k–$9k | ~$200–$1,800 | **~$1.2k–$11k** |
| Aggressive (~2–3M) | 2–3M | ~$2k–$27k | ~$400–$5,400 | **~$2.4k–$32k** |

*(Using mid-tier ~$0.001–$0.009/listing; wide range reflects model choice.)*

---

## 7. Cost breakdown (modeled)

### 7.1 Initial setup costs (one-time)

| Item | Cost (est.) |
|------|-------------|
| Search infra (Typesense/Meilisearch, self-host or Cloud) | $0–$100 setup |
| Board-token discovery worker + registry | engineering (no direct $) |
| ATS + distribution-API adapters | engineering |
| Legal review of provider terms | engineering/legal |

### 7.2 Monthly fixed costs

| Scenario | Supabase/Postgres | Search | Storage | Monitoring | Total fixed |
|----------|-------------------|--------|---------|-----------|-------------|
| Conservative | $25–$135 | $0 (Postgres FTS) | $0–$15 | $0–$50 | **~$25–$200** |
| Realistic | $235–$984 | $20–$115 | $15–$40 | $50–$200 | **~$320–$1,340** |
| Aggressive | $984–$2,800 | $115–$400 | $40–$150 | $200–$800 | **~$1,340–$4,150** |

### 7.3 Usage-dependent costs

| Item | Modeled |
|------|---------|
| Provider API fees (Adzuna licence, Reed, JSearch, aggregators) | $0–$30k/month by scenario |
| Data egress (Supabase beyond 250 GB) | $0.09/GB |
| Storage beyond quota | $0.125/GB |
| MAU (if applicable) | $0.00325/MAU over 100k |

### 7.4 Per-listing acquisition cost (modeled)

**[A]** Acquisition cost per unique active listing = (provider fees + crawl compute) / unique active.
- **Conservative:** ~$0.01–$0.05/listing (mostly free/quota-bound sources).
- **Realistic:** ~$0.01–$0.10/listing (licensed APIs + aggregator gaps).
- **Aggressive:** ~$0.05–$0.30/listing (paid aggregators, scraping compute, partner fees).

### 7.5 AI enrichment cost per listing (modeled)

- ~$0.001–$0.009/listing (model-dependent), **reduced by content-hash gating** to a fraction on recurring cycles.

### 7.6 Search and storage cost per listing (modeled)

- **[A]** ~$0.0001–$0.001/listing/month for search (Typesense/Meilisearch Cloud amortized); ~$0.00001–$0.0001/listing/month for storage.

---

## 8. Combined monthly operating cost (summary)

| Scenario | Data acquisition | Infrastructure (fixed) | AI enrichment | Monitoring/ops | **Estimated monthly total** |
|----------|------------------|------------------------|---------------|---------------|---------------------------|
| Conservative (~100k active) | $0–$500 | $25–$200 | $120–$980 | $0–$50 | **~$150–$1,730** |
| Realistic (~1M active) | $1k–$5k | $320–$1,340 | $1.2k–$11k | $50–$200 | **~$2.6k–$17.5k** |
| Aggressive (~2–3M active) | $5k–$30k | $1,340–$4,150 | $2.4k–$32k | $200–$800 | **~$9k–$67k** |

**[A]** The 5M/10M targets would push AI and infrastructure costs higher; these are **not** reliably estimable from self-serve sources alone (see `GLOBAL-COVERAGE-MODEL.md`).

---

## 9. Data retention, backup, disaster recovery

- **Retention:** keep `ACTIVE_*` listings indefinitely; retain `CLOSED`/`EXPIRED` for a defined window (e.g., 90 days) then archive to object storage; retain provenance permanently. **[A]**
- **Backup:** Supabase includes backups on paid plans (7-day on Pro; PITR is a separate $100/month add-on) [10](https://dev.to/signalsilicon/the-index-is-the-bill-managed-postgres-and-pgvector-costs-in-late-2026-3e3o). **[V]**
- **DR:** at 1M, the Postgres backup + object-storage snapshots are adequate. At 5M+, add cross-region replication / PITR.

## 10. References

Inline citations are provider pricing pages and cost analyses. Full matrix: `SOURCE-ACQUISITION-INVENTORY.csv`.
