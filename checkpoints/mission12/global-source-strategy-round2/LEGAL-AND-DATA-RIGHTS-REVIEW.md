# Mission012 — Legal and Data-Rights Review (Round-2 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified terms; original 2026-11-21. **READ-ONLY research and planning. Not legal advice.** A qualified attorney must review before any production collection.

## 1. Six-level use taxonomy

Each source is assessed against six distinct levels of use. A source that satisfies one level does **not** automatically satisfy the others:

1. **Discover** — technical ability to retrieve the data.
2. **Store structured metadata** — persistent storage of structured fields.
3. **Store full descriptions** — persistent storage of full job text.
4. **User-facing display** — showing listings to end users.
5. **Reproduce** — reproducing content beyond display.
6. **Redistribute / sublicense** — providing the data or derived content to third parties.

Permission at each level is recorded in the CSV as `Yes` / `No — prohibited` / `Unclear` / `Conditional` (Round-2 semantics).

## 2. Three supply categories (Round-2)

| Category | Definition | Count |
|----------|-----------|-------|
| **A — Legally cleared** | Commercial access, storage, display and redistribution permissions **supported by authoritative evidence**. | **3** |
| **B — Conditional supply** | Requires written approval, a commercial licence, a partner agreement, employer-specific permission, or additional legal clarification. | **18** |
| **C — Technical potential** | Publicly accessible or technically discoverable, but commercial storage/display/redistribution rights **not established**. Usable for technical discovery research only. | **28** |

**Category C sources must not be counted as legally cleared production supply.**

## 3. Category A — legally cleared supply (3 sources)

For each, the exact permissions are specified. A general open licence is **not** assumed to override third-party content or personal-data restrictions.

### 3.1 USAJOBS (OPM) — open licence
- **Permitted:** Public Data may be copied, stored, reformatted, adapted, analyzed, published, redistributed and used for lawful commercial or non-commercial purposes without prior OPM approval.
- **Licence basis:** open licence (44 U.S.C. §§ 3502, 3506(b)(6)); terms revised Oct 2026.
- **Conditions:** credit USAJOBS; link to official announcement; do not imply OPM endorsement; no applicant PII.
- **All six levels:** `Yes` (subject to the above).

### 3.2 Sweden JobTech / Platsbanken — CC0 1.0
- **Permitted:** the job ads data is published under **CC0 1.0** (public domain); commercial reuse and redistribution explicitly permitted; no attribution required (attribution supplied voluntarily).
- **Caveat:** CC0 covers the **dataset** as published by JobTech. Third-party content embedded in individual ads, and any personal data, are not assumed to be CC0-cleared.
- **All six levels:** `Yes`.

### 3.3 NAV / Arbeidsplassen (Norway) — contractual API terms (NOT MIT) — Round-2 correction
**The job data is governed by NAV's contractual API terms, not an MIT licence.** Re-examined from:
- `https://navikt.github.io/pam-stilling-feed/` (API documentation / code repository)
- `https://arbeidsplassen.nav.no/vilkar-api` (terms of use)

**Actual permission (free of charge):** consumers may **republish and display** received job advertisements in their services, and/or use them for **statistical/analytical purposes**.

**Mandatory obligations:**
1. Immediately remove inactive/deleted ads from the results list.
2. Immediately update changed ads.
3. Direct deep-link to the employer application function (application function deep-linking).
4. Comply with applicable personal-data legislation (separate controllers; Norwegian Personal Data Act, LOV-2018-06-15-38); honor data-subject rights; limit storage time.
5. Consumer registration and written acceptance of the terms (private Bearer JWT token; a rotating public token exists for experiments).

**Licence distinction:** any open-source licence (e.g. MIT) on the `pam-stilling-feed` repository governs only the **code/documentation**, **not** the job data. **The MIT claim is removed.**

**Permissions per level:**
| Level | NAV permission |
|-------|----------------|
| Discover | `Yes` (JWT-authenticated) |
| Store structured metadata | `Yes` (required to honor removal/update obligations) |
| Store full descriptions | `Yes` (feed includes full ad content; storage required to comply) |
| User-facing display | `Yes` (explicitly — "vise … på sine tenester") |
| Reproduce / republish | `Yes` (explicitly — "republisere") |
| Redistribute | `Yes` (republish in own service); bulk sublicensing to third parties not addressed |
| AI processing | `Conditional` — statistical/analytical use explicitly permitted; AI/ML enrichment not explicitly named, reasonably covered — **confirm with NAV** |

**No unrestricted use of contact information or personal data may be inferred.** Contact fields must be handled under the personal-data obligations and removed for inactive ads.

**Classification:** NAV **remains VERIFIED COMMERCIAL ACCESS / Category A** — the terms explicitly grant republish/display/analytical use free of charge with no commercial-use restriction. Registration is an access prerequisite, not a discretionary approval.

## 4. Category B — conditional supply (18 sources)

Each source requires a stated condition before production collection begins:

| Source | Condition required |
|--------|--------------------|
| Adzuna | Written commercial licence (beyond 14-day evaluation trial); snippet-only; remove data on termination. |
| Jooble | Commercial/bulk redistribution terms not published — obtain written terms/approval. |
| Careerjet | Paid Job Data API (free API prohibits storage/commercial/AI use). |
| JobKorea | Key on request; redistribution per agreement — obtain written terms. |
| Job Market Finland | Written **KEHA** approval mandatory (forwarding to third parties / dataset-based software prohibited without it). |
| CleanJobData | Enterprise licence for redistribution/resale/public AI training (Starter/Pro allow own-DB sync + own job board). |
| Indeed | No public read API; requires a negotiated partner/closed-platform agreement. |
| LinkedIn | No public read API; requires a negotiated partner/closed-platform agreement. |
| ZipRecruiter | Affiliate/partner program only; no data licence — requires agreement. |
| iCIMS | Partner program only (no public self-serve API) — requires agreement. |
| Jobvite | Per-customer XML feed opt-in — requires employer/customer permission. |
| StepStone | Partner-only feeds (write-side) — requires partner agreement. |
| InfoJobs | Partner-only — requires agreement. |
| Naukri | No public API; scraping prohibited by ToS — requires agreement. |
| SEEK / JobStreet | SEEK API posts only; no listing read — requires partner agreement. |
| Saramin | Terms prohibit resale/fee-charging/derivative products — requires a commercial licence to use commercially. |
| Mynavi / 51job / Zhaopin | No known public API — requires agreement / legal clarification. |
| LoopCV | Personal/non-commercial use only; commercial use prohibited — requires a commercial licence. |

## 5. Category C — technical potential (28 sources)

Publicly accessible or technically discoverable, but commercial storage/display/redistribution rights **not established**. These may be used for **technical discovery research only** and **must not** be counted as legally cleared production supply. Examples: Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Teamtailor, Personio, Workday, Oracle Recruiting (ATS, employer-published, rights unclear); Arbeitnow, RemoteOK, Remotive, JSearch, WeWorkRemotely, Jobicy, Working Nomads, Talent.com, Reed, the regional boards (MyCareersFuture, Bayt/GulfTalent, Computrabajo), Apify (inherits source ToS), SEPE, Jobindex (unverified).

**For ATS sources specifically**, distinguish: public technical access (often Yes) ≠ employer authorization (not established) ≠ commercial storage (unclear) ≠ user-facing display (unclear) ≠ redistribution (unclear). **Public availability of an employer's job board does not grant commercial redistribution rights.**

## 6. The "strongest rights" claim — qualified

The claim that **public ATS feeds are the strongest rights position** is **not supported**. Publicly accessible data does **not** automatically grant commercial redistribution rights. ATS feeds are **public but rights-unclear** (Category C) unless an employer-specific permission is obtained. The genuinely strongest rights positions are the **Category A** sources with explicit grants (USAJOBS open licence, Sweden CC0, NAV contractual terms).

## 7. Redistribution breakdown (Round-2)

| Redistribution permission | Count |
|--------------------------|-------|
| Verified (`Yes`) | 3 |
| Explicitly prohibited (`No — prohibited`) | 10 |
| Conditional | 4 |
| Unclear | 32 |

The 46 non-verified sources are **not** all "unresolved": 10 are explicitly prohibited and 4 are conditional.

## 8. Limitations

- Classifications reflect **research**, not provider-approved contracts.
- **Not legal advice.** Verify all terms before production.
- Personal-data obligations (GDPR, Norwegian Personal Data Act, etc.) apply independently of the source licence and are **not** fully resolved here.
- **Mission012 is NOT claimed complete or accepted.**
