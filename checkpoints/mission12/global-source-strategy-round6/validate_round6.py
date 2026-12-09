#!/usr/bin/env python3
"""Round-6 validator: independent scenario-composition validation for the
corrected Mission012 inventory.

Round-6 fixes the remaining tautological scenario-composition checks by comparing
the CSV under test and the documented scenario compositions against an INDEPENDENT
golden fixture (`golden_fixture.py`) that is maintained separately from the CSV.

The fixture is NOT constructed from the CSV being tested, so mutations of the CSV
(remove / add / duplicate an ID) or of the documented composition cause a mismatch
and fail validation.

All Round-5 checks are preserved: exact permission Counters, exact onboarding
Counters, 49 unique source IDs, scenario arithmetic, sensitivity labels, NAV AI
exclusion, stale-figure and cross-document checks, and Category C exclusion.
"""
import csv
import re
import sys
import os
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from golden_fixture import (ALL_SOURCE_IDS, SCENARIO_1_IDS, SCENARIO_2_IDS,
                            SCENARIO_3_IDS)

DOC_NAMES = [
    "GLOBAL-COVERAGE-MODEL.md",
    "STRATEGY-EXECUTIVE-SUMMARY.md",
    "GLOBAL-SOURCE-STRATEGY.md",
    "INFRASTRUCTURE-AND-ECONOMICS.md",
    "ASSUMPTIONS-AND-LIMITATIONS.md",
]

# Rounding tolerance: relative 0.5% or absolute 1,000, whichever is larger.
def tol(value):
    return max(0.005 * value, 1000.0)


def parse_documented_scenarios(text):
    """Extract the documented Scenario 1/2/3 source composition from the
    coverage model.

    Returns a dict {1: set, 2: set, 3: 'ALL49'}. Scenario 3 is documented as
    "all 49 inventoried sources" (no explicit ID list), so it is returned as the
    sentinel 'ALL49'.
    """
    scenarios = {}
    # Split into scenario sections by the '### Scenario N' headers.
    sections = re.split(r"### Scenario (\d)", text)
    # sections[0] is the preamble; then pairs (num, body).
    for i in range(1, len(sections) - 1, 2):
        num = int(sections[i])
        body = sections[i + 1]
        # Find the '**Source IDs**' row within this section.
        m = re.search(r"\*\*Source IDs\*\*\s*\|(.+)", body)
        if not m:
            continue
        row = m.group(1)
        if "all 49" in row.lower():
            scenarios[num] = "ALL49"
            continue
        ids = set(re.findall(r"`([^`]+)`", row))
        scenarios[num] = ids
    return scenarios


def run_validation(csv_path, docs_dir):
    ok = True
    lines = []

    def check(label, cond, detail=""):
        nonlocal ok
        status = "PASS" if cond else "FAIL"
        if not cond:
            ok = False
        lines.append(f"[{status}] {label}" + (f" — {detail}" if detail else ""))

    # ---------- Load CSV ----------
    rows = list(csv.DictReader(open(csv_path, newline="", encoding="utf-8")))
    hdr = list(rows[0].keys())

    lines.append("=== 1. Structural ===")
    check("49 populated source rows", len(rows) == 49, f"got {len(rows)}")
    check("35 inventory columns", len(hdr) == 35, f"got {len(hdr)}")
    populated = all(all((r[c] or "").strip() for c in hdr) for r in rows)
    check("all cells populated", populated)

    lines.append("\n=== 2. Status totals ===")
    st = Counter(r["status"] for r in rows)
    expected_status = {"VERIFIED COMMERCIAL ACCESS": 3, "AVAILABLE, APPROVAL REQUIRED": 6,
                       "PUBLIC ACCESS, RIGHTS UNCLEAR": 26, "RESTRICTED": 12, "UNVERIFIED": 2}
    check("status totals match", st == expected_status, str(dict(st)))

    lines.append("\n=== 3. Supply-category totals ===")
    sc = Counter(r["supply_category"] for r in rows)
    expected_sc = {"A — Legally cleared": 3, "B — Conditional supply": 18, "C — Technical potential": 28}
    check("supply categories match", sc == expected_sc, str(dict(sc)))

    lines.append("\n=== 4. Exact permission-distribution assertions ===")
    expected_perm = {
        "commercial_usage_verified":
            {"Yes": 3, "No — prohibited": 6, "Unclear": 28, "Conditional": 12},
        "structured_metadata_storage_verified":
            {"Yes": 3, "No — prohibited": 6, "Unclear": 37, "Conditional": 3},
        "full_description_storage_verified":
            {"Yes": 3, "No — prohibited": 8, "Unclear": 36, "Conditional": 2},
        "user_facing_display_verified":
            {"Yes": 5, "No — prohibited": 6, "Unclear": 33, "Conditional": 5},
        "user_facing_republication_verified":
            {"Yes": 4, "No — prohibited": 11, "Unclear": 28, "Conditional": 6},
        "third_party_redistribution_or_sublicensing_verified":
            {"Yes": 2, "No — prohibited": 17, "Unclear": 28, "Conditional": 2},
        "ai_processing_verified":
            {"Yes": 2, "No — prohibited": 7, "Unclear": 36, "Conditional": 4},
    }
    for f, expected in expected_perm.items():
        actual = Counter(r[f] for r in rows)
        check(f"{f} exact distribution", actual == Counter(expected),
              f"actual={dict(actual)} expected={expected}")

    lines.append("\n=== 5. Exact onboarding-distribution assertions ===")
    expected_onb = {
        "discretionary_approval_required": {"Yes": 20, "No": 27, "Unclear": 2},
        "terms_acceptance_required": {"Yes": 45, "No": 1, "Unclear": 3},
        "credentials_registration_required": {"Yes": 25, "No": 19, "Unclear": 5},
    }
    for f, expected in expected_onb.items():
        actual = Counter(r[f] for r in rows)
        check(f"{f} exact distribution", actual == Counter(expected),
              f"actual={dict(actual)} expected={expected}")

    lines.append("\n=== 6. NAV-specific permissions and onboarding fields ===")
    nav = next(r for r in rows if r["source_id"] == "norway_nav")
    check("NAV user_facing_republication = Yes", nav["user_facing_republication_verified"] == "Yes")
    check("NAV third_party_redistribution = Unclear",
          nav["third_party_redistribution_or_sublicensing_verified"] == "Unclear")
    check("NAV ai_processing = Conditional", nav["ai_processing_verified"] == "Conditional")
    check("NAV discretionary_approval = No", nav["discretionary_approval_required"] == "No")
    check("NAV terms_acceptance = Yes", nav["terms_acceptance_required"] == "Yes")
    check("NAV credentials_registration = Yes", nav["credentials_registration_required"] == "Yes")
    check("NAV operational_eligibility = Not verified", nav["operational_eligibility_verified"] == "Not verified")
    check("NAV production_verification = Not verified", nav["production_verification_verified"] == "Not verified")

    lines.append("\n=== 7. Source-identity validation (against independent fixture) ===")
    all_ids = [r["source_id"] for r in rows]
    non_empty = [s for s in all_ids if (s or "").strip()]
    unique_ids = set(non_empty)
    check("exactly 49 non-empty source_id values", len(non_empty) == 49, f"got {len(non_empty)}")
    check("exactly 49 unique source_id values", len(unique_ids) == 49, f"got {len(unique_ids)}")
    duplicates = [s for s, n in Counter(all_ids).items() if n > 1]
    check("no duplicated source_id", not duplicates, str(duplicates))
    # Independent comparison: CSV unique IDs vs the golden fixture.
    check("CSV unique IDs == independent golden fixture (49 IDs)",
          unique_ids == set(ALL_SOURCE_IDS),
          f"missing={sorted(set(ALL_SOURCE_IDS) - unique_ids)} "
          f"unexpected={sorted(unique_ids - set(ALL_SOURCE_IDS))}")
    check("golden fixture has exactly 49 IDs", len(ALL_SOURCE_IDS) == 49,
          f"got {len(ALL_SOURCE_IDS)}")

    # Category sets derived from the CSV (used only to classify composition, not
    # to define the expected composition).
    cat_a = {r["source_id"] for r in rows if r["supply_category"] == "A — Legally cleared"}
    cat_b = {r["source_id"] for r in rows if r["supply_category"] == "B — Conditional supply"}
    cat_c = {r["source_id"] for r in rows if r["supply_category"] == "C — Technical potential"}

    lines.append("\n=== 8. Documented scenario composition vs independent fixture ===")
    cov_text = open(os.path.join(docs_dir, "GLOBAL-COVERAGE-MODEL.md"), encoding="utf-8").read()
    documented = parse_documented_scenarios(cov_text)

    # Scenario 1: documented composition vs independent expected set.
    s1_doc = documented.get(1, set())
    check("Scenario 1 documented composition parsed", isinstance(s1_doc, set),
          f"got {s1_doc}")
    check("Scenario 1 documented == independent expected 3-source set",
          s1_doc == set(SCENARIO_1_IDS),
          f"documented={sorted(s1_doc)} expected={sorted(SCENARIO_1_IDS)}")
    check("Scenario 1 documented sources all Category A",
          s1_doc.issubset(cat_a), f"non-A={sorted(s1_doc - cat_a)}")

    # Scenario 2: documented composition vs independent expected 9-source set.
    s2_doc = documented.get(2, set())
    check("Scenario 2 documented composition parsed", isinstance(s2_doc, set),
          f"got {s2_doc}")
    check("Scenario 2 documented == independent expected 9-source set",
          s2_doc == set(SCENARIO_2_IDS),
          f"documented={sorted(s2_doc)} expected={sorted(SCENARIO_2_IDS)}")
    check("Scenario 2 contains exactly 9 sources", len(s2_doc) == 9, f"got {len(s2_doc)}")
    s2_a = s2_doc & set(SCENARIO_1_IDS)
    s2_b = s2_doc - set(SCENARIO_1_IDS)
    check("Scenario 2 Category A subset == the three Category A IDs",
          s2_a == set(SCENARIO_1_IDS), f"A-subset={sorted(s2_a)}")
    check("Scenario 2 Category B subset all in Category B",
          s2_b.issubset(cat_b), f"B-subset={sorted(s2_b)}")
    check("Scenario 2 contains no Category C ID", not (s2_doc & cat_c),
          f"overlap={sorted(s2_doc & cat_c)}")

    # Scenario 3: documented as "all 49"; CSV unique IDs vs golden fixture.
    s3_doc = documented.get(3, None)
    check("Scenario 3 documented as all 49 sources", s3_doc == "ALL49",
          f"got {s3_doc}")
    check("Scenario 3 CSV unique IDs == independent golden fixture (49 IDs)",
          unique_ids == set(SCENARIO_3_IDS),
          f"missing={sorted(set(SCENARIO_3_IDS) - unique_ids)} "
          f"unexpected={sorted(unique_ids - set(SCENARIO_3_IDS))}")
    check("Scenario 3 covers all 49 golden IDs (no missing)",
          set(SCENARIO_3_IDS).issubset(unique_ids),
          f"missing={sorted(set(SCENARIO_3_IDS) - unique_ids)}")
    check("Scenario 3 has no unexpected IDs",
          unique_ids.issubset(set(SCENARIO_3_IDS)),
          f"unexpected={sorted(unique_ids - set(SCENARIO_3_IDS))}")

    lines.append("\n=== 9. Scenario arithmetic (independently computed) ===")
    OVERLAP = 0.55
    FRESH = 0.65
    YIELD = (1 - OVERLAP) * FRESH
    lines.append(f"    inputs: overlap={OVERLAP}, freshness_retention={FRESH}, "
                 f"dedup multiplier (1-overlap)={1-OVERLAP:.2f}, central yield={YIELD:.4f}")
    scenarios = [
        ("Scenario 1 rights-cleared", 450000, 131625),
        ("Scenario 2 conditional/licensed", 1935000, 566000),
        ("Scenario 3 technical potential", 4200000, 1228500),
    ]
    for name, gross, expected in scenarios:
        computed = gross * (1 - OVERLAP) * FRESH
        diff = abs(computed - expected)
        check(f"{name}: {gross:,} × {1-OVERLAP} × {FRESH}",
              diff <= tol(computed),
              f"computed={computed:,.1f} expected={expected:,} diff={diff:,.1f} tolerance={tol(computed):,.0f}")

    lines.append("\n=== 10. 1M / 5M / 10M sensitivity (correctly labeled) ===")
    for target, label, expected_gross, display in [
            (1000000, "1M", 3418803, "3.42M"),
            (5000000, "5M", 17094016, "17.1M"),
            (10000000, "10M", 34188034, "34.2M")]:
        computed = target / YIELD
        check(f"{label} requires approximately {display} gross centrally",
              abs(computed - expected_gross) <= tol(expected_gross),
              f"computed={computed:,.0f}")

    # ---------- Cross-document checks ----------
    doc_text = {d: open(os.path.join(docs_dir, d), encoding="utf-8").read() for d in DOC_NAMES}

    lines.append("\n=== 11. Cross-document active-unique consistency ===")
    for needle in ["131,625", "566,000", "1,228,500"]:
        present = [d for d in DOC_NAMES if needle in doc_text[d]]
        check(f"'{needle}' present in docs", len(present) >= 3, f"in {present}")

    lines.append("\n=== 12. No stale figures (unless labeled superseded) ===")
    stale_patterns = [r"96,000", r"96k", r"1\.7M\b", r"1\.7 million", r"0\.096M"]
    for d in DOC_NAMES:
        txt = doc_text[d]
        found = []
        for pat in stale_patterns:
            for m in re.finditer(pat, txt):
                start = max(0, m.start() - 40)
                ctx = txt[start:m.end() + 10].lower()
                if "superseded" in ctx or "historical" in ctx or "round-3" in ctx or "round 3" in ctx:
                    continue
                found.append(pat)
        check(f"{d}: no unmarked stale figures", not found, str(found))

    lines.append("\n=== 13. NAV AI cost excluded from AI-cleared scenario ===")
    econ = doc_text["INFRASTRUCTURE-AND-ECONOMICS.md"]
    check("economics states NAV AI enrichment EXCLUDED", "EXCLUDED" in econ and "NAV" in econ)
    check("economics states AI token cost includes USAJOBS + Sweden only",
          "USAJOBS, Sweden JobTech" in econ and "NAV AI" in econ)
    check("economics labels NAV AI as conditional future add-on",
          "conditional" in econ.lower() and "NAV" in econ)
    ai_yes = [r["source_id"] for r in rows if r["ai_processing_verified"] == "Yes"]
    check("explicitly AI-cleared sources == {usajobs, sweden_jobtech}",
          set(ai_yes) == {"usajobs", "sweden_jobtech"}, str(ai_yes))
    check("NAV is NOT in the AI-cleared set", "norway_nav" not in ai_yes)

    lines.append("\n=== 14. 1M/5M/10M conclusion consistency ===")
    for needle in ["3.42M", "17.1M", "34.2M"]:
        present = [d for d in DOC_NAMES if needle in doc_text[d]]
        check(f"'{needle}' present in scenario docs", len(present) >= 2, f"in {present}")
    qualified = any("not demonstrated" in doc_text[d].lower() for d in DOC_NAMES)
    check("qualified conclusions present (not impossible)", qualified)

    lines.append("\n=== 15. Category C excluded from licensed production estimate ===")
    licensed_docs = [doc_text["GLOBAL-COVERAGE-MODEL.md"],
                     doc_text["STRATEGY-EXECUTIVE-SUMMARY.md"],
                     doc_text["INFRASTRUCTURE-AND-ECONOMICS.md"]]
    check("Category C exclusion stated",
          all(("Category C" in t and ("never included" in t or "excluded" in t.lower())) for t in licensed_docs))
    check("Scenario 2 licensed set contains no Category C source", not (set(SCENARIO_2_IDS) & cat_c))

    return ok, lines


def main():
    csv_path = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"
    docs_dir = "docs/mission12"
    # Optional CLI overrides for mutation testing.
    if "--csv" in sys.argv:
        csv_path = sys.argv[sys.argv.index("--csv") + 1]
    if "--docs-dir" in sys.argv:
        docs_dir = sys.argv[sys.argv.index("--docs-dir") + 1]
    ok, lines = run_validation(csv_path, docs_dir)
    for l in lines:
        print(l)
    print("\n=== RESULT ===")
    print("ALL CHECKS PASSED" if ok else "SOME CHECKS FAILED")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
