# Mission012 — Round-6 Correction Report

**Research execution date:** 2026-12-06 (UTC). **READ-ONLY validator/documentation correction.** This report documents the Round-6 changes to the validator.

## Summary

Round 6 fixes the remaining tautological scenario-composition checks in the Round-5 validator by introducing an **independent golden fixture** (`golden_fixture.py`) and comparing both the CSV under test and the documented scenario compositions against it. Mutation tests confirm the validator catches removed, added, and duplicated IDs, as well as altered documented compositions. All Round-5 research, legal classifications, CSV contents, arithmetic, costs, and AI-eligibility decisions are preserved unchanged.

## Issues and resolutions

### Issue 1 — Scenario 3 tautology
- **Round-5 defect:** `S3_expected = unique_ids` followed by `S3_expected == unique_ids` compared a set with itself and could not detect an incorrect inventory.
- **Resolution:** introduced an **independent golden fixture** (`golden_fixture.py`) containing the explicit, hand-maintained set of all 49 source IDs. The validator now compares the CSV's validated unique IDs against that independent reference, asserting exactly 49 IDs in both sets, no missing IDs, and no unexpected IDs. Scenario 3's documented composition ("all 49") is also asserted.

### Issue 2 — Scenario 2 tautology
- **Round-5 defect:** `S2_expected == S1_expected | {the same six hard-coded IDs}` was tautological.
- **Resolution:** the validator now **reads the actual documented Scenario 2 composition** from `GLOBAL-COVERAGE-MODEL.md` and compares it against the **independent expected nine-source set** from the golden fixture. It verifies the three Category A and six specified Category B sources, and that there are no additional or Category C sources.

### Issue 3 — Scenario 1 documented composition
- **Round-5:** validated only a hard-coded set against the CSV's Category A classification.
- **Resolution:** the validator now **reads the documented Scenario 1 composition** from the coverage model and compares it against the independent expected three-source set, and verifies all documented sources are Category A.

### Issue 4 — Independent fixtures not auditable / no mutation coverage
- **Resolution:** the expected IDs live in a clearly named fixture (`golden_fixture.py`) with a documented origin (established in Round 1, re-verified through Round 5, maintained independently of the CSV under test). `mutation_tests.py` applies deliberate mutations and confirms each causes validation failure:
  - **Remove an ID** (`apify`) → CAUGHT.
  - **Add an unexpected ID** → CAUGHT.
  - **Duplicate an ID** → CAUGHT.
  - **Alter documented Scenario 1 composition** → CAUGHT.
  - **Alter documented Scenario 2 composition** → CAUGHT.
  - Baseline (unmutated) → PASS.

### Issue 5 — Preservation of Round-5 checks
All Round-5 passing checks are retained: exact permission Counters, exact onboarding Counters, 49 non-empty unique source IDs, all three scenario calculations, sensitivity labels, NAV AI exclusion, AI-eligible source checks, stale-figure and cross-document checks, and Category C exclusion. No check or tolerance was weakened.

## Validation

- `validate_round6.py` → **ALL CHECKS PASSED (exit code 0)**.
- `mutation_tests.py` → **ALL MUTATIONS CAUGHT (exit code 0)**.
- Output captured in `validation-output.txt` and `mutation-output.txt`.

## What was NOT changed

- **Source CSV** (`SOURCE-ACQUISITION-INVENTORY.csv`): byte-identical to Round 5.
- **Source classifications** (status, supply category, permissions, onboarding): unchanged.
- **Scenario assumptions** (overlap 0.55, dedup multiplier 0.45, freshness 0.65, yield 0.2925): unchanged.
- **Arithmetic** (131,625 / 565,987.5 ≈ 566,000 / 1,228,500): unchanged.
- **AI-eligibility treatment and NAV AI cost exclusion**: unchanged.
- **Cost figures and research findings**: unchanged.

## Read-only compliance

No application source, tests, dependencies, migrations, hosted Supabase, credentials, billing, or deployment was modified. Round-1 through Round-5 packages preserved untouched.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
