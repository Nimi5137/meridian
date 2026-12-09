# Mission012 Global Source Strategy (Round-7) — Validation Evidence

**Research execution date:** 2026-12-06 (UTC). Validation is **local and deterministic** — no external services were called, and no application/runtime/migration state was touched.

## 1. Validation method

`checkpoints/mission12/global-source-strategy-round7/validate_round7.py` was executed against `SOURCE-ACQUISITION-INVENTORY.csv` and the five scenario deliverables. It **preserves every Round-6 check** and adds provenance validation. Full output is captured in `validation-output.txt`. **Result: ALL CHECKS PASSED (exit code 0).**

Mutation tests (`mutation_tests_round7.py`, output in `mutation-output.txt`) verify that the validator actually catches incorrect inputs. **Result: ALL MUTATIONS CAUGHT (baseline passes, every mutation fails).**

The validator **independently computes** every scenario's active-unique output from its stated gross, overlap and freshness inputs. Tolerance: **relative 0.5% or absolute 1,000, whichever is larger.** Tolerances were **not** loosened.

This section describes exactly what the validator asserts. Anything not listed here as automated is **not** claimed to be automated.

## 2. Independent golden fixture and its provenance

`golden_fixture.py` is the **independently maintained reference** for the 49 source IDs and the expected Scenario 1/2/3 compositions. It is **not** constructed from the CSV under test.

**Round-7 provenance validation.** The independence of the fixture is now demonstrated against an **original, independently preserved reference register**: the Round-1 correction package's source inventory CSV, preserved immutably as `original-source-register-round1.csv` (SHA-256 `56751801f580052a276c8e467fbc1034ebb309b5365988a7d176d66ec9c7c63f`, 29 columns, 36,399 B, dated 2026-12-06 16:48). The validator compares the **original reference, the golden fixture, and the CSV under test as three separate sets**, asserting exact equality, 49 unique IDs, no missing, no unexpected, and no duplicates. The full three-way comparison passes. See `PROVENANCE-RECORD.md` for the reference's package, filename, date, hash, and the search that confirms it is the earliest preserved 49-ID register.

## 3. What the validator automates

### 3.1 Structural
- 49 populated source rows.
- 35 inventory columns.
- All cells populated.

### 3.2 Status and supply-category totals
- Status totals match the expected Counter (VERIFIED 3; APPROVAL-REQUIRED 6; UNCLEAR 26; RESTRICTED 12; UNVERIFIED 2).
- Supply-category totals match (A 3; B 18; C 28).

### 3.3 Exact permission-distribution assertions (automated)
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

### 3.4 Exact onboarding-distribution assertions (automated)
Exact Counter comparison for each onboarding field:

| Onboarding field | Yes | No | Unclear |
|---|---|---|---|
| Discretionary approval required | 20 | 27 | 2 |
| Terms acceptance required | 45 | 1 | 3 |
| Credentials / registration required | 25 | 19 | 5 |

All three exact distributions pass.

### 3.5 NAV-specific fields (automated)
NAV (`norway_nav`) permission and onboarding fields are asserted exactly: user_facing_republication `Yes`; third_party_redistribution `Unclear`; ai_processing `Conditional`; discretionary_approval `No`; terms_acceptance `Yes`; credentials_registration `Yes`; operational_eligibility `Not verified`; production_verification `Not verified`.

### 3.6 Unique source-ID and scenario-composition assertions (automated, non-tautological)
- Exactly **49 non-empty** `source_id` values.
- Exactly **49 unique** `source_id` values.
- **No duplicated** `source_id`.
- **CSV unique IDs == independent golden fixture (49 IDs)** — with explicit missing/unexpected reporting.
- **Scenario 1:** documented composition (parsed from `GLOBAL-COVERAGE-MODEL.md`) == independent expected 3-source set; all Category A.
- **Scenario 2:** documented composition == independent expected 9-source set; exactly 9 sources; Category A subset == the three Category A IDs; Category B subset all in Category B; no Category C ID.
- **Scenario 3:** documented as "all 49"; CSV unique IDs == independent golden fixture (49 IDs); no missing IDs; no unexpected IDs.

The Round-5 tautology (`S3_expected = unique_ids; S3_expected == unique_ids`) and the tautological Scenario 2 check were removed. The expected sets are now the independent golden fixture, and the documented composition is parsed from the documents and compared against that fixture.

### 3.7 Independent arithmetic calculations (automated)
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

### 3.8 Mutation tests (automated)
`mutation_tests_round7.py` applies each mutation to a temporary copy (or, for fixture mutations, in-memory) and asserts validation fails:

| Mutation | Result |
|----------|--------|
| Baseline (unmutated) | PASS |
| A. Remove an ID (`apify`) | CAUGHT |
| B. Add an unexpected ID | CAUGHT |
| C. Duplicate an ID | CAUGHT |
| D. Alter documented Scenario 1 composition | CAUGHT |
| E. Alter documented Scenario 2 composition | CAUGHT |
| F. Fixture remove an ID (`apify`) | CAUGHT |
| G. Fixture add an unexpected ID | CAUGHT |
| H. Fixture duplicate an ID | CAUGHT |
| I. Reference remove an ID (in-memory; artifact immutable) | CAUGHT |

### 3.9 Cross-document checks (automated)
- Corrected figures **131,625 / 566,000 / 1,228,500** present across the coverage model, executive summary, strategy, and assumptions documents.
- **No unmarked stale figures** (96,000 / 96k / 1.7M / 0.096M) in any scenario deliverable; the only occurrences are explicitly labeled "superseded Round-3 figure".
- **1M / 5M / 10M** conclusion figures (3.42M / 17.1M / 34.2M) present and qualified (not "impossible").
- **Category C** exclusion from licensed production estimates stated; Scenario 2 licensed set contains no Category C source.

### 3.10 AI eligibility and NAV exclusion checks (automated)
- The economics document states NAV AI enrichment is **EXCLUDED**; AI token cost includes **USAJOBS + Sweden JobTech only**; NAV AI is labeled a **conditional future add-on**.
- Explicitly AI-cleared sources == `{usajobs, sweden_jobtech}`; **NAV is not** in the AI-cleared set.

### 3.11 Provenance validation (Round-7, automated)
The validator compares the **original independent reference register**, the **golden fixture**, and the **CSV under test** as three separate sets and asserts:
- Each set has exactly 49 IDs and 49 unique IDs.
- **Reference == golden fixture (exact)**; **reference == CSV under test (exact)**; **golden fixture == CSV under test (exact)**.
- **No missing IDs** and **no unexpected IDs** in either the fixture or the CSV relative to the reference.
- **No duplicate IDs** in the reference, the fixture, or the CSV.

The original reference is the Round-1 correction package's source inventory CSV, preserved immutably as `original-source-register-round1.csv` (SHA-256 `56751801f580052a276c8e467fbc1034ebb309b5365988a7d176d66ec9c7c63f`). It is byte-distinct from the CSV under test (29 cols / 36,399 B vs 35 cols / 42,276 B) and predates it. Full three-way comparison: **all PASS**.

## 4. Checks that remain manual / outside the validator

The following are **not** automated by the validator and are **not** claimed to be:

- **Legal classification correctness** (whether each source's terms genuinely grant the classified permission). This is research-based, drawn from cited provider sources, and is **not legal advice**.
- **Operational eligibility and production verification** (whether Meridian has actually registered, accepted terms, or collected listings). Recorded as `Not verified` in the CSV; no live crawl or real listing acquisition was performed.
- **Empirical volume measurement** (overlap and freshness rates are assumptions, not measured; legally cleared volume is unquantified).
- **Provider price accuracy** (cost figures are [V] list prices where cited and [A] modeled estimates otherwise; provider quotes are unquoted estimates).
- **Personal-data / GDPR / Norwegian Personal Data Act compliance** (not fully resolved; requires qualified legal review).

## 5. Document completeness

All required documents present: GLOBAL-SOURCE-STRATEGY, SOURCE-ACQUISITION-INVENTORY (md + csv), GLOBAL-COVERAGE-MODEL, FRESHNESS-AND-LIFECYCLE-STRATEGY, INFRASTRUCTURE-AND-ECONOMICS, LEGAL-AND-DATA-RIGHTS-REVIEW, GLOBAL-IMPLEMENTATION-ROADMAP, STRATEGY-EXECUTIVE-SUMMARY, SOURCE-BIBLIOGRAPHY, RESEARCH-METHODOLOGY, ARCHITECTURE-ASSESSMENT, ASSUMPTIONS-AND-LIMITATIONS, VALIDATION-EVIDENCE, CORRECTION-REPORT.

## 6. Read-only compliance

No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was modified. The original and Round-1 through Round-5 packages are **preserved untouched**.

## 7. Limitations of validation

- **Structural/validation ≠ legal/operational validation.**
- **No live crawl or real listing acquisition** was performed.
- **Legally cleared volume is unquantified** — no authoritative volume for USAJOBS, NAV or JobTech was found, and none was invented.
- **Operational eligibility and production verification are Not verified** for all sources.
- **Mission012 is NOT claimed complete or accepted.**
