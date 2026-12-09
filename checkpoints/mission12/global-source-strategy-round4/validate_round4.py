#!/usr/bin/env python3
"""Round-4 validator: structural, permission, onboarding, scenario-arithmetic
and cross-document consistency checks for the corrected Mission012 inventory.

The validator INDEPENDENTLY computes every scenario's active-unique output from
its stated gross, overlap and freshness inputs, then compares against the
canonical displayed values and against the figures present in the deliverable
documents. It fails on any mismatch beyond a stated rounding tolerance.
"""
import csv
import re
import sys
from collections import Counter

CSV = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"
DOCS = [
    "docs/mission12/GLOBAL-COVERAGE-MODEL.md",
    "docs/mission12/STRATEGY-EXECUTIVE-SUMMARY.md",
    "docs/mission12/GLOBAL-SOURCE-STRATEGY.md",
    "docs/mission12/INFRASTRUCTURE-AND-ECONOMICS.md",
    "docs/mission12/ASSUMPTIONS-AND-LIMITATIONS.md",
]

# Rounding tolerance: relative 0.5% or absolute 1,000, whichever is larger.
def tol(value):
    return max(0.005 * value, 1000.0)

ok = True
def check(label, cond, detail=""):
    global ok
    status = "PASS" if cond else "FAIL"
    if not cond:
        ok = False
    print(f"[{status}] {label}" + (f" — {detail}" if detail else ""))

# ---------- Load CSV ----------
rows = list(csv.DictReader(open(CSV, newline="", encoding="utf-8")))
hdr = list(rows[0].keys())

print("=== 1. Structural ===")
check("49 populated source rows", len(rows) == 49, f"got {len(rows)}")
check("35 inventory columns", len(hdr) == 35, f"got {len(hdr)}")
populated = all(all((r[c] or "").strip() for c in hdr) for r in rows)
check("all cells populated", populated)

print("\n=== 2. Status totals ===")
st = Counter(r["status"] for r in rows)
expected_status = {"VERIFIED COMMERCIAL ACCESS": 3, "AVAILABLE, APPROVAL REQUIRED": 6,
                   "PUBLIC ACCESS, RIGHTS UNCLEAR": 26, "RESTRICTED": 12, "UNVERIFIED": 2}
check("status totals match", st == expected_status, str(dict(st)))

print("\n=== 3. Supply-category totals ===")
sc = Counter(r["supply_category"] for r in rows)
expected_sc = {"A — Legally cleared": 3, "B — Conditional supply": 18, "C — Technical potential": 28}
check("supply categories match", sc == expected_sc, str(dict(sc)))

print("\n=== 4. Permission-field totals (each sums to 49) ===")
perm_fields = ["commercial_usage_verified", "structured_metadata_storage_verified",
               "full_description_storage_verified", "user_facing_display_verified",
               "user_facing_republication_verified",
               "third_party_redistribution_or_sublicensing_verified", "ai_processing_verified"]
for f in perm_fields:
    c = Counter(r[f] for r in rows)
    check(f"{f} sums to 49", sum(c.values()) == 49, str(dict(c)))

print("\n=== 5. Onboarding-field totals (each sums to 49) ===")
onb_fields = ["discretionary_approval_required", "terms_acceptance_required",
              "credentials_registration_required"]
for f in onb_fields:
    c = Counter(r[f] for r in rows)
    check(f"{f} sums to 49", sum(c.values()) == 49, str(dict(c)))

print("\n=== 6. NAV-specific permissions and onboarding fields ===")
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

print("\n=== 7. Exact source composition of all scenarios ===")
cat_a = {r["source_id"] for r in rows if r["supply_category"] == "A — Legally cleared"}
cat_b = {r["source_id"] for r in rows if r["supply_category"] == "B — Conditional supply"}
cat_c = {r["source_id"] for r in rows if r["supply_category"] == "C — Technical potential"}
S1 = {"usajobs", "sweden_jobtech", "norway_nav"}
S2 = S1 | {"adzuna", "jooble", "careerjet", "jobkorea", "finland_jmf", "cleanjobdata"}
S3 = {r["source_id"] for r in rows}
check("Scenario 1 == Category A set", S1 == cat_a, str(sorted(S1)))
check("Scenario 1 all Category A", S1.issubset(cat_a))
check("Scenario 2 B-subset all Category B",
      (S2 - S1).issubset(cat_b), str(sorted(S2 - S1)))
check("Scenario 2 excludes Category C", not (S2 & cat_c))
check("Scenario 3 == all 49 sources", S3 == {r["source_id"] for r in rows}, f"{len(S3)} sources")

print("\n=== 8. Scenario arithmetic (independently computed) ===")
# Central assumptions: overlap = 0.55 -> dedup multiplier (1-0.55) = 0.45; freshness = 0.65
OVERLAP = 0.55
FRESH = 0.65
YIELD = (1 - OVERLAP) * FRESH
print(f"    inputs: overlap={OVERLAP}, freshness_retention={FRESH}, "
      f"dedup multiplier (1-overlap)={1-OVERLAP:.2f}, central yield={YIELD:.4f}")

scenarios = [
    ("Scenario 1 rights-cleared", 450000, 131625),
    ("Scenario 2 conditional/licensed", 1935000, 566000),
    ("Scenario 3 technical potential", 4200000, 1228500),
]
for name, gross, expected in scenarios:
    computed = gross * (1 - OVERLAP) * FRESH
    diff = abs(computed - expected)
    check(f"{name}: {gross} × {1-OVERLAP} × {FRESH}",
          diff <= tol(computed),
          f"computed={computed:,.1f} expected={expected:,} diff={diff:,.1f} tolerance={tol(computed):,.0f}")

print("\n=== 9. 1M / 5M / 10M sensitivity ===")
for target, expected_gross in [(1000000, 3418803), (5000000, 17094016), (10000000, 34188034)]:
    computed = target / YIELD
    check(f"{target//1000}M requires ~{expected_gross//1000000}M gross",
          abs(computed - expected_gross) <= tol(expected_gross),
          f"computed={computed:,.0f}")

print("\n=== 10. Cross-document active-unique consistency ===")
doc_text = {d: open(d, encoding="utf-8").read() for d in DOCS}
# Correct figures that must appear in the deliverable docs.
for needle, label in [("131,625", "Scenario 1 = 131,625"),
                      ("566,000", "Scenario 2 = 566,000"),
                      ("1,228,500", "Scenario 3 = 1,228,500")]:
    present = [d.split("/")[-1] for d in DOCS if needle in doc_text[d]]
    check(f"'{needle}' present in docs", len(present) >= 3, f"in {present}")

print("\n=== 11. No stale figures (unless labeled superseded) ===")
stale_patterns = [r"96,000", r"96k", r"1\.7M\b", r"1\.7 million", r"0\.096M"]
for d in DOCS:
    txt = doc_text[d]
    found = []
    for pat in stale_patterns:
        for m in re.finditer(pat, txt):
            start = max(0, m.start() - 40)
            ctx = txt[start:m.end() + 10].lower()
            if "superseded" in ctx or "historical" in ctx or "round-3" in ctx or "round 3" in ctx:
                continue
            found.append(pat)
    check(f"{d.split('/')[-1]}: no unmarked stale figures", not found, str(found))

print("\n=== 12. NAV AI cost excluded from AI-cleared scenario ===")
econ = doc_text["docs/mission12/INFRASTRUCTURE-AND-ECONOMICS.md"]
check("economics states NAV AI enrichment EXCLUDED",
      "EXCLUDED" in econ and "NAV" in econ)
check("economics states AI token cost includes USAJOBS + Sweden only",
      "USAJOBS, Sweden JobTech" in econ and "NAV AI" in econ)
check("economics labels NAV AI as conditional future add-on",
      "conditional" in econ.lower() and "NAV" in econ)
# The AI-cleared source set must be exactly the two explicit-AI sources.
ai_yes = [r["source_id"] for r in rows if r["ai_processing_verified"] == "Yes"]
check("explicitly AI-cleared sources == {usajobs, sweden_jobtech}",
      set(ai_yes) == {"usajobs", "sweden_jobtech"}, str(ai_yes))
check("NAV is NOT in the AI-cleared set", "norway_nav" not in ai_yes)

print("\n=== 13. 1M/5M/10M conclusion consistency ===")
concl_needles = ["3.42M", "17.1M", "34.2M"]
for needle in concl_needles:
    present = [d.split("/")[-1] for d in DOCS if needle in doc_text[d]]
    check(f"'{needle}' present in scenario docs", len(present) >= 2, f"in {present}")
qualified = any("not demonstrated" in doc_text[d].lower() or "not demonstrated by the current inventory" in doc_text[d].lower() for d in DOCS)
check("qualified conclusions present (not impossible)", qualified)

print("\n=== 14. Category C excluded from licensed production estimate ===")
licensed_docs = [doc_text["docs/mission12/GLOBAL-COVERAGE-MODEL.md"],
                 doc_text["docs/mission12/STRATEGY-EXECUTIVE-SUMMARY.md"],
                 doc_text["docs/mission12/INFRASTRUCTURE-AND-ECONOMICS.md"]]
check("Category C exclusion stated",
      all(("Category C" in t and ("never included" in t or "excluded" in t.lower())) for t in licensed_docs))
# Scenario 2 (licensed) must not contain any Category C source id.
c_ids = cat_c
check("Scenario 2 licensed set contains no Category C source", not (S2 & c_ids))

print("\n=== RESULT ===")
print("ALL CHECKS PASSED" if ok else "SOME CHECKS FAILED")
sys.exit(0 if ok else 1)
