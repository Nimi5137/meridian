# Mission012 — Legal and Data Rights Review (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC). **NOT legal advice.** Legal conclusions require qualified counsel in each jurisdiction. This document distinguishes **what is technically reachable** from **what is legally permitted**, and flags where evidence is insufficient.

> **Round-1 correction note.** The prior version described public ATS feeds as "the strongest rights position." That is **overstated**. Publicly accessible data does **not** automatically grant commercial redistribution rights. Rights are now classified per source across six distinct levels.

## 1. Six-level use taxonomy

These are **separate permissions**; a grant at one level does **not** imply the others.

| Level | Use | Meaning |
|-------|-----|---------|
| **L1 — Discover** | Fetch/retrieve a listing | The technical ability to retrieve the record. |
| **L2 — Store metadata** | Persist structured metadata (title, employer, location, URL) | Keeping a structured copy. |
| **L3 — Store full description** | Persist the full job description text | Storing the copyright-protected body. |
| **L4 — Display** | Show the listing to users in a product | User-facing presentation. |
| **L5 — Reproduce** | Reproduce employer content / derive works | Copying or transforming content. |
| **L6 — Redistribute / sublicense** | Pass data on to others / sublicense | Exporting, feeds, APIs to third parties. |

A provider may grant only what it holds. **A public endpoint, developer key, API docs page, or paid subscription is NOT by itself proof of commercial redistribution rights.**

## 2. What Meridian actually needs vs what is granted

Meridian's intended use spans **L1 (discover) → L2 (store metadata) → L3 (store description, optional) → L4 (display)**, and potentially **L6 (redistribute)** if data is exposed to customers. **Most free sources grant L1 only, and explicitly restrict L3/L4/L6.**

## 3. Corrected per-source rights (selected)

| Source | L1 Discover | L2 Store metadata | L3 Store desc | L4 Display | L5 Reproduce | L6 Redistribute |
|--------|:---:|:---:|:---:|:---:|:---:|:---:|
| **USAJOBS** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (open licence; credit + no endorsement) |
| **Sweden JobTech** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (CC0 1.0) |
| **Norway NAV** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (MIT; remove inactive) |
| **Adzuna** | ✅ | ❌ | ❌ | ✅ (licensed) | ❌ | ❌ (licence required) |
| **Reed** | ✅ | ❓ | ❓ | ❓ | ❌ | ❌ (site terms bar commercial copying) |
| **The Muse** | ✅ | ❓ | ❓ | ✅ (narrow, revocable) | ❌ | ❌ (no sublicensing; no cloning) |
| **Careerjet (free)** | ✅ | ❌ | ❌ | ✅ (publisher) | ❌ | ❌ |
| **Careerjet (paid)** | ✅ | ✅ | ✅ | ✅ | ❓ | ❓ |
| **Jooble** | ✅ | ❓ | ❌ | ❓ | ❌ | ❌ |
| **Greenhouse / Lever / Ashby / SmartRecruiters / Workable / Recruitee / Personio / Teamtailor** | ✅ | ❓ | ✅ (employer-published) | ❓ | ❌ | ❌ |
| **Workday / Oracle (undocumented)** | ✅ (undocumented) | ❓ | ❓ | ❓ | ❌ | ❌ |
| **JobsPipe** | ✅ | ❓ | ✅ | ✅ (with original link) | ❌ | ❌ (no bulk redistribution) |
| **CleanJobData** | ✅ | ✅ | ✅ | ✅ (paid) | ❓ | ❌ (Enterprise for redistribution) |
| **LoopCV** | ✅ | ❌ | ❓ | ❌ | ❌ | ❌ (non-commercial only) |
| **JSearch** | ✅ | ❓ | ❓ | ❓ | ❌ | ❌ |
| **Remote OK / Remotive / Arbeitnow** | ✅ | ❓ | ❓ | ❓ | ❌ | ❌ (attribution; no reposting) |

✅ = permitted by authoritative evidence. ❓ = not established / unclear. ❌ = restricted or prohibited.

**Legend:** ❓ means the evidence does not establish the right; it must be confirmed with the provider/counsel before use.

## 4. Corrected conclusion on ATS feeds

**Public employer-published data does not automatically grant Meridian commercial redistribution rights.** The correct distinction is:

- **Publicly accessible** — the endpoint is reachable without auth (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor).
- **Documented API** — the endpoint has published docs (most of the above; Workday/Oracle are **not** documented).
- **Permitted automated retrieval** — no explicit prohibition on fetching (unclear for all; check robots.txt and ToS per employer/platform).
- **Permitted commercial storage** — **not established** for any ATS feed.
- **Permitted user-facing display** — **not established** for any ATS feed.
- **Permitted redistribution** — **not established / prohibited** for all ATS feeds.

**For ATS feeds, rights are classified individually as PUBLIC ACCESS, RIGHTS UNCLEAR, pending employer/platform terms.** ATS feeds remain a strong **volume** source (original, high-unique data) but **not** a strong **rights** position. Treat every ATS board as requiring per-employer/platform terms review before commercial storage/display.

## 5. Provider categories requiring legal review / agreements

| Need | Sources |
|------|---------|
| **Written provider agreement / licence** | Adzuna (commercial licence), Careerjet (paid Job Data API), CleanJobData (Enterprise for redistribution), Jooble (terms), Job Market Finland (KEHA approval), ZipRecruiter / StepStone / Seek / iCIMS / Jobvite (partner programs) |
| **Legal review (rights unclear)** | All ATS feeds, Reed, The Muse, JSearch, Remote OK, Remotive, Arbeitnow, We Work Remotely, Jobicy, Working Nomads, Talent.com, MyCareersFuture, Bayt/GulfTalent, Computrabajo, Apify |
| **Unverified — do not use** | SEPE, Jobindex |

## 6. Other legal considerations

- **ToS / API licensing:** free tiers frequently prohibit storage, aggregation, redistribution, and AI training (Adzuna, Careerjet free, LoopCV, Remotive, Arbeitnow, The Muse).
- **Copyright in descriptions:** full description text is copyright-protected employer content; storing/reproducing it requires a grant.
- **EU database rights:** structured collections may attract sui generis database rights; a systematic extraction right can exist even where individual facts are free.
- **GDPR:** job postings can include recruiter contact details (personal data); Meridian is an independent controller and is responsible for lawful basis, notices, and deletion requests.
- **robots.txt / anti-bot:** respect robots.txt and rate limits; scraping may breach ToS even where not illegal.
- **Attribution:** many sources require credit + link-back (Adzuna, Remotive, Remote OK, Job Market Finland, USAJOBS).
- **Retention/deletion:** Adzuna and The Muse require removal on termination; NAV requires removing inactive ads; USAJOBS requires credit + no false endorsement.
- **Scraping is NOT automatically permitted.** Treat all scraping routes as legal risk requiring review.

## 7. Recommendation

Default to **L1 + L2 + L6 (link-out)** for most sources: store **metadata**, display a **summary**, and **link users to the original posting** to apply. Store **full descriptions (L3)** only where a source explicitly grants it (USAJOBS, Sweden JobTech, Norway NAV, and ATS feeds **pending terms review**). Do **not** redistribute (L6) without an explicit grant.

**NOT legal advice.** Engage qualified counsel per jurisdiction before production.
