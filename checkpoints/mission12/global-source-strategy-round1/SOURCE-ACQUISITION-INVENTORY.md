# Mission012 — Source Acquisition Inventory (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC) for re-verified entries; original 2026-11-21. Machine-readable version: `SOURCE-ACQUISITION-INVENTORY.csv` (**49 sources**). This document explains the inventory, the status taxonomy, the new permission columns, and summarizes the corrected results.

## 1. Purpose

A structured inventory of potential global job-data sources for prioritizing Meridian's acquisition strategy. Every source records the required fields **plus** the seven-permission breakdown and evidence-quality fields added in this correction round.

## 2. Status taxonomy (unchanged, five categories)

| Status | Meaning |
|--------|---------|
| **VERIFIED COMMERCIAL ACCESS** | Commercial access **and** the relevant permissions are supported by authoritative evidence. |
| **AVAILABLE, APPROVAL REQUIRED** | Documented access exists, but commercial approval/partnership/licence is required. |
| **PUBLIC ACCESS, RIGHTS UNCLEAR** | Technically accessible, but commercial rights or storage permissions remain unclear. |
| **RESTRICTED** | Relevant contractual, technical, or legal restrictions exist. |
| **UNVERIFIED** | Insufficient evidence. |

A source is **not** classified as commercially usable merely because its website or API is public.

## 3. New permission columns (added this round)

Each source now records whether each permission is established:

- `api_access_verified` — technical access
- `commercial_usage_verified` — commercial API usage
- `structured_metadata_storage_verified` — persistent metadata storage
- `full_description_storage_verified` — full-description storage
- `user_facing_display_verified` — user-facing display
- `redistribution_verified` — redistribution/sublicensing
- `ai_processing_verified` — AI enrichment/processing

Plus evidence fields: `written_approval_required`, `terms_url`, `last_verified_date`, `evidence_quality`, `unresolved_questions`.

Values are **Yes / No / Unclear** (or a compound note where a source differs by plan). **Unclear means the evidence does not establish the right** — it must be confirmed before use.

## 4. Corrected summary (49 sources)

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | **3** |
| AVAILABLE, APPROVAL REQUIRED | **6** |
| PUBLIC ACCESS, RIGHTS UNCLEAR | **26** |
| RESTRICTED | **12** |
| UNVERIFIED | **2** |

**Derived counts:**
- Sources with **genuinely verified commercial permissions:** **3**.
- Sources **requiring written approval:** **17**.
- Sources with **unresolved redistribution rights:** **46** (redistribution permitted for only 3; prohibited or unclear for the rest).
- Sources with **API access verified:** 35.

## 5. The 3 genuinely verified-commercial sources

| Source | Licence | Redistribution | Notes |
|--------|---------|----------------|-------|
| **USAJOBS (OPM)** | Open licence (44 U.S.C. §§ 3502, 3506(b)(6)) | ✅ | Copy/store/reformat/analyze/publish/redistribute for lawful commercial use; credit USAJOBS; no false endorsement |
| **JobTech / Platsbanken (Sweden)** | **CC0 1.0** | ✅ | Public domain; commercial reuse and redistribution explicitly permitted; no attribution required |
| **NAV / Arbeidsplassen (Norway)** | **MIT** | ✅ | Free; commercial reuse permitted; must remove inactive/expired ads; consumer registration for stable token |

## 6. The 6 approval-required sources

Adzuna (commercial licence), Jooble (terms), Careerjet (paid Job Data API), JobKorea (key on request), Job Market Finland (KEHA approval; no forwarding to third parties), CleanJobData (paid; Enterprise for redistribution).

## 7. The 12 restricted sources

Indeed, LinkedIn, ZipRecruiter, iCIMS, Jobvite, StepStone, InfoJobs, Naukri, SEEK/JobStreet, Saramin (resale/fee-charging prohibited), Mynavi/51job/Zhaopin, LoopCV (non-commercial-only; aggregates scraped platforms).

## 8. The 2 unverified sources

SEPE (Spain), Jobindex (Denmark) — API existence/terms unknown; re-verify.

## 9. Category view

- **Job distribution APIs / aggregators (18):** Adzuna, Jooble, Indeed, LinkedIn, ZipRecruiter, Careerjet, Talent.com, Reed, Arbeitnow, Remote OK, Remotive, JSearch, USAJOBS, The Muse, We Work Remotely, Jobicy, LoopCV, JobsPipe, CleanJobData, Working Nomads.
- **ATS platforms (13):** Greenhouse, Lever, Ashby, SmartRecruiters, Workday, iCIMS, Workable, Personio, Recruitee, Teamtailor, Jobvite, Oracle Recruiting, SAP SuccessFactors.
- **Regional job boards (15):** StepStone, InfoJobs, SEPE, Naukri, MyCareersFuture, SEEK/JobStreet, Saramin, JobKorea, Mynavi/51job/Zhaopin, Bayt/GulfTalent, Computrabajo, Sweden JobTech, Norway NAV, Finland JMF, Jobindex.
- **Third-party scraping marketplace (1):** Apify.

*(Category counts may overlap the total; the CSV is authoritative per-row.)*

## 10. How to use the columns

- **`status` + the seven `*_verified` columns:** the primary gating fields. A source is only VERIFIED COMMERCIAL ACCESS if the permissions Meridian needs are established.
- **`storage_and_redistribution_restrictions` + `redistribution_verified`:** determine whether Meridian may store and redistribute.
- **`written_approval_required`:** whether a written agreement is needed before commercial use.
- **`last_verified_date`:** the actual date the source's terms/prices were checked (2026-12-06 = re-verified this round; 2026-11-21 = original session; `unknown` = must re-verify).
- **`unresolved_questions`:** the specific gap to close before relying on the source.

## 11. Evidence and confidence

Every row carries `evidence_quality` (High/Medium/Low), `terms_url`, and `evidence_urls`. **High** = access mechanics and terms confirmed against a provider-primary source; **Medium/Low** = third-party analysis or incomplete documentation. **No row is classified as commercially usable on the basis of a public website alone.**

Full per-row data: `SOURCE-ACQUISITION-INVENTORY.csv`.
