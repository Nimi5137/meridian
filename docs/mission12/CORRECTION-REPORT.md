# Mission012 — Round-7 Correction Report

**Research execution date:** 2026-12-06 (UTC). **READ-ONLY validator/documentation correction.** This report documents the Round-7 change: independent demonstration of the golden fixture's provenance.

## Summary

Round 6 corrected the validator's scenario-composition logic, but the independence of `golden_fixture.py` remained unproven. Round 7 locates an **independently preserved original reference register** for the 49 source IDs, preserves it immutably, and validates the fixture and the CSV against it as three separate sets. All Round-6 checks and all research classifications are preserved unchanged.

## Issues and resolutions

### Issue 1 — Fixture independence not demonstrated
- **Round-6 state:** the golden fixture was asserted to be "independent," but no independent original reference was compared against it.
- **Resolution:** identified the **Round-1 correction package's source inventory CSV** as the earliest independently preserved authoritative list of the 49 source IDs. It is preserved immutably in the Round-7 package as `original-source-register-round1.csv` (SHA-256 `56751801f580052a276c8e467fbc1034ebb309b5365988a7d176d66ec9c7c63f`, 29 columns, 36,399 B, dated 2026-12-06 16:48).

### Issue 2 — Three-way comparison
- **Resolution:** `validate_round7.py` compares the **original reference, the golden fixture, and the CSV under test** as three separate sets and asserts exact equality, 49 unique IDs, no missing, no unexpected, and no duplicates. All checks PASS.

### Issue 3 — Fixture mutation coverage
- **Resolution:** `mutation_tests_round7.py` preserves the five Round-6 mutations and adds fixture mutations (remove / add / duplicate an ID in the fixture) plus an in-memory reference mutation. Each mutation causes the provenance comparison to FAIL; the baseline PASSES. **ALL MUTATIONS CAUGHT.**

### Issue 4 — Reference immutability
- **Resolution:** the original reference artifact is never written. Reference-mutation testing is done in-memory only; the preserved `original-source-register-round1.csv` remains byte-identical (SHA-256 `56751801…c7c63f`).

### Issue 5 — Preservation of all prior checks
All Round-6 checks are retained unchanged: exact permission/onboarding Counters, 49-ID comparison, Scenario 1/2 documented-composition parsing, Scenario 3 all-49, all five Round-6 mutation tests, scenario arithmetic, sensitivity labels, NAV AI exclusion, AI-eligible source checks, stale-figure and cross-document checks, and Category C exclusion. No check or tolerance was weakened.

## What original reference was found and how it was verified

**Found:** the Round-1 correction package's `SOURCE-ACQUISITION-INVENTORY.csv` — the earliest independently preserved artifact containing all 49 source IDs.

**Verification:**
1. **Provenance:** present in the Round-1 package directory, the Round-1 ZIP (`mission12-global-source-strategy-round1.zip`, entry dated 2026-12-06 16:48), and the Round-1 `FILE-MANIFEST.sha256` (matching SHA-256).
2. **Independence:** byte-distinct from the CSV under test (29 cols / 36,399 B / `56751801…` vs 35 cols / 42,276 B / `a0143f8c…`); predates the current CSV.
3. **Earliest 49-ID register:** the original pre-correction CSV has only 47 IDs; `JOB_SOURCE_RESEARCH.md` and the original inventory `.md` are not 49-ID registers; a co-occurrence search for the 49-ID markers returned only the current CSV and the Round-1 CSV.
4. **Three-way equality:** reference == golden fixture == CSV under test, with no missing, unexpected, or duplicate IDs.

## Validation

- `validate_round7.py` → **ALL CHECKS PASSED (exit code 0)**.
- `mutation_tests_round7.py` → **ALL MUTATIONS CAUGHT (exit code 0)**.
- Output captured in `validation-output.txt` and `mutation-output.txt`.

## What was NOT changed

- **Source CSV** (`SOURCE-ACQUISITION-INVENTORY.csv`): byte-identical to Round 5, SHA-256 `a0143f8cfb6322279ad7471afed2bb27d6c6fe6a1634c55df08aeb383a13d62e`.
- **Source classifications, permissions, onboarding requirements, scenario assumptions, arithmetic, costs, AI eligibility**: unchanged.
- **Round-1 through Round-6 packages**: preserved untouched.

## Read-only compliance

No application source, tests, dependencies, migrations, hosted Supabase, credentials, billing, or deployment was modified. The original and Round-1 through Round-6 packages are preserved untouched.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
