# Mission012 — Architecture Assessment (CORRECTED, Round 3)

**Research execution date:** 2026-12-06 (UTC). Assessment performed by **direct inspection of the repository** (read-only). No code was modified.

> **Round-3 correction note.** The Round-3 source-rights split (supply categories A/B/C) applies to **which connectors may be legally activated**: Category A connectors have **legal permission** but require **operational eligibility** (registration/credentials) and **production verification** before activation; Category B connectors require an approval/licence/agreement; Category C connectors are technical-discovery only. **No source has been operationally onboarded or production-verified.** The verification levels below are unchanged and the verdict still holds: **not production-ready**.

> **Round-1 correction note.** The prior version described the ingestion system as "functionally complete" and the engine as "production-ready." Both are **overstated**. This version separates what is **implemented** from what is **verified**, and states plainly that **no real listings have been collected** and **production operation is not demonstrated**.

## 1. Verification-level distinction (required)

Every component must be classified by **evidence level**, not just existence:

| Evidence level | Meaning |
|----------------|---------|
| **Code implemented** | The code exists in the repo. |
| **Local tests passed** | Unit/integration tests pass locally (fixtures/in-memory). |
| **Proposed schema not applied** | Migration exists only as a proposal; hosted DB is unchanged. |
| **Hosted database behavior not verified** | No real DB has been exercised with the new schema. |
| **External provider access not verified** | No real provider/credential/crawl has run. |
| **Real listings not collected** | No production listing has been fetched/stored. |
| **Production operation not demonstrated** | No end-to-end production run exists. |

## 2. Components — implemented vs verified

| Component | File | Code implemented | Local tests passed | Proposed schema not applied | External provider access not verified | Real listings not collected | Production operation not demonstrated |
|-----------|------|:---:|:---:|:---:|:---:|:---:|:---:|
| Normalization | `normalize.ts` | ✅ | ✅ | — | — | — | — |
| Deduplication | `dedupe.ts` | ✅ | ✅ | — | — | — | — |
| Lifecycle | `lifecycle.ts` | ✅ | ✅ | ✅ (cols proposed) | — | — | — |
| Enrichment | `enrichment.ts` | ✅ | ✅ | — | ✅ (AI unconfigured) | — | — |
| Pipeline | `pipeline.ts` | ✅ | ✅ | — | — | — | — |
| Store | `store-supabase.ts` | ✅ | ✅ (48/48) | ✅ (view/RPC proposed) | ✅ (no live DB) | — | — |
| Source registry | `source-registry.ts` | ✅ | ✅ | ✅ (constraints proposed) | — | — | — |
| ATS adapters (5) | `sources.ts`/`connectors.ts` | ✅ | ✅ | — | ✅ (no live board) | — | — |
| Generic feed adapter | `sources.ts` | ✅ | ✅ | — | ✅ (no live feed) | — | — |
| Worker | `worker.ts` | ✅ | ✅ | ✅ (RPCs proposed) | ✅ (no live run) | — | — |
| Ingestion entry | `scripts/ingestion-worker.ts` | ✅ | ✅ | — | ✅ (AI unconfigured) | — | — |
| Observability | `observability.ts` | ✅ | ✅ | ✅ (cols proposed) | — | — | — |
| Lifecycle/discovery schema | `proposed-migrations/…sql` | — | — | ✅ (PROPOSED ONLY) | ✅ (not applied) | — | — |

**Key caveat:** An **implemented connector is NOT a connector that collected real listings.** The 5 ATS connectors are implemented and tested, but **no real board has been crawled in production**. A synthetic benchmark is **not** evidence of real-world listing availability.

## 3. Corrected verdict

- The **ingestion engine is functionally complete for the data model** — normalization, dedupe, lifecycle, content-gated enrichment, pipeline, keyset store, and lease-fenced worker are all **implemented and locally tested**.
- It is **NOT production-ready**: the lifecycle/discovery **schema is proposed, not applied**; **hosted database behavior is unverified**; **external provider access is unverified**; **no real listings have been collected**; and **production operation has not been demonstrated**.
- The **gap to global acquisition is source breadth, board discovery, operational verification, and search/infra scale** — **not** pipeline logic.

## 4. What requires what

- **Requires a proposed schema change (NOT applied):** lifecycle columns, `job_source_links`, canonical view, `job_boards` health columns, `commit_ingestion_records` RPC, source check-constraint relaxation. **Governance review required before application.**
- **Requires external credentials/approval:** Adzuna licence, Jooble/Talent.com/ZipRecruiter approval, Reed key, partner programs, AI provider.
- **Requires new infrastructure:** board-token discovery worker + registry, worker horizontal scaling, search engine, object storage, monitoring/backup/DR.
- **Missing entirely:** source breadth (distribution-API adapters, regional adapters, missing ATS adapters Workable/Personio/Recruitee/Teamtailor/Workday/Oracle), board-token discovery, provider-rights metadata in registry, source-reliability store, real production crawl evidence.

## 5. Synthetic-benchmark caveat

**A synthetic benchmark is NOT evidence of real-world listing availability.** The ~28k records/second benchmark measures ingestion throughput on synthetic data, not the availability, freshness, or legality of real listings from any provider.
