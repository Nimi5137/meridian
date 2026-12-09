# Mission012 — Assumptions and Limitations (Round-2 corrected)

**Research execution date:** 2026-12-06 (UTC). Labels: **[V]** verified from a cited source; **[A]** modeled assumption; **[U]** unknown / not established.

## 1. Facts [V]

- **49 sources** inventoried; status totals: VERIFIED COMMERCIAL ACCESS 3; AVAILABLE, APPROVAL REQUIRED 6; PUBLIC ACCESS, RIGHTS UNCLEAR 26; RESTRICTED 12; UNVERIFIED 2.
- **Supply categories:** A — Legally cleared 3; B — Conditional supply 18; C — Technical potential 28.
- **NAV job data is governed by contractual API terms, NOT MIT.** Republish/display/statistical-analytical use permitted, free of charge, with mandatory removal/update/deep-link/personal-data/registration obligations. [navikt.github.io/pam-stilling-feed; arbeidsplassen.nav.no/vilkar-api]
- **USAJOBS** — open licence (44 U.S.C. §§ 3502, 3506(b)(6)); redistributable with credit. [developer.usajobs.gov]
- **Sweden JobTech** — CC0 1.0; commercial reuse/redistribution permitted. [jobtechdev.se]
- **Permission semantics:** Yes / No — prohibited / Unclear / Conditional.

## 2. Assumptions [A]

- **Overlap rate (0.55)** and **freshness retention (0.65)** are modeled assumptions with sensitivity ranges, **not measured**. They drive all technical volume scenarios.
- **Technical scenario gross volumes** (0.45M / 1.94M / 4.2M) are modeled, not measured.
- **1M required gross (~3.42M central; ~2.2M–5.2M range)** derived from the central yield 0.2925.
- **Cost figures** are [V] list prices where cited and [A] modeled estimates otherwise; provider quotes are **unquoted estimates**.
- **No volume is assumed for USAJOBS, NAV or JobTech** — legally cleared volume is **unquantified** pending measurement.

## 3. Unknowns [U]

- **Legally cleared active-unique volume** for the three Category A sources (not established; must be measured).
- **Redistribution/sublicensing** permission for all 46 non-verified sources (10 prohibited, 4 conditional, 32 unclear).
- **NAV AI-processing** permission (Conditional — analytical-use clause; confirm with NAV).
- **Last-verified date = unknown** for InfoJobs, SEPE, JobKorea, Jobindex.
- **Personal-data transfer mechanics** for NAV and other sources (GDPR / Norwegian Personal Data Act) — not fully resolved.
- **Closed-platform partnership** availability for Indeed, LinkedIn, SEEK, StepStone, iCIMS.

## 4. Limitations

- Classifications reflect **research**, not provider-approved contracts. **Not legal advice.**
- No live crawl or real listing acquisition was performed (read-only constraint).
- **No empirical validation** of overlap/freshness/volume is claimed.
- The blended overlap rate is a simplification; true multi-source duplicate structure is unknown.
- **Mission012 is NOT claimed complete or accepted. No implementation has been started.**
