# Mission012 — Infrastructure and Economics (Round-3 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified prices; original calibration 2026-11-21. Cost figures are **[V] verified** list prices where a source is cited, and **[A] modeled estimates** otherwise. This is a planning model, not a quote.

**Round-3 change:** scenario definitions are **aligned with the coverage model** and list their **exact source composition**. Costs are mapped to the legal supply categories; sources whose licence is unapproved are **not** treated as guaranteed supply.

## 1. Scenario definitions (aligned with the coverage model)

| Scenario | Source composition | Legal status |
|----------|-------------------|--------------|
| **Conservative — rights-cleared** | Category A only: `usajobs`, `sweden_jobtech`, `norway_nav` (3 sources) | Rights-cleared; operational eligibility not verified |
| **Realistic — conditional / licensed** | Category A (3) + licensed Category B: `adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata` (9 sources) | Conditional on future agreements |
| **Aggressive — technical potential** | All 49 sources (A + B + C) | **Technical potential only** |

**Category C sources are never included in a legally usable / licensed production-supply estimate.** The aggressive scenario is technical potential only.

## 2. Cost-dependency map

| Cost type | Depends on |
|-----------|-----------|
| Existing free, rights-cleared sources | Category A (USAJOBS, Sweden JobTech, NAV) — free, no licence cost. |
| Commercial licences | Category B paid plans (Adzuna, Careerjet Job Data API, CleanJobData Starter/Pro, etc.). |
| Negotiated provider agreements | Category B restricted (Indeed, LinkedIn, iCIMS, StepStone, SEEK, etc.) — **not secured, not guaranteed**. |
| Employer data-sharing arrangements | Per-employer ATS permissions (Category C → B on approval). |
| Infrastructure (DB, search, vectors) | Independent of source licence; scales with volume. |
| AI enrichment | Token spend; depends on which sources are legally cleared for AI processing. **NAV AI scope must be confirmed before NAV enrichment.** |

## 3. One-time costs (initial build)

Separated from recurring run-rate. Includes initial enrichment/backfill, indexing, data import, infra setup, legal/provider onboarding.

| Scenario | One-time cost |
|----------|--------------|
| Conservative (rights-cleared) | ~$600 – $6,100 |
| Realistic (conditional / licensed) | ~$1,100 – $10,300 |
| Aggressive (technical potential) | ~$2,400 – $26,100 |

**One-time enrichment/backfill is NOT included in the recurring monthly run-rate.**

## 4. Recurring monthly costs

| Scenario | Recurring monthly |
|----------|------------------|
| Conservative (rights-cleared) | ~$50 – $1,000 |
| Realistic (conditional / licensed) | ~$1,700 – $10,400 |
| Aggressive (technical potential) | ~$7,500 – $44,000 |

Exec summary and economics use **identical** scenario definitions and totals.

## 5. Provider licence / approval dependencies by scenario

| Scenario | Free, rights-cleared (A) | Commercial licences (B) | Negotiated agreements (B) | Employer arrangements (ATS) |
|----------|--------------------------|-------------------------|---------------------------|----------------------------|
| Conservative | Yes — primary | None | None | None |
| Realistic | Yes | Yes (Adzuna, Careerjet paid, CleanJobData Starter/Pro, etc.) | None | Optional per-employer |
| Aggressive (technical) | Yes | Yes (broader B licences) | Yes (Indeed/LinkedIn/iCIMS/StepStone/SEEK) | Yes (per-employer ATS) |

**No source is included as guaranteed supply when its licence is unapproved.** Approved licences and agreements are a prerequisite for counting a source's volume. The 12 RESTRICTED sources require a **future partner agreement or new licence that is not secured and not guaranteed**.

## 6. Infrastructure price references [V]

- **Supabase** — Pro ~$25/mo; pgvector available on all plans.
- **Meilisearch** — from ~$20/mo (cloud).
- **Typesense** — ~$21.60/mo (entry).
- **Algolia** — usage-based; quote-only.
- **LLM token list prices** (per 1M tokens): Haiku ~$0.10 input / $0.50 output; Sonnet ~$2 / $10.

## 7. Provider quotes vs modeled costs

- **Provider quotes** (Adzuna commercial licence, Careerjet Job Data API, CleanJobData Enterprise, Algolia, closed-platform partnerships) are **unquoted estimates** — prices are not publicly published and must be obtained.
- **Modeled costs** (infra, token spend, storage/egress) are derived from [V] list prices where cited, and [A] estimates otherwise.
- Where prices are unavailable, **transparent modeled ranges** are preserved and labeled **unquoted estimates**.

## 8. Token and listing-change assumptions

- Enrichment token spend scales with unique active listings × enrichment cost per listing.
- Listing-change rate (churn) drives re-enrichment and crawl/worker cost.
- These are **[A] modeled assumptions**, not measured; they must be validated empirically.

## 9. Limitations

- Costs are planning estimates, not quotes; provider prices are unquoted where noted.
- Legally cleared run-rate cannot be finalized until Category B licences/agreements are priced and secured, and Category A volume is measured.
- **Mission012 is NOT claimed complete or accepted.** No implementation has been started.
