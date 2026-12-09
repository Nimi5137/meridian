# Mission012 Phase 3 — Legal & Access Matrix

**Date:** 2026-12-06. Source classifications are taken from
`docs/mission12/LEGAL-AND-DATA-RIGHTS-REVIEW.md` §3 (Category A) and
`docs/mission12/SOURCE-BIBLIOGRAPHY.md` (entries 20–21, 44–45, 46–48), which
were produced in Mission012 Phase 2 and are preserved untouched.

## Summary matrix

| Source | Access | Licence / terms | User-facing republication | AI processing | Enrichment in this mission |
| --- | --- | --- | --- | --- | --- |
| **Sweden JobTech / Platsbanken** | Public API, no key | CC0 1.0 (dataset) | Yes | Yes | **Allowed** — enters normal AI enrichment |
| **USAJOBS (OPM)** | Public API, API key + contact email required | Open licence (44 U.S.C. §§ 3506(b)(6); terms revised Oct 2026) | Yes | Yes | **Allowed** — enters normal AI enrichment |
| **Norway NAV / Arbeidsplassen** | Feed API, Bearer JWT (registration + written acceptance required) | Contractual terms of use (NOT MIT) | Yes (own service) | **Conditional** | **FORBIDDEN in code** — never enters AI enrichment |

## Per-source detail

### Sweden JobTech — CC0 1.0
- Dataset published under **CC0 1.0** (public domain); commercial reuse and
  redistribution explicitly permitted; no attribution required.
- Caveat: CC0 covers the **dataset** as published; third-party content embedded
  in individual ads and any personal data are not assumed CC0-cleared.
- **AI processing: Yes.** Sweden listings may enter the normal AI enrichment
  path. The adapter preserves all source fields and never fabricates salary,
  language, or employment type.

### USAJOBS — open licence
- Public Data may be copied, stored, reformatted, adapted, analyzed, published,
  redistributed and used for lawful commercial/non-commercial purposes without
  prior OPM approval.
- Conditions: credit USAJOBS; link to the official announcement; do not imply
  OPM endorsement; no applicant PII.
- **AI processing: Yes.** USAJOBS listings may enter the normal AI enrichment
  path. Credentials (API key + contact email) are required and are redacted
  from all error surfaces.

### Norway NAV — contractual terms (NOT MIT)
- Legal permission: consumers may **republish and display** received job ads on
  their **own services** and/or use them for **statistical/analytical**
  purposes, free of charge.
- Mandatory conditions: **immediate removal** of inactive/deleted ads;
  **immediate update** of changed ads; direct deep-link to the employer
  application function; personal-data compliance (Norwegian Personal Data Act
  LOV-2018-06-15-38); consumer **registration + written acceptance + private
  Bearer JWT** token. No unrestricted use of contact info or personal data.
- **AI processing: Conditional.** NAV's analytical-use permission does **not**
  expressly cover generative-AI/LLM enrichment. AI inference/enrichment is
  distinct from model training; permission for one does not grant the other.
- **Enforcement in this mission:** because NAV's AI-processing scope is not
  confirmed, NAV listings are **prohibited from AI enrichment in code** (see
  `NAV-AI-RESTRICTION.md`). NAV remains fully usable for permitted non-AI
  ingestion (acquire → store → display, honoring removal/update obligations).

## Operational status (honest boundary)

- **None of the three sources is operationally activated or production-verified
  in this mission.** No live API calls were made; all tests use mocked
  transports and local synthetic fixtures.
- New sources are **disabled by default** and require explicit operator
  configuration (schedule enabled + credentials where required) before any
  fetch runs. Nothing crawls on application start.
- Per-source readiness for a **separately authorized live smoke test** is
  recorded in `KNOWN-LIMITATIONS.md` and the executive report.
