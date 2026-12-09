# Mission012 — Infrastructure and Economics (Round-4 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified prices; original calibration 2026-11-21. Cost figures are **[V] verified** list prices where a source is cited, and **[A] modeled estimates** otherwise. This is a planning model, not a quote.

**Round-4 change:** scenario definitions aligned with the coverage model; **AI token cost explicitly separated** so that NAV AI enrichment is **excluded** from any scenario that assumes only currently explicit AI permission, and shown only as a clearly labeled conditional future cost.

## 1. Scenario definitions (aligned with the coverage model)

| Scenario | Source composition | Legal status | Type |
|----------|-------------------|--------------|------|
| **Conservative — rights-cleared republication** | Category A only: `usajobs`, `sweden_jobtech`, `norway_nav` (3 sources) | Rights-cleared; operational eligibility not verified | Rights-cleared (partial AI) |
| **Realistic — conditional / licensed** | Category A (3) + licensed Category B: `adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata` (9 sources) | Conditional on future agreements | Conditional |
| **Aggressive — technical potential** | All 49 sources (A + B + C) | **Technical potential only** | Technical-only |

**Category C sources are never included in a legally usable / licensed production-supply estimate.** The aggressive scenario is technical potential only.

## 2. AI-enrichment cost treatment (Round-4)

AI token cost is **legally gated** by each source's AI-processing permission. The baseline cost scenarios include AI enrichment **only for the explicitly AI-cleared supply**.

| Supply bucket | Sources | AI enrichment in baseline cost |
|---------------|---------|-------------------------------|
| **Explicitly AI-cleared** | USAJOBS, Sweden JobTech | **Included** — explicit AI-processing permission |
| **Conditional AI** | NAV | **EXCLUDED** from baseline. NAV AI enrichment is a **conditional future cost** gated on NAV confirming its AI-processing scope. |
| **Category B / C** | all others | **Not included** unless a source's written licence explicitly permits AI processing. No source is silently AI-enriched. |

**Does the AI token cost include NAV?** No. The baseline AI token cost includes **only USAJOBS and Sweden JobTech** (the two explicitly AI-cleared sources). **NAV AI enrichment is excluded** from the conservative, realistic and aggressive baseline cost scenarios.

**Conditional future scenario (NAV AI use):** if NAV confirms AI-processing scope and approves enrichment, a **conditional** incremental AI token cost would be added. This is **not** included in any baseline figure and is shown only as a labeled dependency:

| Conditional item | Dependency | Treatment |
|------------------|------------|-----------|
| NAV AI enrichment token cost | NAV confirms AI-processing scope in writing | **Excluded** from baseline; add only after confirmation. Labeled **conditional**. |

**No AI enrichment is silently included for any source whose AI-processing permission is `Conditional`, `Unclear` or prohibited.** The source-rights classification is not changed to make the cost model easier.

## 3. Cost-dependency map

| Cost type | Depends on |
|-----------|-----------|
| Existing free, rights-cleared sources | Category A (USAJOBS, Sweden JobTech, NAV) — free, no licence cost. |
| Commercial licences | Category B paid plans (Adzuna, Careerjet Job Data API, CleanJobData Starter/Pro, etc.). |
| Negotiated provider agreements | Category B restricted (Indeed, LinkedIn, iCIMS, StepStone, SEEK, etc.) — **not secured, not guaranteed**. |
| Employer data-sharing arrangements | Per-employer ATS permissions (Category C → B on approval). |
| Infrastructure (DB, search, vectors) | Independent of source licence; scales with volume. |
| AI enrichment (baseline) | Token spend for **explicitly AI-cleared sources only** (USAJOBS, Sweden JobTech). **NAV AI excluded** until scope confirmed. |

## 4. One-time costs (initial build)

Separated from recurring run-rate. Includes initial enrichment/backfill, indexing, data import, infra setup, legal/provider onboarding. **Initial enrichment includes AI enrichment only for the explicitly AI-cleared sources (USAJOBS, Sweden JobTech); NAV AI enrichment is excluded.**

| Scenario | One-time cost |
|----------|--------------|
| Conservative (rights-cleared republication) | ~$600 – $6,100 |
| Realistic (conditional / licensed) | ~$1,100 – $10,300 |
| Aggressive (technical potential) | ~$2,400 – $26,100 |

**One-time enrichment/backfill is NOT included in the recurring monthly run-rate.**

## 5. Recurring monthly costs

| Scenario | Recurring monthly |
|----------|------------------|
| Conservative (rights-cleared republication) | ~$50 – $1,000 |
| Realistic (conditional / licensed) | ~$1,700 – $10,400 |
| Aggressive (technical potential) | ~$7,500 – $44,000 |

Exec summary and economics use **identical** scenario definitions and totals. **NAV AI enrichment is excluded from all recurring baseline figures**; it is a conditional add-on only after NAV confirmation.

## 6. Provider licence / approval dependencies by scenario

| Scenario | Free, rights-cleared (A) | Commercial licences (B) | Negotiated agreements (B) | Employer arrangements (ATS) |
|----------|--------------------------|-------------------------|---------------------------|----------------------------|
| Conservative | Yes — primary | None | None | None |
| Realistic | Yes | Yes (Adzuna, Careerjet paid, CleanJobData Starter/Pro, etc.) | None | Optional per-employer |
| Aggressive (technical) | Yes | Yes (broader B licences) | Yes (Indeed/LinkedIn/iCIMS/StepStone/SEEK) | Yes (per-employer ATS) |

**No source is included as guaranteed supply when its licence is unapproved.** Approved licences and agreements are a prerequisite for counting a source's volume. The 12 RESTRICTED sources require a **future partner agreement or new licence that is not secured and not guaranteed**.

## 7. Infrastructure price references [V]

- **Supabase** — Pro ~$25/mo; pgvector available on all plans.
- **Meilisearch** — from ~$20/mo (cloud).
- **Typesense** — ~$21.60/mo (entry).
- **Algolia** — usage-based; quote-only.
- **LLM token list prices** (per 1M tokens): Haiku ~$0.10 input / $0.50 output; Sonnet ~$2 / $10.

## 8. Provider quotes vs modeled costs

- **Provider quotes** (Adzuna commercial licence, Careerjet Job Data API, CleanJobData Enterprise, Algolia, closed-platform partnerships) are **unquoted estimates** — prices are not publicly published and must be obtained.
- **Modeled costs** (infra, token spend, storage/egress) are derived from [V] list prices where cited, and [A] estimates otherwise.
- Where prices are unavailable, **transparent modeled ranges** are preserved and labeled **unquoted estimates**.

## 9. Token and listing-change assumptions

- Enrichment token spend scales with unique active listings × enrichment cost per listing, **for explicitly AI-cleared sources only**.
- Listing-change rate (churn) drives re-enrichment and crawl/worker cost.
- These are **[A] modeled assumptions**, not measured; they must be validated empirically.

## 10. Limitations

- Costs are planning estimates, not quotes; provider prices are unquoted where noted.
- Legally cleared run-rate cannot be finalized until Category B licences/agreements are priced and secured, Category A volume is measured, and NAV's AI-processing scope is confirmed.
- **NAV AI enrichment is excluded** from all baseline cost figures until NAV confirms scope.
- **Mission012 is NOT claimed complete or accepted.** No implementation has been started.
