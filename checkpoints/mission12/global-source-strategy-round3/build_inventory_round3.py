#!/usr/bin/env python3
"""Build the CORRECTED Mission012 source-acquisition inventory (Round-3 correction).

Round-3 corrections:
  1. Split `redistribution_verified` into:
       - user_facing_republication_verified  (re-publish ad on Meridian's OWN service)
       - third_party_redistribution_or_sublicensing_verified (give to third parties / sublicense)
  2. Split `written_approval_required` into:
       - discretionary_approval_required  (discretionary licence/partner/agreement)
       - terms_acceptance_required        (written acceptance of published terms)
       - credentials_registration_required (operational credentials / registration)
  3. Add operational_eligibility_verified and production_verification_verified
     (all "Not verified" -- read-only research; no onboarding/production occurred).
  4. NAV: republication on own service = Yes; third-party sublicensing = Unclear;
     AI processing stays Conditional; registration+acceptance are prerequisites, not
     discretionary approval.

Reads the preserved Round-2 CSV, applies per-source corrections, writes a new CSV.
"""
import csv
import os

SRC = "checkpoints/mission12/global-source-strategy-round2/SOURCE-ACQUISITION-INVENTORY.csv"
OUT_DOCS = "docs/mission12/SOURCE-ACQUISITION-INVENTORY.csv"
OUT_PKG = "checkpoints/mission12/global-source-strategy-round3/SOURCE-ACQUISITION-INVENTORY.csv"

# Permission-field value domain
Y = "Yes"
N = "No — prohibited"
U = "Unclear"
C = "Conditional"
# Onboarding-field value domain
YA = "Yes"
NA = "No"
UA = "Unclear"
NV = "Not verified"

# user_facing_republication_verified: re-publish ad on Meridian's OWN service
REPUB = {
    "adzuna": C, "jooble": U, "indeed": N, "linkedin": N, "ziprecruiter": C,
    "careerjet": C, "talentcom": U, "reed": U, "arbeitnow": N, "remoteok": U,
    "remotive": U, "jsearch": U, "usajobs": Y, "themuse": C, "greenhouse": U,
    "lever": U, "ashby": U, "smartrecruiters": U, "workday": U, "icims": N,
    "workable": U, "personio": U, "recruitee": U, "teamtailor": U, "jobvite": U,
    "oracle_recruiting": U, "successfactors": N, "stepstone": N, "infojobs": U,
    "sepe": U, "naukri": N, "mycareersfuture": U, "seek_apac": N, "sarawamin": N,
    "jobkorea": U, "mynavi": N, "bayt_gulftalent": U, "computrabajo": U,
    "sweden_jobtech": Y, "norway_nav": Y, "finland_jmf": Y, "jobindex": U,
    "weworkremotely": U, "jobicy": U, "loopcv": N, "jobspipe": C,
    "cleanjobdata": C, "apify": U, "workingnomads": U,
}

# third_party_redistribution_or_sublicensing_verified
THIRD = {
    "adzuna": N, "jooble": U, "indeed": N, "linkedin": N, "ziprecruiter": N,
    "careerjet": C, "talentcom": U, "reed": U, "arbeitnow": N, "remoteok": U,
    "remotive": N, "jsearch": U, "usajobs": Y, "themuse": N, "greenhouse": U,
    "lever": U, "ashby": U, "smartrecruiters": U, "workday": U, "icims": N,
    "workable": U, "personio": U, "recruitee": U, "teamtailor": U, "jobvite": U,
    "oracle_recruiting": U, "successfactors": N, "stepstone": N, "infojobs": U,
    "sepe": U, "naukri": N, "mycareersfuture": U, "seek_apac": N, "sarawamin": N,
    "jobkorea": U, "mynavi": N, "bayt_gulftalent": U, "computrabajo": U,
    "sweden_jobtech": Y, "norway_nav": U, "finland_jmf": N, "jobindex": U,
    "weworkremotely": U, "jobicy": U, "loopcv": N, "jobspipe": N,
    "cleanjobdata": C, "apify": U, "workingnomads": U,
}

# discretionary_approval_required (discretionary licence / partner agreement)
DISCREP = {
    "adzuna": YA, "jooble": YA, "indeed": YA, "linkedin": YA, "ziprecruiter": YA,
    "careerjet": YA, "talentcom": YA, "reed": NA, "arbeitnow": NA, "remoteok": NA,
    "remotive": NA, "jsearch": NA, "usajobs": NA, "themuse": NA, "greenhouse": NA,
    "lever": NA, "ashby": NA, "smartrecruiters": NA, "workday": NA, "icims": YA,
    "jobvite": YA, "workable": NA, "personio": NA, "recruitee": NA, "teamtailor": NA,
    "oracle_recruiting": NA, "successfactors": YA, "stepstone": YA, "infojobs": YA,
    "sepe": UA, "naukri": YA, "mycareersfuture": NA, "seek_apac": YA, "sarawamin": YA,
    "jobkorea": YA, "mynavi": YA, "bayt_gulftalent": NA, "computrabajo": NA,
    "sweden_jobtech": NA, "norway_nav": NA,
    "finland_jmf": YA, "jobindex": UA,
    "weworkremotely": NA, "jobicy": NA, "loopcv": YA, "jobspipe": NA,
    "cleanjobdata": YA, "apify": NA, "workingnomads": NA,
}

# terms_acceptance_required (written acceptance of published terms)
TERMS = {
    "adzuna": YA, "jooble": YA, "indeed": YA, "linkedin": YA, "ziprecruiter": YA,
    "careerjet": YA, "talentcom": YA, "reed": YA, "arbeitnow": YA, "remoteok": YA,
    "remotive": YA, "jsearch": YA, "usajobs": YA, "themuse": YA, "greenhouse": YA,
    "lever": YA, "ashby": YA, "smartrecruiters": YA, "workday": YA, "icims": YA,
    "jobvite": YA, "workable": YA, "personio": YA, "recruitee": YA, "teamtailor": YA,
    "oracle_recruiting": YA, "successfactors": YA, "stepstone": YA, "infojobs": YA,
    "sepe": UA, "naukri": YA, "mycareersfuture": YA, "seek_apac": YA, "sarawamin": YA,
    "jobkorea": YA, "mynavi": UA, "bayt_gulftalent": YA, "computrabajo": YA,
    "sweden_jobtech": NA, "norway_nav": YA, "finland_jmf": YA, "jobindex": UA,
    "weworkremotely": YA, "jobicy": YA, "loopcv": YA, "jobspipe": YA,
    "cleanjobdata": YA, "apify": YA, "workingnomads": YA,
}

# credentials_registration_required (operational credentials / registration)
CREDS = {
    "adzuna": YA, "jooble": YA, "indeed": YA, "linkedin": YA, "ziprecruiter": YA,
    "careerjet": YA, "talentcom": YA, "reed": YA, "arbeitnow": NA, "remoteok": NA,
    "remotive": NA, "jsearch": YA, "usajobs": YA, "themuse": YA, "greenhouse": NA,
    "lever": NA, "ashby": NA, "smartrecruiters": NA, "workday": NA, "icims": YA,
    "jobvite": YA, "workable": NA, "personio": NA, "recruitee": NA, "teamtailor": NA,
    "oracle_recruiting": NA, "successfactors": YA, "stepstone": YA, "infojobs": YA,
    "sepe": UA, "naukri": UA, "mycareersfuture": UA, "seek_apac": YA, "sarawamin": YA,
    "jobkorea": YA, "mynavi": UA, "bayt_gulftalent": NA, "computrabajo": NA,
    "sweden_jobtech": NA, "norway_nav": YA, "finland_jmf": YA, "jobindex": UA,
    "weworkremotely": NA, "jobicy": NA, "loopcv": YA, "jobspipe": YA,
    "cleanjobdata": YA, "apify": YA, "workingnomads": NA,
}

# NAV row narrative corrections (Round-3)
NAV_COMMERCIAL = (
    "VERIFIED COMMERCIAL (contractual API terms, NOT MIT): consumers may republish and display "
    "received job ads on their OWN services and/or use them for statistical/analytical purposes; "
    "free of charge. Legal permission is established by the published terms; operational eligibility "
    "(registration, written acceptance, production private token) and production verification are NOT "
    "established for Meridian. The MIT licence (if any) governs repository code/docs only, NOT job data."
)
NAV_STORAGE = (
    "User-facing republication/display on Meridian's own service: Yes, subject to published "
    "conditions. Third-party sublicensing/bulk redistribution: Unclear (not established by terms). "
    "MANDATORY obligations: immediate removal of inactive/deleted ads, immediate update of changed "
    "ads, direct deep-link to employer application function, personal-data compliance (separate "
    "controllers; Norwegian Personal Data Act), consumer registration + written acceptance + private "
    "Bearer JWT token. No unrestricted use of contact info/personal data. AI enrichment NOT "
    "confirmed (Conditional)."
)
NAV_TERMS = "https://navikt.github.io/pam-stilling-feed/; https://arbeidsplassen.nav.no/vilkar-api"
NAV_UNRESOLVED = (
    "AI-processing scope not expressly named (statistical/analytical use explicit) - confirm with "
    "NAV before any AI enrichment; model training NOT implied by analytical-use permission. "
    "Third-party sublicensing/bulk redistribution not established by terms. Operational eligibility "
    "(registration + written acceptance + private token) NOT yet completed by Meridian; production "
    "authentication/collection NOT verified. Distinguish legal permission from operational onboarding."
)

rows = list(csv.DictReader(open(SRC, newline="", encoding="utf-8")))
assert rows, f"No data rows read from {SRC}"
sids = [r["source_id"] for r in rows]
for name, m in [("REPUB", REPUB), ("THIRD", THIRD), ("DISCREP", DISCREP),
                ("TERMS", TERMS), ("CREDS", CREDS)]:
    missing = [s for s in sids if s not in m]
    assert not missing, f"{name} missing keys: {missing}"

new_fields = list(rows[0].keys())
# Drop the two fields being replaced/split.
for drop in ["redistribution_verified", "written_approval_required"]:
    new_fields.remove(drop)
# Insert new fields after user_facing_display_verified (republication pair),
# and after ai_processing_verified (onboarding + operational fields).
# Simpler: build an explicit ordered field list.
fieldnames = []
for f in new_fields:
    fieldnames.append(f)
    if f == "user_facing_display_verified":
        fieldnames.append("user_facing_republication_verified")
        fieldnames.append("third_party_redistribution_or_sublicensing_verified")
    if f == "ai_processing_verified":
        fieldnames.append("discretionary_approval_required")
        fieldnames.append("terms_acceptance_required")
        fieldnames.append("credentials_registration_required")
        fieldnames.append("operational_eligibility_verified")
        fieldnames.append("production_verification_verified")

out_rows = []
for r in rows:
    sid = r["source_id"]
    r["user_facing_republication_verified"] = REPUB[sid]
    r["third_party_redistribution_or_sublicensing_verified"] = THIRD[sid]
    r["discretionary_approval_required"] = DISCREP[sid]
    r["terms_acceptance_required"] = TERMS[sid]
    r["credentials_registration_required"] = CREDS[sid]
    r["operational_eligibility_verified"] = NV
    r["production_verification_verified"] = NV
    if sid == "norway_nav":
        r["commercial_use_status"] = NAV_COMMERCIAL
        r["storage_and_redistribution_restrictions"] = NAV_STORAGE
        r["terms_url"] = NAV_TERMS
        r["unresolved_questions"] = NAV_UNRESOLVED
    # Remove the superseded fields so the writer does not reject them.
    for drop in ["redistribution_verified", "written_approval_required"]:
        r.pop(drop, None)
    out_rows.append(r)

for path in (OUT_DOCS, OUT_PKG):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames, quoting=csv.QUOTE_MINIMAL)
        w.writeheader()
        for r in out_rows:
            w.writerow(r)

# ---- Summary ----
from collections import Counter
print("=== Round-3 corrected inventory ===")
print("header cols:", len(fieldnames))
print("rows:", len(out_rows))
print("status:", dict(Counter(r["status"] for r in out_rows)))
print("supply_category:", dict(Counter(r["supply_category"] for r in out_rows)))

def cnt(field):
    return dict(Counter(r[field] for r in out_rows))

for f in ["commercial_usage_verified", "structured_metadata_storage_verified",
          "full_description_storage_verified", "user_facing_display_verified",
          "user_facing_republication_verified",
          "third_party_redistribution_or_sublicensing_verified", "ai_processing_verified"]:
    print(f, ":", cnt(f))
print("--- onboarding fields ---")
for f in ["discretionary_approval_required", "terms_acceptance_required",
          "credentials_registration_required", "operational_eligibility_verified",
          "production_verification_verified"]:
    print(f, ":", cnt(f))
print("category:", dict(Counter(r["category"] for r in out_rows)))
