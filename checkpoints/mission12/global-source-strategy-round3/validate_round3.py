#!/usr/bin/env python3
"""Round-3 validation: structural + consistency checks over the corrected CSV."""
import csv
import sys
from collections import Counter

CSV = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"
rows = list(csv.DictReader(open(CSV, newline="", encoding="utf-8")))
hdr = list(rows[0].keys())
ok = True

def check(label, cond, detail=""):
    global ok
    status = "PASS" if cond else "FAIL"
    if not cond:
        ok = False
    print(f"[{status}] {label}" + (f" — {detail}" if detail else ""))

print("=== Structural ===")
check("49 data rows", len(rows) == 49, f"got {len(rows)}")
check("35 header columns", len(hdr) == 35, f"got {len(hdr)}")
bad = [i for i, r in enumerate(rows, 1) if len(r) != len(hdr)]
check("no wrong-field-count rows", not bad, str(bad))

print("\n=== Status totals ===")
st = Counter(r["status"] for r in rows)
expected_status = {"VERIFIED COMMERCIAL ACCESS": 3, "AVAILABLE, APPROVAL REQUIRED": 6,
                   "PUBLIC ACCESS, RIGHTS UNCLEAR": 26, "RESTRICTED": 12, "UNVERIFIED": 2}
check("status totals match", st == expected_status, str(dict(st)))

print("\n=== Supply categories ===")
sc = Counter(r["supply_category"] for r in rows)
expected_sc = {"A — Legally cleared": 3, "B — Conditional supply": 18, "C — Technical potential": 28}
check("supply categories match", sc == expected_sc, str(dict(sc)))

print("\n=== Permission-field totals ===")
perm_fields = ["commercial_usage_verified", "structured_metadata_storage_verified",
               "full_description_storage_verified", "user_facing_display_verified",
               "user_facing_republication_verified",
               "third_party_redistribution_or_sublicensing_verified", "ai_processing_verified"]
for f in perm_fields:
    c = Counter(r[f] for r in rows)
    total = sum(c.values())
    check(f"{f} sums to 49", total == 49, str(dict(c)))

print("\n=== Onboarding-field totals ===")
onb_fields = ["discretionary_approval_required", "terms_acceptance_required",
              "credentials_registration_required"]
for f in onb_fields:
    c = Counter(r[f] for r in rows)
    check(f"{f} sums to 49", sum(c.values()) == 49, str(dict(c)))

print("\n=== Operational fields ===")
oe = Counter(r["operational_eligibility_verified"] for r in rows)
pv = Counter(r["production_verification_verified"] for r in rows)
check("operational_eligibility all 'Not verified'", oe == {"Not verified": 49}, str(dict(oe)))
check("production_verification all 'Not verified'", pv == {"Not verified": 49}, str(dict(pv)))

print("\n=== NAV-specific fields ===")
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
check("NAV status = VERIFIED COMMERCIAL ACCESS", nav["status"] == "VERIFIED COMMERCIAL ACCESS")

print("\n=== Derived counts ===")
rep_yes = [r["source_id"] for r in rows if r["user_facing_republication_verified"] == "Yes"]
tp_yes = [r["source_id"] for r in rows if r["third_party_redistribution_or_sublicensing_verified"] == "Yes"]
ai_yes = [r["source_id"] for r in rows if r["ai_processing_verified"] == "Yes"]
check("4 sources explicit user-facing republication", len(rep_yes) == 4, str(rep_yes))
check("2 sources explicit third-party redistribution", len(tp_yes) == 2, str(tp_yes))
check("2 sources explicit AI-processing", len(ai_yes) == 2, str(ai_yes))
disc = Counter(r["discretionary_approval_required"] for r in rows)
terms = Counter(r["terms_acceptance_required"] for r in rows)
creds = Counter(r["credentials_registration_required"] for r in rows)
check("discretionary_approval Yes=20", disc.get("Yes") == 20, str(dict(disc)))
check("terms_acceptance Yes=45", terms.get("Yes") == 45, str(dict(terms)))
check("credentials Yes=25", creds.get("Yes") == 25, str(dict(creds)))

print("\n=== Category totals ===")
cat = Counter(r["category"] for r in rows)
check("aggregator=20, ATS=13, regional=15, scraping=1",
      cat == {"Job distribution API / aggregator": 20, "ATS platform": 13,
              "Regional job board": 15, "Third-party scraping marketplace": 1}, str(dict(cat)))

print("\n=== Superseded fields absent ===")
check("no redistribution_verified column", "redistribution_verified" not in hdr)
check("no written_approval_required column", "written_approval_required" not in hdr)

print("\n=== RESULT ===")
print("ALL CHECKS PASSED" if ok else "SOME CHECKS FAILED")
sys.exit(0 if ok else 1)
