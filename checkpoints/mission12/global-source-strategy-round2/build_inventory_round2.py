#!/usr/bin/env python3
"""Build the CORRECTED Mission012 source-acquisition inventory (Round-2 correction).

Round-2 corrections:
  1. NAV licensing/access re-examined from official sources -> job data is governed by
     CONTRACTUAL API terms (republish/display/analytical use permitted, free, registration
     required), NOT an MIT licence. MIT (if any) covers repository code/docs only.
  2. New permission-field semantics: Yes / No — prohibited / Unclear / Conditional
     applied to commercial_usage, structured_metadata_storage, full_description_storage,
     user_facing_display, redistribution, ai_processing.
  3. Three supply categories: A — Legally cleared / B — Conditional supply / C — Technical potential.
  4. Category totals reconciled to the 49 CSV records.

Reads the Round-1 CSV, applies per-source corrections, writes a new 30-column CSV.
"""
import csv
import os

SRC = "checkpoints/mission12/global-source-strategy-round1/SOURCE-ACQUISITION-INVENTORY.csv"
OUT = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"

Y = "Yes"
N = "No — prohibited"
U = "Unclear"
C = "Conditional"

# Per-source permission mapping:
# (commercial_usage, structured_metadata_storage, full_description_storage,
#  user_facing_display, redistribution, ai_processing)
PERM = {
    "adzuna":         (C, C, N, C, C, C),
    "jooble":         (U, U, N, U, U, U),
    "indeed":         (N, N, N, N, N, N),
    "linkedin":       (N, N, N, N, N, N),
    "ziprecruiter":   (C, N, N, C, N, N),
    "careerjet":      (C, C, C, Y, C, C),
    "talentcom":      (U, U, U, U, U, U),
    "reed":           (U, U, U, U, U, U),
    "arbeitnow":      (U, U, U, U, U, U),
    "remoteok":       (U, U, U, U, U, U),
    "remotive":       (U, U, U, U, N, U),
    "jsearch":        (U, U, U, U, U, U),
    "usajobs":        (Y, Y, Y, Y, Y, Y),
    "themuse":        (U, U, U, C, N, U),
    "greenhouse":     (U, U, U, U, U, U),
    "lever":          (U, U, U, U, U, U),
    "ashby":          (U, U, U, U, U, U),
    "smartrecruiters":(U, U, U, U, U, U),
    "workday":        (U, U, U, U, U, U),
    "icims":          (C, U, U, U, U, U),
    "workable":       (U, U, U, U, U, U),
    "personio":       (U, U, U, U, U, U),
    "recruitee":      (U, U, U, U, U, U),
    "teamtailor":     (U, U, U, U, U, U),
    "jobvite":        (C, U, U, U, U, U),
    "oracle_recruiting": (U, U, U, U, U, U),
    "successfactors": (C, U, U, U, U, U),
    "stepstone":      (C, U, U, U, U, U),
    "infojobs":       (C, U, U, U, U, U),
    "sepe":           (U, U, U, U, U, U),
    "naukri":         (N, N, N, N, N, N),
    "mycareersfuture":(U, U, U, U, U, U),
    "seek_apac":      (C, U, U, U, U, U),
    "sarawamin":      (N, U, U, N, N, N),
    "jobkorea":       (C, U, U, U, U, U),
    "mynavi":         (N, N, N, N, N, N),
    "bayt_gulftalent":(U, U, U, U, U, U),
    "computrabajo":   (U, U, U, U, U, U),
    "sweden_jobtech": (Y, Y, Y, Y, Y, Y),
    "norway_nav":     (Y, Y, Y, Y, Y, C),   # AI = Conditional (analytical-use clause; not explicit)
    "finland_jmf":    (C, U, U, Y, C, U),
    "jobindex":       (U, U, U, U, U, U),
    "weworkremotely": (U, U, U, U, U, U),
    "jobicy":         (U, U, U, U, U, U),
    "loopcv":         (N, N, N, N, N, N),
    "jobspipe":       (U, U, U, C, N, U),
    "cleanjobdata":   (C, C, C, C, C, C),
    "apify":          (U, U, U, U, U, U),
    "workingnomads":  (U, U, U, U, U, U),
}

# Category mapping from status.
CATEGORY = {
    "VERIFIED COMMERCIAL ACCESS": "A — Legally cleared",
    "AVAILABLE, APPROVAL REQUIRED": "B — Conditional supply",
    "RESTRICTED": "B — Conditional supply",
    "PUBLIC ACCESS, RIGHTS UNCLEAR": "C — Technical potential",
    "UNVERIFIED": "C — Technical potential",
}

# NAV row field corrections (Round-2).
NAV_COMMERCIAL = (
    "VERIFIED COMMERCIAL (contractual API terms, NOT MIT): consumers may republish and display "
    "received job ads in their services and/or use them for statistical/analytical purposes; free "
    "of charge; consumer registration + written acceptance of terms required for a private token. "
    "The MIT licence (if any) governs the repository code/docs only, NOT the job data."
)
NAV_STORAGE = (
    "Republish/display permitted with MANDATORY obligations: immediate removal of inactive/deleted "
    "ads, immediate update of changed ads, direct deep-link to the employer application function, "
    "compliance with personal-data law (separate controllers; Norwegian Personal Data Act), consumer "
    "registration + private Bearer JWT token. No unrestricted use of contact info/personal data."
)
NAV_TERMS = "https://navikt.github.io/pam-stilling-feed/; https://arbeidsplassen.nav.no/vilkar-api"
NAV_UNRESOLVED = (
    "AI/ML enrichment not explicitly named — covered by the analytical-use clause, confirm with NAV; "
    "confirm current terms page, token lifecycle, and personal-data transfer mechanics at build time; "
    "registration + written acceptance of terms required (not discretionary approval, but a prerequisite)."
)

rows = list(csv.DictReader(open(SRC, newline="", encoding="utf-8")))
assert rows, f"No data rows read from {SRC}"
out_rows = []
for r in rows:
    sid = r["source_id"]
    perm = PERM[sid]
    r["commercial_usage_verified"] = perm[0]
    r["structured_metadata_storage_verified"] = perm[1]
    r["full_description_storage_verified"] = perm[2]
    r["user_facing_display_verified"] = perm[3]
    r["redistribution_verified"] = perm[4]
    r["ai_processing_verified"] = perm[5]
    r["supply_category"] = CATEGORY[r["status"]]
    if sid == "norway_nav":
        r["commercial_use_status"] = NAV_COMMERCIAL
        r["storage_and_redistribution_restrictions"] = NAV_STORAGE
        r["terms_url"] = NAV_TERMS
        r["unresolved_questions"] = NAV_UNRESOLVED
        r["written_approval_required"] = "Yes"
    out_rows.append(r)

# Normalize written_approval_required to a clean Yes/No for consistent counting.
for r in out_rows:
    if r["written_approval_required"].startswith("Yes"):
        r["written_approval_required"] = "Yes"

# Ensure supply_category is the final column.
fieldnames = list(rows[0].keys())
if "supply_category" not in fieldnames:
    fieldnames.append("supply_category")
else:
    fieldnames.remove("supply_category")
    fieldnames.append("supply_category")

with open(OUT, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=fieldnames, quoting=csv.QUOTE_MINIMAL)
    w.writeheader()
    for r in out_rows:
        w.writerow(r)

# ---- Summary ----
from collections import Counter
print("=== Round-2 corrected inventory ===")
print("header cols:", len(fieldnames))
print("rows:", len(out_rows))
print("status:", dict(Counter(r["status"] for r in out_rows)))
print("supply_category:", dict(Counter(r["supply_category"] for r in out_rows)))

def cnt(field):
    return dict(Counter(r[field] for r in out_rows))

for f in ["commercial_usage_verified", "structured_metadata_storage_verified",
          "full_description_storage_verified", "user_facing_display_verified",
          "redistribution_verified", "ai_processing_verified"]:
    print(f, ":", cnt(f))

print("written_approval_required:", cnt("written_approval_required"))
print("api_access_verified:", cnt("api_access_verified"))

# Category totals.
cat = Counter(r["category"] for r in out_rows)
print("category:", dict(cat))
