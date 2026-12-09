# Mission012 — Source Acquisition Inventory (Round-2 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified entries; original 2026-11-21. **READ-ONLY research and planning.** Machine-readable version: `SOURCE-ACQUISITION-INVENTORY.csv` (**49 sources**, **30 columns**).

## 1. Structure

The CSV has **49 records** across **30 columns**: the original 17 fields plus the 12 Round-1 permission/evidence columns, plus a new **`supply_category`** column added in Round 2.

**New (Round-1) columns:** `api_access_verified`, `commercial_usage_verified`, `structured_metadata_storage_verified`, `full_description_storage_verified`, `user_facing_display_verified`, `redistribution_verified`, `ai_processing_verified`, `written_approval_required`, `terms_url`, `last_verified_date`, `evidence_quality`, `unresolved_questions`.

**New (Round-2) column:** `supply_category`.

## 2. Permission-field semantics (Round-2 correction)

The permission fields previously used `No` for both explicitly prohibited activities and activities whose permission was simply not established. That ambiguity is removed. Each permission field now uses exactly one of four values:

| Value | Meaning |
|-------|---------|
| `Yes` | Explicitly supported by authoritative evidence. |
| `No — prohibited` | Authoritative terms explicitly prohibit the activity. |
| `Unclear` | Evidence does not establish permission (neither granted nor explicitly prohibited). |
| `Conditional` | Permission depends on approval, a licence, a plan or other conditions. |

Applied consistently to: **commercial usage, structured-metadata storage, full-description storage, user-facing display, redistribution, AI processing.** Partial or conditional permissions carry explanatory notes in `unresolved_questions`.

## 3. Corrected status totals (49 records)

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | **3** |
| AVAILABLE, APPROVAL REQUIRED | **6** |
| PUBLIC ACCESS, RIGHTS UNCLEAR | **26** |
| RESTRICTED | **12** |
| UNVERIFIED | **2** |
| **Total** | **49** |

## 4. Supply categories (Round-2)

| Category | Count | Sources |
|----------|-------|---------|
| **A — Legally cleared** | **3** | USAJOBS (OPM open licence), Sweden JobTech / Platsbanken (CC0 1.0), NAV / Arbeidsplassen (contractual API terms). |
| **B — Conditional supply** | **18** | 6 AVAILABLE-APPROVAL-REQUIRED + 12 RESTRICTED. Requires written approval, a commercial licence, a partner agreement, employer permission or legal clarification. |
| **C — Technical potential** | **28** | 26 PUBLIC-ACCESS-RIGHTS-UNCLEAR + 2 UNVERIFIED. Publicly/technically accessible, but commercial storage/display/redistribution rights not established. |

Only **Category A** may be counted as legally cleared production supply.

## 5. Corrected permission totals (from the CSV)

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| Redistribution | 3 | 10 | 32 | 4 |
| AI processing | 2 | 7 | 36 | 4 |

**Derived:** written approval required **19**; API access verified **35**.

## 6. Redistribution breakdown (Round-2 correction)

The previous inventory called all 46 non-verified sources "rights unresolved." That is incorrect — some are explicitly prohibited and some are conditional. Reported separately:

| Redistribution permission | Count |
|--------------------------|-------|
| **Verified (`Yes`)** | **3** (USAJOBS, Sweden JobTech, NAV) |
| **Explicitly prohibited (`No — prohibited`)** | **10** |
| **Conditional (`Conditional`)** | **4** |
| **Unclear (`Unclear`)** | **32** |
| **Total** | **49** |

## 7. Category totals (Round-2 correction)

The human-readable inventory previously stated **18** distribution API/aggregator sources; the CSV actually contains **20**. Corrected category totals across all 49 records:

| Category | Count |
|----------|-------|
| Job distribution API / aggregator | **20** |
| ATS platform | **13** |
| Regional job board | **15** |
| Third-party scraping marketplace | **1** |
| **Total** | **49** |

## 8. NAV / Arbeidsplassen correction (Round-2)

**The job data is NOT MIT-licensed.** Re-examined from the official sources:
- `https://navikt.github.io/pam-stilling-feed/` (API documentation / code repository)
- `https://arbeidsplassen.nav.no/vilkar-api` (terms of use for the API)

**Actual rights (contractual API terms, free of charge):** consumers have the right to **republish and display** received job advertisements in their services, and/or use them for **statistical/analytical purposes**.

**Mandatory obligations:**
1. Immediately remove inactive/deleted ads from results.
2. Immediately update changed ads.
3. Direct deep-link to the employer application function.
4. Comply with personal-data law (separate controllers; Norwegian Personal Data Act, LOV-2018-06-15-38).
5. Consumer registration and written acceptance of the terms (private Bearer JWT token).

**Licence distinction:** any open-source licence (e.g. MIT) on the `pam-stilling-feed` repository governs only the **code/documentation**, not the **job data**. The job data rights are governed by NAV's contractual API terms.

**Commercial-access classification:** NAV **remains VERIFIED COMMERCIAL ACCESS** — the terms explicitly grant republish/display/analytical use in services free of charge, with no commercial-use restriction. The basis is corrected from "MIT licence" to **contractual API terms**. Registration is an access prerequisite, not a discretionary approval gate.

**AI processing:** the terms explicitly permit **statistical/analytical** use. AI/ML enrichment is not explicitly named; it is **reasonably covered** by the analytical-use clause but is classified **Conditional** pending confirmation with NAV. No unrestricted use of contact information or personal data may be inferred.

## 9. Source-status view (by category)

**Category A — Legally cleared (3):** USAJOBS, Sweden JobTech, NAV.
**Category B — Conditional supply (18):** Adzuna, Jooble, Careerjet, JobKorea, Job Market Finland, CleanJobData (approval/licence); Indeed, LinkedIn, ZipRecruiter, iCIMS, Jobvite, StepStone, InfoJobs, Naukri, SEEK/JobStreet, Saramin, Mynavi/51job/Zhaopin, LoopCV (restricted — partner/licence/agreement required).
**Category C — Technical potential (28):** all other public-access-rights-unclear and unverified sources.

## 10. Read-only compliance

No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was modified. The original `checkpoints/mission12/global-source-strategy/` package and the Round-1 package are **preserved untouched**.
