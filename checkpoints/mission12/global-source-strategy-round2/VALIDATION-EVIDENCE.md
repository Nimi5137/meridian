# Mission012 Global Source Strategy (Round-2) — Validation Evidence

**Research execution date:** 2026-12-06 (UTC). Validation is **local and deterministic** — no external services were called, and no application/runtime/migration state was touched.

## 1. CSV structural validation

`SOURCE-ACQUISITION-INVENTORY.csv` validated with Python `csv`:

- **Header field count:** 30 (29 Round-1 columns + new `supply_category`).
- **Data rows:** 49.
- **Rows with wrong field count:** NONE.
- **Status field:** every row is one of the five allowed values.
- **`supply_category`:** every row is one of the three allowed values (A / B / C).

## 2. Corrected status and category totals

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
| **Total** | **49** |

## 3. Corrected permission totals (recomputed from the CSV)

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| Redistribution | 3 | 10 | 32 | 4 |
| AI processing | 2 | 7 | 36 | 4 |

**Derived:** written approval required **19**; API access verified **35**.

## 4. Redistribution breakdown

| Redistribution permission | Count |
|--------------------------|-------|
| Verified (`Yes`) | 3 |
| Explicitly prohibited (`No — prohibited`) | 10 |
| Conditional | 4 |
| Unclear | 32 |
| **Total** | **49** |

## 5. Category totals (reconciled)

| Category | Count |
|----------|-------|
| Job distribution API / aggregator | 20 |
| ATS platform | 13 |
| Regional job board | 15 |
| Third-party scraping marketplace | 1 |
| **Total** | **49** |

## 6. NAV correction validation

- The CSV's NAV row no longer claims MIT for the job data. It states **contractual API terms** and lists the authoritative terms URL (`https://arbeidsplassen.nav.no/vilkar-api`).
- NAV permission fields: commercial `Yes`, metadata storage `Yes`, full-description storage `Yes`, display `Yes`, redistribution `Yes`, AI processing `Conditional`.
- NAV `written_approval_required` = `Yes` (registration + written acceptance of terms for a private token).
- NAV remains **VERIFIED COMMERCIAL ACCESS / Category A**.

## 7. Arithmetic re-check

```
active_unique = gross × (1 − overlap) × freshness_retention
Realistic technical: 1,935,000 × 0.45 × 0.65 = 566,287 ≈ 566k
```

- The prior ~640k figure is **not** supported by its own inputs (1.8M × 0.45 × 0.65 = ~527k).
- Required gross (central yield 0.2925): **1M → ~3.42M; 5M → ~17.1M; 10M → ~34.2M.**

## 8. Consistency scan (across the package)

- Source-status counts (3/6/26/12/2 = 49) are **identical** across the CSV, inventory guide, executive summary, and strategy document.
- Supply categories (A=3, B=18, C=28) are **identical** across the CSV, inventory guide, legal review, and executive summary.
- Permission totals are **identical** across the CSV, inventory guide, and executive summary.
- Redistribution breakdown (3/10/4/32) is **identical** across the inventory guide, legal review, and executive summary.
- Scenario definitions (technical ~96k / ~566k / ~1.7M; legally cleared unquantified) are **identical** across the coverage model, economics, and executive summary.
- Cost totals (one-time and recurring) are **identical** across economics and executive summary.
- No unsupported commercial-access claims; no contradictory 1M/5M/10M conclusions.

## 9. Document completeness

All required documents present: GLOBAL-SOURCE-STRATEGY, SOURCE-ACQUISITION-INVENTORY (md + csv), GLOBAL-COVERAGE-MODEL, FRESHNESS-AND-LIFECYCLE-STRATEGY, INFRASTRUCTURE-AND-ECONOMICS, LEGAL-AND-DATA-RIGHTS-REVIEW, GLOBAL-IMPLEMENTATION-ROADMAP, STRATEGY-EXECUTIVE-SUMMARY, plus SOURCE-BIBLIOGRAPHY, RESEARCH-METHODOLOGY, ARCHITECTURE-ASSESSMENT, ASSUMPTIONS-AND-LIMITATIONS, VALIDATION-EVIDENCE.

## 10. Read-only compliance

No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was modified. Research and planning artifacts only. The original `checkpoints/mission12/global-source-strategy/` package and the Round-1 package are **preserved untouched**.

## 11. Limitations of validation

- **Structural validation ≠ legal/operational validation.** Classifications reflect research, not provider-approved contracts.
- **No live crawl or real listing acquisition** was performed (consistent with the read-only constraint).
- **Legally cleared volume is unquantified** — no authoritative volume for USAJOBS, NAV or JobTech was found, and none was invented.
- **Mission012 is NOT claimed complete or accepted.**
