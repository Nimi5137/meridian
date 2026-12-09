# Mission012 — Round-4 Correction Report

**Research execution date:** 2026-12-06 (UTC). **READ-ONLY documentation/validation correction.** This report lists each issue identified in the Round-3 review and its resolution.

## Summary

Round 4 reconciled all scenario arithmetic, separated legal republication supply from full AI-enrichment eligibility, recalculated 1M/5M/10M sensitivity, strengthened the automated validator (which now independently computes every scenario output), and reconciled the Dropbox delivery record. All 49 source records and prior packages are preserved.

## Issues and resolutions

### Issue 1 — Scenario arithmetic was incorrect
- **Round-3:** Scenario 1 stated "~0.096M" (wrong); Scenario 2 stated "566,287" (wrong); Scenario 3 stated "1.7M" (wrong).
- **Resolution:** All three scenarios recalculated with the central assumptions **overlap = 0.55** (deduplication multiplier **1 − 0.55 = 0.45**) and **freshness_retention = 0.65** (yield **0.2925**):
  - **Scenario 1:** 450,000 × 0.45 × 0.65 = **131,625**
  - **Scenario 2:** 1,935,000 × 0.45 × 0.65 = **565,987.5 ≈ 566,000**
  - **Scenario 3:** 4,200,000 × 0.45 × 0.65 = **1,228,500**
- **Approach decision:** all three scenarios use the **same central overlap (0.55) and freshness (0.65)** assumptions. Every scenario explicitly states its overlap, freshness, yield, formula and output.
- **Files:** coverage model, executive summary, strategy, economics, assumptions, validation evidence.

### Issue 2 — Overlap labeling was ambiguous
- **Round-3:** the assumption was labeled "Overlap (0.55)" in one place and "0.45" in the calculations, without reconciling the two against the formula `gross × (1 − overlap) × freshness`.
- **Resolution:** the labeling is made self-consistent and explicit: **overlap (duplicate fraction) = 0.55; deduplication multiplier (1 − overlap) = 0.45; freshness_retention = 0.65; central yield = 0.2925.** A terminology note is included in the coverage model.

### Issue 3 — Legal republication conflated with full AI-enrichment eligibility
- **Round-3:** the conservative (Category A) scenario implied the three sources were cleared for the complete acquire → store → AI-enrich → display workflow.
- **Resolution:** AI-eligible supply is separated into three buckets:
  - **Rights-cleared republication supply:** USAJOBS, Sweden JobTech, NAV (3) — NAV's AI restriction visible.
  - **Explicitly AI-cleared supply:** USAJOBS, Sweden JobTech (2) — AI enrichment included, pending onboarding + production verification.
  - **Conditional AI supply:** NAV (1) — excluded from AI enrichment until scope confirmed.
- **Files:** coverage model, executive summary, strategy, economics, assumptions.

### Issue 4 — NAV AI enrichment silently included in cost scenarios
- **Round-3:** AI token cost treatment did not explicitly exclude NAV.
- **Resolution:** AI token cost includes **only the explicitly AI-cleared sources (USAJOBS, Sweden JobTech)**. **NAV AI enrichment is excluded** from all baseline one-time and recurring cost figures. A separate **conditional future scenario** shows NAV AI use, labeled conditional and gated on NAV confirming its AI-processing scope. No source whose AI permission is `Conditional`, `Unclear` or prohibited is silently AI-enriched. The source-rights classification was **not** changed to make the cost model easier.
- **Files:** economics, executive summary, coverage model.

### Issue 5 — Scenario definitions and 1M/5M/10M sensitivity not reconciled
- **Round-3:** 1M sensitivity range stated as "~2.2M–5.2M"; additional-supply as "+0.44M / +1.5M".
- **Resolution:** recalculated with the confirmed central yield 0.2925:
  - **1M** requires **~3.42M gross central** (**~2.86M–4.55M** sensitivity range: 0.50×0.70=0.35 → 2.86M; 0.40×0.55=0.22 → 4.55M).
  - **5M ≈ 17.1M gross; 10M ≈ 34.2M gross.**
  - **Additional supply to reach 1M from the conditional scenario: +434,012.5 active-unique (≈ +1.48M gross).**
  - Conclusions kept qualified: 1M not demonstrated; 5M/10M no credible evidenced supply path; **not claimed impossible**.
- **Files:** coverage model, executive summary, strategy, assumptions.

### Issue 6 — Validator did not independently verify arithmetic
- **Round-3:** validator checked structure/totals/NAV fields but not scenario arithmetic.
- **Resolution:** new `validate_round4.py` **independently computes** every scenario's active-unique output from its stated gross, overlap and freshness inputs and fails on any mismatch beyond a stated tolerance (relative 0.5% or absolute 1,000). It also checks exact scenario source composition, cross-document figure consistency, absence of unmarked stale figures, NAV AI cost exclusion, 1M/5M/10M conclusion consistency, and Category C exclusion from licensed estimates.
- **Files:** validator + validation output.

### Issue 7 — Dropbox delivery record not reconciled
- **Round-3:** folder contained 18 items but `validate_round3.py` and `validation-output.txt` were missing as standalone files (rate-limited).
- **Resolution:** inspected the actual local package, ZIP, and Dropbox folder. Reported precisely (see final report). The **complete ZIP is the primary evidence package** and contains the validator and its output.
- **Files:** final report.

## Validation

`validate_round4.py` executed — **ALL CHECKS PASSED** (structural 49×35; status/category totals; every permission + onboarding field; NAV-specific fields; exact scenario source composition; independent arithmetic for all three scenarios; 1M/5M/10M sensitivity; cross-document figure consistency; no unmarked stale figures; NAV AI cost exclusion; 1M/5M/10M conclusion consistency; Category C exclusion). Output in `validation-output.txt`.

## Read-only compliance

No application source, tests, dependencies, migrations, hosted Supabase, credentials, billing, or deployment was modified. Original, Round-1, Round-2 and Round-3 packages preserved untouched.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
