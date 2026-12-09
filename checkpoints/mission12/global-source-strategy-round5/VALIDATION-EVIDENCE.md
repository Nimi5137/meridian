# Mission012 Global Source Strategy (Round-5) — Validation Evidence

**Research execution date:** 2026-12-06 (UTC). Validation is **local and deterministic** — no external services were called, and no application/runtime/migration state was touched.

## 1. Validation method

`checkpoints/mission12/global-source-strategy-round5/validate_round5.py` was executed against `SOURCE-ACQUISITION-INVENTORY.csv` and the five scenario deliverables. Full output is captured in `validation-output.txt`. **Result: ALL CHECKS PASSED (exit code 0).**

The validator **independently computes** every scenario's active-unique output from its stated gross, overlap and freshness inputs, then compares against the canonical displayed values. Tolerance: **relative 0.5% or absolute 1,000, whichever is larger.** Tolerances were **not** loosened to make tests pass.

This section describes exactly what the validator asserts. Anything not listed here as automated is **not** claimed to be automated.

## 2. What the validator automates

### 2.1 Structural
- 49 populated source rows.
- 35 inventory columns.
- All cells populated.

### 2.2 Status and supply-category totals
- Status totals match the expected Counter (VERIFIED 3; APPROVAL-REQUIRED 6; UNCLEAR 26; RESTRICTED 12; UNVERIFIED 2).
- Supply-category totals match (A 3; B 18; C 28).

### 2.3 Exact permission-distribution assertions (automated)
The validator compares the **actual Counter** with the **complete expected Counter** for each permission field. A changed distribution fails even if all 49 cells remain populated.

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| User-facing republication | 4 | 11 | 28 | 6 |
| Third-party redistribution / sublicensing | 2 | 17 | 28 | 2 |
| AI processing | 2 | 7 | 36 | 4 |

All seven exact distributions pass.

### 2.4 Exact onboarding-distribution assertions (automated)
Exact Counter comparison for each onboarding field:

| Onboarding field | Yes | No | Unclear |
|---|---|---|---|
| Discretionary approval required | 20 | 27 | 2 |
| Terms acceptance required | 45 | 1 | 3 |
| Credentials / registration required | 25 | 19 | 5 |

All three exact distributions pass.

### 2.5 NAV-specific fields (automated)
NAV (`norway_nav`) permission and onboarding fields are asserted exactly: user_facing_republication `Yes`; third_party_redistribution `Unclear`; ai_processing `Conditional`; discretionary_approval `No`; terms_acceptance `Yes`; credentials_registration `Yes`; operational_eligibility `Not verified`; production_verification `Not verified`.

### 2.6 Unique source-ID and scenario-composition assertions (automated)
- Exactly **49 non-empty** `source_id` values.
- Exactly **49 unique** `source_id` values.
- **No duplicated** `source_id`.
- **Scenario 1** equals exactly the three Category A IDs (`usajobs`, `sweden_jobtech`, `norway_nav`).
- **Scenario 2** equals Scenario 1 plus exactly the six documented Category B IDs (`adzuna`, `jooble`, `careerjet`, `jobkorea`, `finland_jmf`, `cleanjobdata`).
- **Scenario 2** contains no Category C ID.
- **Scenario 3** equals the independently validated set of all 49 unique source IDs.

The Round-4 tautological comparison (building a set from the CSV and comparing it with itself) was removed; Scenario 3 is now compared against the independently validated unique-ID set.

### 2.7 Independent arithmetic calculations (automated)
Central assumptions (unchanged): **overlap = 0.55 → deduplication multiplier (1 − 0.55) = 0.45; freshness_retention = 0.65; central yield = 0.2925.**

| Scenario | Inputs | Computed active-unique | Expected | Diff | Tolerance | Result |
|----------|--------|------------------------|----------|------|-----------|--------|
| 1 Rights-cleared | 450,000 × 0.45 × 0.65 | 131,625.0 | 131,625 | 0.0 | 1,000 | PASS |
| 2 Conditional/licensed | 1,935,000 × 0.45 × 0.65 | 565,987.5 | 566,000 | 12.5 | 2,830 | PASS |
| 3 Technical potential | 4,200,000 × 0.45 × 0.65 | 1,228,500.0 | 1,228,500 | 0.0 | 6,142 | PASS |

1M / 5M / 10M sensitivity (correctly labeled):

| Target | Required gross (computed) | Displayed | Result |
|--------|---------------------------|-----------|--------|
| 1M | 3,418,803 | ~3.42M | PASS |
| 5M | 17,094,017 | ~17.1M | PASS |
| 10M | 34,188,034 | ~34.2M | PASS |

### 2.8 Cross-document checks (automated)
- Corrected figures **131,625 / 566,000 / 1,228,500** present across the coverage model, executive summary, strategy, and assumptions documents.
- **No unmarked stale figures** (96,000 / 96k / 1.7M / 0.096M) in any scenario deliverable; the only occurrences are explicitly labeled "superseded Round-3 figure".
- **1M / 5M / 10M** conclusion figures (3.42M / 17.1M / 34.2M) present and qualified (not "impossible").
- **Category C** exclusion from licensed production estimates stated; Scenario 2 licensed set contains no Category C source.

### 2.9 AI eligibility and NAV exclusion checks (automated)
- The economics document states NAV AI enrichment is **EXCLUDED**; AI token cost includes **USAJOBS + Sweden JobTech only**; NAV AI is labeled a **conditional future add-on**.
- Explicitly AI-cleared sources == `{usajobs, sweden_jobtech}`; **NAV is not** in the AI-cleared set.

## 3. Checks that remain manual / outside the validator

The following are **not** automated by the validator and are **not** claimed to be:

- **Legal classification correctness** (whether each source's terms genuinely grant the classified permission). This is research-based, drawn from cited provider sources, and is **not legal advice**.
- **Operational eligibility and production verification** (whether Meridian has actually registered, accepted terms, or collected listings). Recorded as `Not verified` in the CSV; no live crawl or real listing acquisition was performed.
- **Empirical volume measurement** (overlap and freshness rates are assumptions, not measured; legally cleared volume is unquantified).
- **Provider price accuracy** (cost figures are [V] list prices where cited and [A] modeled estimates otherwise; provider quotes are unquoted estimates).
- **Personal-data / GDPR / Norwegian Personal Data Act compliance** (not fully resolved; requires qualified legal review).

## 4. Document completeness

All required documents present: GLOBAL-SOURCE-STRATEGY, SOURCE-ACQUISITION-INVENTORY (md + csv), GLOBAL-COVERAGE-MODEL, FRESHNESS-AND-LIFECYCLE-STRATEGY, INFRASTRUCTURE-AND-ECONOMICS, LEGAL-AND-DATA-RIGHTS-REVIEW, GLOBAL-IMPLEMENTATION-ROADMAP, STRATEGY-EXECUTIVE-SUMMARY, SOURCE-BIBLIOGRAPHY, RESEARCH-METHODOLOGY, ARCHITECTURE-ASSESSMENT, ASSUMPTIONS-AND-LIMITATIONS, VALIDATION-EVIDENCE, CORRECTION-REPORT.

## 5. Read-only compliance

No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was modified. The original, Round-1 through Round-4 packages are **preserved untouched**.

## 6. Limitations of validation

- **Structural/validation ≠ legal/operational validation.**
- **No live crawl or real listing acquisition** was performed.
- **Legally cleared volume is unquantified** — no authoritative volume for USAJOBS, NAV or JobTech was found, and none was invented.
- **Operational eligibility and production verification are Not verified** for all sources.
- **Mission012 is NOT claimed complete or accepted.**
