# Mission012 — Source Acquisition Inventory (Round-3 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified entries; original 2026-11-21. **READ-ONLY research and planning.** Machine-readable version: `SOURCE-ACQUISITION-INVENTORY.csv` (**49 sources**, **35 columns**).

## 1. Structure

The CSV has **49 records** across **35 columns**. Round 3 replaced the two ambiguous fields from Round 2 with more precise ones.

**Permission fields (value domain: `Yes` / `No — prohibited` / `Unclear` / `Conditional`):**
`commercial_usage_verified`, `structured_metadata_storage_verified`, `full_description_storage_verified`, `user_facing_display_verified`, `user_facing_republication_verified`, `third_party_redistribution_or_sublicensing_verified`, `ai_processing_verified`.

**Onboarding fields (value domain: `Yes` / `No` / `Unclear`):**
`discretionary_approval_required`, `terms_acceptance_required`, `credentials_registration_required`.

**Operational fields:** `operational_eligibility_verified`, `production_verification_verified` (value `Not verified` for all 49 — read-only research; no onboarding or production occurred).

**Other:** `api_access_verified`, `terms_url`, `last_verified_date`, `evidence_quality`, `unresolved_questions`, `supply_category`, `status`.

## 2. Round-3 schema changes

| Round-2 field | Round-3 change |
|---------------|----------------|
| `redistribution_verified` | **Split** into `user_facing_republication_verified` (re-publish on Meridian's own service) + `third_party_redistribution_or_sublicensing_verified` (give to third parties / sublicense / bulk transfer). |
| `written_approval_required` | **Split** into `discretionary_approval_required` (discretionary licence / partner agreement) + `terms_acceptance_required` (written acceptance of published terms) + `credentials_registration_required` (operational credentials / registration). |
| — | **Added** `operational_eligibility_verified`, `production_verification_verified`. |

## 3. Corrected status totals (49 records)

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | **3** |
| AVAILABLE, APPROVAL REQUIRED | **6** |
| PUBLIC ACCESS, RIGHTS UNCLEAR | **26** |
| RESTRICTED | **12** |
| UNVERIFIED | **2** |
| **Total** | **49** |

## 4. Supply categories

| Category | Count | Sources |
|----------|-------|---------|
| **A — Legally cleared** | **3** | USAJOBS, Sweden JobTech, NAV |
| **B — Conditional supply** | **18** | 6 approval-required + 12 restricted |
| **C — Technical potential** | **28** | 26 rights-unclear + 2 unverified |

## 5. Corrected permission totals (from the CSV)

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| **User-facing republication** | **4** | **11** | **28** | **6** |
| **Third-party redistribution / sublicensing** | **2** | **17** | **28** | **2** |
| AI processing | 2 | 7 | 36 | 4 |

**Key derived facts (Round-3):**
- **4 sources** have explicit permission for user-facing republication/display on their own service: **USAJOBS, Sweden JobTech, NAV** (Category A) and **Job Market Finland** (Category B, own e-service display).
- **2 sources** have explicit third-party redistribution/sublicensing permission: **USAJOBS, Sweden JobTech**. **NAV is `Unclear`** for third-party sublicensing.
- **2 sources** have explicit AI-processing permission: **USAJOBS, Sweden JobTech**. **NAV is `Conditional`** (statistical/analytical use explicit; generative-AI/LLM enrichment not expressly named).

## 6. Corrected onboarding totals (from the CSV)

| Onboarding field | Yes | No | Unclear |
|---|---|---|---|
| **Discretionary approval required** (licence / partner agreement) | **20** | **27** | **2** |
| **Terms acceptance required** (written acceptance of published terms) | **45** | **1** | **3** |
| **Credentials / registration required** | **25** | **19** | **5** |

**Operational fields:** `operational_eligibility_verified` = **Not verified (49)**; `production_verification_verified` = **Not verified (49)**. Meridian has **not** completed onboarding or production authentication for any source.

**NAV specifically:** `discretionary_approval_required = No`; `terms_acceptance_required = Yes`; `credentials_registration_required = Yes`. NAV's written acceptance of terms and private-token registration are **prerequisites**, **not** discretionary commercial approval.

**Category B is not guaranteed obtainable:** the 12 RESTRICTED sources require a future partner agreement or new licence that is **not secured and not guaranteed**.

## 7. NAV / Arbeidsplassen — Round-3 permission boundaries

Authoritative sources: `https://navikt.github.io/pam-stilling-feed/` (API docs / code repo) and `https://arbeidsplassen.nav.no/vilkar-api` (terms).

**Three distinct concepts:**

| Concept | NAV status |
|---------|-----------|
| **Legal permission** (what the published terms permit) | Consumers may **republish and display** received job ads on their **own services** and/or use them for **statistical/analytical** purposes. Free of charge. Job data is **NOT MIT-licensed**; any repo licence governs code/docs only. |
| **Operational eligibility** (has Meridian registered, accepted terms, obtained a production private token?) | **NOT verified.** No evidence Meridian has completed onboarding. A rotating public token exists for experiments; a private token requires registration + written acceptance. |
| **Production verification** (has the integration authenticated and collected listings?) | **NOT verified.** No production authentication or collection has occurred. |

**Permission split:**
- **User-facing republication/display on Meridian's own service: `Yes`** — subject to published conditions.
- **Third-party sublicensing / bulk transfer / redistribution outside Meridian's own service: `Unclear`** — not established by the terms.

**Mandatory conditions:** immediate removal of inactive/deleted ads; immediate update of changed ads; direct deep-link to the employer application function; personal-data compliance (separate controllers; Norwegian Personal Data Act); consumer registration + written acceptance + private Bearer JWT token.

**AI processing: `Conditional`.** Statistical/analytical use is explicit; generative-AI/LLM enrichment is **not expressly named**. NAV may be used for permitted activities but **must not be sent through AI enrichment without NAV confirmation**. AI inference/enrichment is **distinct from model training**; permission for one does **not** grant the other.

**Classification:** NAV remains **VERIFIED COMMERCIAL ACCESS / Category A** for legal permission, but is **NOT** described as operationally activated or production-verified.

## 8. Category totals

| Category | Count |
|----------|-------|
| Job distribution API / aggregator | **20** |
| ATS platform | **13** |
| Regional job board | **15** |
| Third-party scraping marketplace | **1** |
| **Total** | **49** |

## 9. Read-only compliance

No application source, dependencies, package files, tests, migrations, hosted Supabase, env/secrets, billing/auth config, deployment, or crawl was modified. Original, Round-1 and Round-2 packages are **preserved untouched**.
