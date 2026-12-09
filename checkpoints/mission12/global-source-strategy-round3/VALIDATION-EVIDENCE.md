# Mission012 Global Source Strategy (Round-3) — Validation Evidence

**Research execution date:** 2026-12-06 (UTC). Validation is **local and deterministic** — no external services were called, and no application/runtime/migration state was touched.

## 1. Validation method

`checkpoints/mission12/global-source-strategy-round3/validate_round3.py` was executed against `SOURCE-ACQUISITION-INVENTORY.csv`. Full output is captured in `validation-output.txt`. **Result: ALL CHECKS PASSED.**

## 2. Structural validation

- **Header field count:** 35.
- **Data rows:** 49.
- **Rows with wrong field count:** NONE.
- **Superseded fields absent:** `redistribution_verified` and `written_approval_required` are **not** present (replaced by the Round-3 split fields).

## 3. Status and category totals

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | 3 |
| AVAILABLE, APPROVAL REQUIRED | 6 |
| PUBLIC ACCESS, RIGHTS UNCLEAR | 26 |
| RESTRICTED | 12 |
| UNVERIFIED | 2 |
| **Total** | **49** |

| Supply category | Count |
|-----------------|-------|
| A — Legally cleared | 3 |
| B — Conditional supply | 18 |
| C — Technical potential | 28 |

## 4. Permission-field totals (each sums to 49)

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| User-facing republication | 4 | 11 | 28 | 6 |
| Third-party redistribution / sublicensing | 2 | 17 | 28 | 2 |
| AI processing | 2 | 7 | 36 | 4 |

## 5. Onboarding-field totals (each sums to 49)

| Onboarding field | Yes | No | Unclear |
|---|---|---|---|
| Discretionary approval required | 20 | 27 | 2 |
| Terms acceptance required | 45 | 1 | 3 |
| Credentials / registration required | 25 | 19 | 5 |

**Operational fields:** `operational_eligibility_verified` = Not verified (49); `production_verification_verified` = Not verified (49).

## 6. NAV-specific field validation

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
| status | VERIFIED COMMERCIAL ACCESS | VERIFIED COMMERCIAL ACCESS |

## 7. Derived counts

- **4 sources** explicit user-facing republication: `usajobs`, `sweden_jobtech`, `norway_nav`, `finland_jmf`.
- **2 sources** explicit third-party redistribution: `usajobs`, `sweden_jobtech`.
- **2 sources** explicit AI-processing: `usajobs`, `sweden_jobtech` (**NAV is Conditional**).

## 8. Category totals

Job distribution API / aggregator **20**; ATS platform **13**; Regional job board **15**; Third-party scraping marketplace **1** = **49**.

## 9. Arithmetic re-check

```
active_unique = gross × (1 − overlap) × freshness_retention
Realistic conditional: 1,935,000 × 0.45 × 0.65 = 566,287 ≈ 566k
```

Required gross (central yield 0.2925): **1M → ~3.42M; 5M → ~17.1M; 10M → ~34.2M.**

## 10. Consistency scan (across the package)

- Status totals (3/6/26/12/2 = 49) identical across CSV, inventory guide, executive summary, strategy document.
- Supply categories (A=3, B=18, C=28) identical across CSV, inventory guide, legal review, executive summary.
- Permission totals identical across CSV, inventory guide, executive summary.
- Onboarding totals (20/45/25) identical across CSV, inventory guide, executive summary.
- Scenario composition identical across coverage model, economics, executive summary:
  - Conservative = Category A (3 sources).
  - Realistic = Category A + licensed B (9 sources).
  - Aggressive = all 49 (technical potential only).
- **No stale claim that all three Category A sources are AI-cleared** — NAV AI is Conditional.
- **No generic claim of unrestricted NAV redistribution** — NAV third-party sublicensing is Unclear.
- 1M/5M/10M language is qualified (not "impossible"); 1M not called reachable.

## 11. Document completeness

All required documents present: GLOBAL-SOURCE-STRATEGY, SOURCE-ACQUISITION-INVENTORY (md + csv), GLOBAL-COVERAGE-MODEL, FRESHNESS-AND-LIFECYCLE-STRATEGY, INFRASTRUCTURE-AND-ECONOMICS, LEGAL-AND-DATA-RIGHTS-REVIEW, GLOBAL-IMPLEMENTATION-ROADMAP, STRATEGY-EXECUTIVE-SUMMARY, SOURCE-BIBLIOGRAPHY, RESEARCH-METHODOLOGY, ARCHITECTURE-ASSESSMENT, ASSUMPTIONS-AND-LIMITATIONS, VALIDATION-EVIDENCE, plus CORRECTION-REPORT.

## 12. Read-only compliance

No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was modified. The original, Round-1 and Round-2 packages are **preserved untouched**.

## 13. Limitations of validation

- **Structural validation ≠ legal/operational validation.**
- **No live crawl or real listing acquisition** was performed.
- **Legally cleared volume is unquantified** — no authoritative volume for USAJOBS, NAV or JobTech was found, and none was invented.
- **Operational eligibility and production verification are Not verified** for all sources.
- **Mission012 is NOT claimed complete or accepted.**
