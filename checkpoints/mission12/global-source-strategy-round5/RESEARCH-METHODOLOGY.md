# Mission012 — Research Methodology (Round-4 corrected)

**Research execution date:** 2026-12-06 (UTC) for the correction round (fresh web research). 2026-11-21 for the original session. **READ-ONLY research and planning.**

## 1. Scope and constraints

This is a **read-only** documentation and research correction. No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was touched. No subscriptions were purchased, no external accounts created, no provider terms accepted, and no real listings collected.

## 2. Four distinct dates

To avoid the Round-1 error of using a copied baseline date, four dates are distinguished:

| Date | Meaning |
|------|---------|
| **Research execution date** | 2026-12-06 (UTC) — when this correction's web research was performed. |
| **Provider-page publication date** | When a provider last published its terms/pricing (where known). |
| **Access date** | When a specific page was actually retrieved/checked. |
| **Package-generation date** | When the evidence package was assembled (2026-12-06). |

Where a source's last-verified date cannot be established, it is marked `unknown` and flagged for re-verification.

## 3. Evidence standards

- **Primary sources preferred:** provider terms, legal pages, API documentation, pricing pages.
- **Third-party articles** supplement but do not substitute for primary legal evidence.
- Where a provider's terms/pricing/capabilities cannot be verified, this is stated explicitly.
- **No citations, terms, prices, statistics, or source capabilities are invented.**

## 4. Round-3 method

1. **NAV permission-boundary separation:** re-read the two official NAV sources and separated **legal permission** (established by the published terms) from **operational eligibility** (registration, terms acceptance, private token — not verified) and **production verification** (not verified).
2. **AI-enrichment correction:** kept NAV AI processing `Conditional`; distinguished AI inference/enrichment from model training; stated separately how many sources have explicit republication/display permission (4) vs explicit AI-processing permission (2).
3. **Republication / redistribution split:** replaced the single `redistribution_verified` field with `user_facing_republication_verified` + `third_party_redistribution_or_sublicensing_verified`. NAV: own-service `Yes`, third-party `Unclear`.
4. **Approval/onboarding split:** replaced `written_approval_required` with `discretionary_approval_required` + `terms_acceptance_required` + `credentials_registration_required`; added `operational_eligibility_verified` and `production_verification_verified`.
5. **Scenario reconciliation:** assigned exact source IDs to each volume scenario; distinguished rights-cleared / conditional / technical-only; labeled all gross volumes as hypothetical planning assumptions.
6. **5M/10M qualification:** replaced categorical "not achievable" with qualified conclusions (not demonstrated; no evidenced supply path; would require much larger coverage/agreements).
7. **Consistency scan:** automated checks for record/status totals, category totals, every permission-field total, NAV-specific fields, onboarding fields, scenario composition, and 1M/5M/10M language.

## 4b. Round-4 method

1. **Arithmetic reconciliation:** recomputed every scenario output from the formula `active_unique = gross × (1 − overlap) × freshness_retention` with central assumptions **overlap = 0.55** (deduplication multiplier **1 − 0.55 = 0.45**) and **freshness_retention = 0.65** (yield **0.2925**). All three scenarios use the same central assumptions. Corrected Scenario 1 to **131,625**, Scenario 2 to **565,987.5 ≈ 566,000**, Scenario 3 to **1,228,500**.
2. **Overlap labeling:** made the assumption labeling self-consistent (overlap = 0.55; deduplication multiplier = 0.45).
3. **AI-eligible supply separation:** separated legal republication supply (3 sources) from explicitly AI-cleared supply (USAJOBS, Sweden JobTech — 2) and conditional AI supply (NAV — 1).
4. **NAV AI cost exclusion:** excluded NAV AI enrichment from all baseline cost scenarios; shown only as a labeled conditional future add-on gated on NAV confirmation.
5. **Sensitivity recalculation:** recalculated 1M required gross (~3.42M central; ~2.86M–4.55M range), 5M (~17.1M), 10M (~34.2M), and additional supply to 1M (+434,012.5 active-unique ≈ +1.48M gross).
6. **Validator strengthening:** the Round-4 validator **independently computes** every scenario output from its stated inputs and fails on any mismatch beyond a stated tolerance; it also checks exact scenario source composition, cross-document figure consistency, absence of unmarked stale figures, NAV AI cost exclusion, 1M/5M/10M conclusion consistency, and Category C exclusion from licensed estimates.
7. **Delivery reconciliation:** inspected the local package, ZIP and Dropbox folder and reported the exact upload state.

## 5. Reproducibility

- The corrected CSV is generated by `checkpoints/mission12/global-source-strategy-round3/build_inventory_round3.py`, which reads the preserved Round-2 CSV and applies per-source corrections deterministically. (Round 4 makes no schema or source-data change, so the CSV is carried forward unchanged.)
- The Round-4 validator is `checkpoints/mission12/global-source-strategy-round4/validate_round4.py`.
- A SHA-256 manifest covers every packaged file.

## 6. Limitations

- Structural validation ≠ legal/operational validation.
- Classifications reflect research, not provider-approved contracts. **Not legal advice.**
- **Mission012 is NOT claimed complete or accepted.**
