# Mission012 — Source Acquisition Inventory

**Research date:** 2026-11-21 (UTC). Machine-readable version: `SOURCE-ACQUISITION-INVENTORY.csv` (47 sources, consistent fields). This document explains the inventory, the status taxonomy, and summarizes the results.

## 1. Purpose

A structured inventory of potential global job-data sources for prioritizing Meridian's acquisition strategy. Every source records the fields required by the mission: provider, category, website, API/docs, geographic coverage, languages, access method, commercial-use status, storage/redistribution restrictions, pricing, rate limits, update capabilities, integration complexity, evidence URLs, confidence, and status.

## 2. Status taxonomy

| Status | Meaning |
|--------|---------|
| **VERIFIED COMMERCIAL ACCESS** | Commercial access and relevant permissions supported by authoritative evidence. |
| **AVAILABLE, APPROVAL REQUIRED** | Documented access exists, but commercial approval or partnership is required. |
| **PUBLIC ACCESS, RIGHTS UNCLEAR** | Technically accessible, but commercial rights or storage permissions remain unclear. |
| **RESTRICTED** | Relevant contractual, technical, or legal restrictions exist. |
| **UNVERIFIED** | Insufficient evidence. |

A source is **not** classified as commercially usable merely because its website is public.

## 3. Summary (47 sources)

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | 8 |
| AVAILABLE, APPROVAL REQUIRED | 6 |
| PUBLIC ACCESS, RIGHTS UNCLEAR | 22 |
| RESTRICTED | 9 |
| UNVERIFIED | 2 |

*(Counts sum to 47; the CSV is authoritative per-row.)*

## 4. By category

### 4.1 Job distribution APIs and aggregators (17)
Adzuna, Jooble, Indeed, LinkedIn, ZipRecruiter, Careerjet, Talent.com, Reed, Arbeitnow, Remote OK, Remotive, JSearch, USAJOBS, The Muse, We Work Remotely, Jobicy, Working Nomads.

- **Commercially clear:** Adzuna (licence), Reed, USAJOBS, The Muse.
- **Approval required:** Jooble, ZipRecruiter, Careerjet, JSearch.
- **Restricted / closed for reading:** Indeed, LinkedIn, ZipRecruiter.
- **Public, rights unclear:** Arbeitnow, Remote OK, Remotive, We Work Remotely, Jobicy, Working Nomads (attribution-heavy).

### 4.2 ATS platforms (13)
Greenhouse, Lever, Ashby, SmartRecruiters, Workday, iCIMS, Workable, Personio, Recruitee, Teamtailor, Jobvite, Oracle Recruiting, SAP SuccessFactors.

- **Public keyless feeds (rights unclear but technically open):** Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor.
- **Undocumented public endpoints (high volume, anti-bot):** Workday, Oracle Recruiting.
- **Restricted / partner-gated:** iCIMS, Jobvite, SAP SuccessFactors.

### 4.3 Regional job boards (13)
StepStone, InfoJobs, SEPE, Naukri, MyCareersFuture, SEEK/JobStreet, Saramin, JobKorea, MyNavi/51job/Zhaopin, Bayt/GulfTalent, Computrabajo, Nordics official (JobTech/NAV/Työmarkkinatori), Jobindex.

- **Verified commercial (official public):** Nordics official (SE/NO/FI).
- **Approval required:** Saramin, JobKorea.
- **Restricted:** StepStone, InfoJobs, Naukri, SEEK/JobStreet, China boards.
- **Public, rights unclear:** MyCareersFuture, Bayt/GulfTalent, Computrabajo.
- **Unverified:** SEPE, Jobindex.

### 4.4 Aggregators / marketplaces (4)
JobsPipe, CleanJobData, LoopCV, Apify.

- **Verified commercial (aggregator licence):** JobsPipe, CleanJobData, LoopCV.
- **Public, rights unclear (third-party/scraping):** Apify.

## 5. Key fields and how to use them

- **`commercial_use_status` / `status`:** the primary gating fields for prioritization. Sources with `RESTRICTED` or `UNVERIFIED` should not be relied on without review.
- **`storage_and_redistribution_restrictions`:** determines whether Meridian may **store** the listing and **display/redistribute** it. Several free APIs **prohibit storage** (Careerjet free) or **restrict redistribution** (Adzuna, Remotive).
- **`update_capabilities`:** whether the source supports **incremental updates / change detection** (critical for freshness — see `FRESHNESS-AND-LIFECYCLE-STRATEGY.md`).
- **`estimated_integration_complexity`:** Low = documented keyless REST/JSON; Medium = form-gated or per-country keys; High = undocumented/blocked.
- **`evidence_urls`:** the authoritative source for each row; verify before production use.

## 6. Highlights for prioritization

**Best initial sources (high unique × clear-ish rights × low complexity):**
1. ATS public feeds (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor).
2. Adzuna (licensed distribution API).
3. Reed (UK self-serve).
4. Nordics official APIs (SE/NO/FI).
5. USAJOBS (US federal, redistributable).
6. The Muse (US tech).

**Sources to avoid for reading (write-only / closed):** Indeed, LinkedIn, ZipRecruiter, Seek/JobStreet — unless a partnership changes their status.

## 7. Evidence and confidence

Every row carries `research_confidence` (High/Medium/Low) and `evidence_urls`. **High** confidence means the access mechanics and terms were confirmed against a provider page; **Medium/Low** indicates reliance on third-party analyses or incomplete provider documentation. **No row is classified as commercially usable on the basis of a public website alone.**

Full per-row data: `SOURCE-ACQUISITION-INVENTORY.csv`.
