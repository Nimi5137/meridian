# Mission012 — Infrastructure and Economics (Round-2 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified prices; original calibration 2026-11-21. Cost figures are **[V] verified** list prices where a source is cited, and **[A] modeled estimates** otherwise. This is a planning model, not a quote.

**Round-2 change:** costs are now mapped to the **legal supply categories** so that licence/approval dependencies match the source categories. Sources whose licence is unapproved are **not** treated as guaranteed supply.

## 1. Cost-dependency map

| Cost type | Depends on |
|-----------|-----------|
| Existing free, rights-cleared sources | Category A (USAJOBS, Sweden JobTech, NAV) — free, no licence cost. |
| Commercial licences | Category B paid plans (Adzuna, Careerjet Job Data API, CleanJobData Starter/Pro, etc.). |
| Negotiated provider agreements | Category B restricted (Indeed, LinkedIn, iCIMS, StepStone, SEEK, etc.). |
| Employer data-sharing arrangements | Per-employer ATS permissions (Category C → B on approval). |
| Infrastructure (DB, search, vectors) | Independent of source licence; scales with volume. |
| AI enrichment | Token spend; depends on which sources are legally cleared for AI processing. |

## 2. One-time costs (initial build)

Separated from recurring run-rate. Includes initial enrichment/backfill, indexing, data import, infra setup, legal/provider onboarding.

| Scenario | One-time cost |
|----------|--------------|
| Conservative | ~$600 – $6,100 |
| Realistic | ~$1,100 – $10,300 |
| Aggressive | ~$2,400 – $26,100 |

**One-time enrichment/backfill is NOT included in the recurring monthly run-rate.**

## 3. Recurring monthly costs

| Scenario | Recurring monthly |
|----------|------------------|
| Conservative | ~$50 – $1,000 |
| Realistic | ~$1,700 – $10,400 |
| Aggressive | ~$7,500 – $44,000 |

Exec summary and economics use **identical** scenario definitions and totals.

## 4. Scenario definitions (aligned with the coverage model)

- **Conservative** — Category A sources only + minimal infra; ~96k technical active unique.
- **Realistic** — Category A + selected licensed Category B sources; ~566k technical active unique (conditional/technical).
- **Aggressive** — broad Category A + B + C technical collection (subject to rights); ~1.7M technical active unique.

**Note:** the realistic and aggressive figures are **technical** estimates. Legally cleared volume is **unquantified** (see coverage model). Costs shown are the **technical-scenario** envelope; the legally cleared run-rate would be lower until licences/agreements are secured.

## 5. Provider licence / approval dependencies by scenario

| Scenario | Free, rights-cleared (A) | Commercial licences (B) | Negotiated agreements (B) | Employer arrangements (ATS) |
|----------|--------------------------|-------------------------|---------------------------|----------------------------|
| Conservative | Yes — primary | Minimal | None | None |
| Realistic | Yes | Yes (Adzuna, Careerjet paid, CleanJobData Starter/Pro) | Optional | Optional per-employer |
| Aggressive | Yes | Yes (broader B licences) | Yes (Indeed/LinkedIn/iCIMS/StepStone/SEEK) | Yes (per-employer ATS) |

**No source is included as guaranteed supply when its licence is unapproved.** Approved licences and agreements are a prerequisite for counting a source's volume.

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
- Legally cleared run-rate cannot be finalized until Category B licences/agreements are priced and secured.
- **Mission012 is NOT claimed complete or accepted.** No implementation has been started.
