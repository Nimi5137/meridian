# Mission012 — Legal and Data-Rights Review (Round-3 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified terms; original 2026-11-21. **READ-ONLY research and planning. Not legal advice.** A qualified attorney must review before any production collection.

## 1. Six-level use taxonomy

Each source is assessed against six distinct levels. Satisfying one level does **not** automatically satisfy the others:

1. **Discover** — technical ability to retrieve.
2. **Store structured metadata** — persistent storage of structured fields.
3. **Store full descriptions** — persistent storage of full job text.
4. **User-facing display** — showing listings to end users.
5. **Reproduce / republish** — reproducing ad content on your own service.
6. **Redistribute / sublicense** — providing data or derived content to third parties.

Permission at each level is recorded as `Yes` / `No — prohibited` / `Unclear` / `Conditional`.

## 2. Three supply categories

| Category | Count | Definition |
|----------|-------|-----------|
| **A — Legally cleared** | **3** | Commercial access, storage, display and republication permissions **supported by authoritative evidence**. |
| **B — Conditional supply** | **18** | Requires written approval, a commercial licence, a partner agreement, employer permission, or legal clarification. **Not guaranteed obtainable.** |
| **C — Technical potential** | **28** | Publicly/technically accessible, but commercial rights **not established**. Discovery research only. |

**Category C must not be counted as legally cleared production supply.** The 12 RESTRICTED Category B sources require a **future partner agreement or new licence that is not secured and not guaranteed**.

## 3. Category A — legally cleared (3 sources)

### 3.1 USAJOBS (OPM) — open licence
- **Permitted:** Public Data may be copied, stored, reformatted, adapted, analyzed, published, redistributed and used for lawful commercial/non-commercial purposes without prior OPM approval (44 U.S.C. §§ 3502, 3506(b)(6); terms revised Oct 2026).
- **Conditions:** credit USAJOBS; link to official announcement; do not imply OPM endorsement; no applicant PII.
- **User-facing republication: `Yes`; third-party redistribution: `Yes`; AI processing: `Yes`.**

### 3.2 Sweden JobTech / Platsbanken — CC0 1.0
- **Permitted:** job ads data published under **CC0 1.0** (public domain); commercial reuse and redistribution explicitly permitted; no attribution required.
- **Caveat:** CC0 covers the **dataset** as published; third-party content embedded in individual ads and any personal data are not assumed CC0-cleared.
- **User-facing republication: `Yes`; third-party redistribution: `Yes`; AI processing: `Yes`.**

### 3.3 NAV / Arbeidsplassen (Norway) — contractual API terms (NOT MIT)

Authoritative sources: `https://navikt.github.io/pam-stilling-feed/` (docs/repo) and `https://arbeidsplassen.nav.no/vilkar-api` (terms).

**Three distinct concepts (Round-3):**

| Concept | Status |
|---------|--------|
| **Legal permission** | Consumers may **republish and display** received job ads on their **own services** and/or use them for **statistical/analytical** purposes. Free of charge. Job data is **NOT MIT-licensed**; any repo licence governs code/docs only. |
| **Operational eligibility** | **NOT verified.** No evidence Meridian has registered, accepted the terms, or obtained a production private token. (A rotating public token exists for experiments; a private token requires registration + written acceptance.) |
| **Production verification** | **NOT verified.** No production authentication or listing collection has occurred. |

**Permission split (Round-3):**

| Level | NAV permission |
|-------|----------------|
| User-facing republication/display on Meridian's own service | **`Yes`** — explicitly permitted, subject to conditions |
| Third-party sublicensing / bulk transfer / redistribution outside own service | **`Unclear`** — not established by the terms |
| Store structured metadata / full descriptions | `Yes` (required to honor removal/update obligations) |
| AI processing | **`Conditional`** — statistical/analytical use explicit; generative-AI/LLM enrichment **not expressly named** |

**Mandatory conditions:** immediate removal of inactive/deleted ads; immediate update of changed ads; direct deep-link to the employer application function; personal-data compliance (separate controllers; Norwegian Personal Data Act LOV-2018-06-15-38); consumer registration + written acceptance + private Bearer JWT token. **No unrestricted use of contact info or personal data.**

**AI distinction:** NAV's analytical-use permission does **not** expressly cover generative-AI/LLM enrichment. **AI inference/enrichment is distinct from model training; permission for one does not grant the other.** Until NAV's AI-processing scope is confirmed, NAV **may be used for permitted activities but must not be sent through AI enrichment without the required clarification.**

**Classification:** NAV remains **VERIFIED COMMERCIAL ACCESS / Category A** for **legal permission**, but is **NOT** described as operationally activated or production-verified. NAV is **not** cleared for the complete acquire → store → AI-enrich → display workflow until AI-processing scope is confirmed.

**The 3 Category A sources are not uniformly cleared for the full workflow:** USAJOBS and Sweden JobTech are cleared for acquire/store/AI-enrich/display per their licences; **NAV is cleared for acquire/store/display but AI enrichment is `Conditional`**, pending confirmation.

## 4. Category B — conditional supply (18 sources)

Each requires a stated condition. **None is guaranteed obtainable.**

| Source | Condition |
|--------|-----------|
| Adzuna | Written commercial licence (beyond 14-day trial); snippet-only. |
| Jooble | Commercial/bulk terms not published — obtain written terms/approval. |
| Careerjet | Paid Job Data API (free API prohibits storage/commercial/AI). |
| JobKorea | Key on request; redistribution per agreement. |
| Job Market Finland | Written **KEHA** approval mandatory. |
| CleanJobData | Enterprise licence for redistribution/resale/public AI training. |
| Indeed / LinkedIn / ZipRecruiter / iCIMS / Jobvite / StepStone / InfoJobs / Naukri / SEEK / Saramin / Mynavi / LoopCV | RESTRICTED: a **future partner agreement or new licence** would be needed; **not secured and not guaranteed**. |

## 5. Category C — technical potential (28 sources)

Publicly/technically accessible, rights **not established**. **Discovery research only; not legally cleared production supply.** ATS sources specifically: public technical access ≠ employer authorization ≠ commercial storage ≠ user-facing display ≠ redistribution. **Public availability of an employer's job board does not grant commercial redistribution rights.**

## 6. "Strongest rights" claim — qualified

Public ATS feeds are **not** the strongest rights position. Publicly accessible data does **not** automatically grant commercial redistribution rights. The strongest rights positions are the **Category A** sources with explicit grants (USAJOBS open licence, Sweden CC0, NAV contractual terms — with NAV's AI scope still conditional).

## 7. Redistribution / republication summary (Round-3)

| Field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| User-facing republication | **4** | **11** | **28** | **6** |
| Third-party redistribution / sublicensing | **2** | **17** | **28** | **2** |

**4 sources** have explicit user-facing republication permission (USAJOBS, Sweden, NAV, Job Market Finland). **2 sources** have explicit third-party redistribution permission (USAJOBS, Sweden). **NAV's own-service republication is `Yes` but its third-party sublicensing is `Unclear`** — own-service display permission is **not** an unrestricted data redistribution licence.

## 8. Limitations

- Classifications reflect **research**, not provider-approved contracts. **Not legal advice.**
- Personal-data obligations (GDPR, Norwegian Personal Data Act) apply independently and are not fully resolved here.
- **Mission012 is NOT claimed complete or accepted.**
