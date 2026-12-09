# Mission012 — Round-5 Correction Report

**Research execution date:** 2026-12-06 (UTC). **READ-ONLY validator/documentation correction.** This report documents the Round-5 changes to the validator and validation evidence.

## Summary

Round 5 strengthens the Round-4 validation evidence so it genuinely supports its claims: exact Counter assertions replace totals-only checks, source-identity and scenario-composition validation is repaired (removing a tautology), arithmetic output labels are corrected, and the validation evidence now distinguishes automated checks from manual/outside-validator checks. The Round-4 source inventory, legal classifications, scenario assumptions, arithmetic, AI-eligibility treatment, cost figures and research findings are **unchanged**.

## Issues and resolutions

### Issue 1 — Permission checks only verified totals, not distributions
- **Round-4:** each permission field was checked only for "sums to 49".
- **Resolution:** the validator now compares the **actual Counter** with the **complete expected Counter** for all seven permission fields. A changed distribution fails even if all 49 cells remain populated.
- All seven exact distributions pass: commercial (3/6/28/12); metadata storage (3/6/37/3); full-description (3/8/36/2); display (5/6/33/5); republication (4/11/28/6); third-party redistribution (2/17/28/2); AI (2/7/36/4).

### Issue 2 — Onboarding checks only verified totals
- **Round-4:** each onboarding field was checked only for "sums to 49".
- **Resolution:** exact Counter comparison for all three onboarding fields. All pass: discretionary approval (20/27/2); terms acceptance (45/1/3); credentials (25/19/5).

### Issue 3 — Source-identity and scenario-composition validation weak / tautological
- **Round-4:** did not assert uniqueness or non-emptiness of `source_id`; Scenario 3 was compared against a set built from the same CSV rows in the same expression (tautological).
- **Resolution:**
  - Assert exactly **49 non-empty** and **49 unique** `source_id` values; fail on any duplicate.
  - Scenario 1 asserted equal to exactly the three Category A IDs.
  - Scenario 2 asserted equal to Scenario 1 plus exactly the six documented Category B IDs.
  - Scenario 2 asserted to contain no Category C ID.
  - Scenario 3 asserted equal to the **independently validated** set of all 49 unique source IDs (tautology removed).

### Issue 4 — Malformed sensitivity labels
- **Round-4:** the 1M/5M/10M output used integer division producing `1000M`, `5000M`, `10000M`.
- **Resolution:** the validator now prints correctly labeled output: **1M requires approximately 3.42M gross centrally; 5M requires approximately 17.1M gross centrally; 10M requires approximately 34.2M gross centrally.**

### Issue 5 — Validation evidence overstated / not aligned with actual checks
- **Round-4:** VALIDATION-EVIDENCE.md described checks at a level that did not precisely match the validator.
- **Resolution:** VALIDATION-EVIDENCE.md now explicitly distinguishes: exact permission-distribution assertions; exact onboarding-distribution assertions; unique source-ID and scenario-composition assertions; independent arithmetic calculations; cross-document checks; and a separate section for checks that remain **manual or outside the validator** (legal classification, operational eligibility, empirical volume, price accuracy, data-protection compliance). No check is claimed automated unless the validator implements it.

## Validation

`validate_round5.py` executed — **ALL CHECKS PASSED (exit code 0)**:
- All seven exact permission Counters pass.
- All three exact onboarding Counters pass.
- 49 unique, non-empty source IDs pass; no duplicates.
- All three scenario source sets pass.
- All three arithmetic calculations pass.
- AI eligibility and NAV exclusion checks pass.
- No stale unmarked scenario figures.
- All other structural, status/category, NAV-field, cross-document, 1M/5M/10M and Category-C checks pass.

Output in `validation-output.txt`.

## What was NOT changed

- **Source CSV** (`SOURCE-ACQUISITION-INVENTORY.csv`): unchanged (49 rows × 35 columns).
- **Source classifications** (status, supply category, permissions, onboarding): unchanged.
- **Scenario assumptions** (overlap 0.55, freshness 0.65, yield 0.2925): unchanged.
- **Arithmetic** (131,625 / 565,987.5 ≈ 566,000 / 1,228,500): unchanged.
- **AI-eligibility treatment and NAV AI cost exclusion**: unchanged.
- **Cost figures and research findings**: unchanged.

## Read-only compliance

No application source, tests, dependencies, migrations, hosted Supabase, credentials, billing, or deployment was modified. Round-1 through Round-4 packages preserved untouched.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
