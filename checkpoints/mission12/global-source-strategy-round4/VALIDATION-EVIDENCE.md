# Mission012 Global Source Strategy (Round-4) — Validation Evidence

**Research execution date:** 2026-12-06 (UTC). Validation is **local and deterministic** — no external services were called, and no application/runtime/migration state was touched.

## 1. Validation method

`checkpoints/mission12/global-source-strategy-round4/validate_round4.py` was executed against `SOURCE-ACQUISITION-INVENTORY.csv` and the five scenario deliverables. Full output is captured in `validation-output.txt`. **Result: ALL CHECKS PASSED.**

The validator **independently computes** every scenario's active-unique output from its stated gross, overlap and freshness inputs, then compares against the canonical displayed values and against the figures present in the documents. Tolerance: **relative 0.5% or absolute 1,000, whichever is larger.**

## 2. Central assumptions (validated)

| Assumption | Value |
|-----------|-------|
| overlap (duplicate fraction) | 0.55 |
| deduplication multiplier (1 − overlap) | 0.45 |
| freshness_retention | 0.65 |
| central yield | 0.2925 |

**All three scenarios use the same central assumptions.**

## 3. Structural validation

- **Header field count:** 35. **Data rows:** 49. **All cells populated:** yes.

## 4. Status and category totals

| Status | Count | Supply category | Count |
|--------|-------|-----------------|-------|
| VERIFIED COMMERCIAL ACCESS | 3 | A — Legally cleared | 3 |
| AVAILABLE, APPROVAL REQUIRED | 6 | B — Conditional supply | 18 |
| PUBLIC ACCESS, RIGHTS UNCLEAR | 26 | C — Technical potential | 28 |
| RESTRICTED | 12 | | |
| UNVERIFIED | 2 | | |
| **Total** | **49** | **Total** | **49** |

## 5. Permission-field totals (each sums to 49)

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| User-facing republication | 4 | 11 | 28 | 6 |
| Third-party redistribution / sublicensing | 2 | 17 | 28 | 2 |
| AI processing | 2 | 7 | 36 | 4 |

## 6. Onboarding-field totals (each sums to 49)

| Onboarding field | Yes | No | Unclear |
|---|---|---|---|
| Discretionary approval required | 20 | 27 | 2 |
| Terms acceptance required | 45 | 1 | 3 |
| Credentials / registration required | 25 | 19 | 5 |

## 7. NAV-specific field validation

| Field | NAV value | Expected |
|-------|-----------|----------|
| user_facing_republication_verified | Yes | Yes |
| third_party_redistribution_or_sublicensing_verified | Unclear | Unclear |
| ai_processing_verified | Conditional | Conditional |
| discretionary_approval_required | No | No |
| terms_acceptance_required | Yes | Yes |
| credentials_registration_required | Yes | Yes |
| operational_eligibility_verified | Not verified | Not verified |
| production_verification_verified | Not verified | Not verified |

## 8. Scenario source composition (validated)

- **Scenario 1** = Category A set = `{norway_nav, sweden_jobtech, usajobs}`.
- **Scenario 2** = Scenario 1 + `{adzuna, careerjet, cleanjobdata, finland_jmf, jobkorea, jooble}` (all Category B). **Excludes Category C.**
- **Scenario 3** = all 49 sources.

## 9. Scenario arithmetic (independently computed by the validator)

| Scenario | Inputs | Computed active-unique | Expected | Diff | Tolerance | Result |
|----------|--------|------------------------|----------|------|-----------|--------|
| 1 Rights-cleared | 450,000 × 0.45 × 0.65 | 131,625.0 | 131,625 | 0.0 | 1,000 | PASS |
| 2 Conditional/licensed | 1,935,000 × 0.45 × 0.65 | 565,987.5 | 566,000 | 12.5 | 2,830 | PASS |
| 3 Technical potential | 4,200,000 × 0.45 × 0.65 | 1,228,500.0 | 1,228,500 | 0.0 | 6,142 | PASS |

## 10. 1M / 5M / 10M sensitivity (validated)

| Target | Required gross (computed) | Expected | Result |
|--------|---------------------------|----------|--------|
| 1M | 3,418,803 | ~3.42M | PASS |
| 5M | 17,094,017 | ~17.1M | PASS |
| 10M | 34,188,034 | ~34.2M | PASS |

## 11. Cross-document consistency

- Corrected figures **131,625 / 566,000 / 1,228,500** present across the coverage model, executive summary, strategy, and assumptions documents.
- **No unmarked stale figures** (96,000 / 96k / 1.7M / 0.096M) in any scenario deliverable; the only occurrences are explicitly labeled "superseded Round-3 figure" in the executive-summary corrections table.
- **NAV AI enrichment EXCLUDED** from the AI-cleared cost scenario; AI token cost includes **USAJOBS + Sweden JobTech only**; NAV AI shown as a conditional future add-on.
- **Explicitly AI-cleared sources = {usajobs, sweden_jobtech}**; NAV is **not** in the AI-cleared set.
- **1M / 5M / 10M** conclusion figures (3.42M / 17.1M / 34.2M) present and qualified (not "impossible").
- **Category C** exclusion from licensed production estimates stated; Scenario 2 licensed set contains no Category C source.

## 12. Document completeness

All required documents present: GLOBAL-SOURCE-STRATEGY, SOURCE-ACQUISITION-INVENTORY (md + csv), GLOBAL-COVERAGE-MODEL, FRESHNESS-AND-LIFECYCLE-STRATEGY, INFRASTRUCTURE-AND-ECONOMICS, LEGAL-AND-DATA-RIGHTS-REVIEW, GLOBAL-IMPLEMENTATION-ROADMAP, STRATEGY-EXECUTIVE-SUMMARY, SOURCE-BIBLIOGRAPHY, RESEARCH-METHODOLOGY, ARCHITECTURE-ASSESSMENT, ASSUMPTIONS-AND-LIMITATIONS, VALIDATION-EVIDENCE, CORRECTION-REPORT.

## 13. Read-only compliance

No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was modified. The original, Round-1, Round-2 and Round-3 packages are **preserved untouched**.

## 14. Limitations of validation

- **Structural validation ≠ legal/operational validation.**
- **No live crawl or real listing acquisition** was performed.
- **Legally cleared volume is unquantified** — no authoritative volume for USAJOBS, NAV or JobTech was found, and none was invented.
- **Operational eligibility and production verification are Not verified** for all sources.
- **Mission012 is NOT claimed complete or accepted.**
