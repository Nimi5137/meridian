# Mission012 — Assumptions and Limitations (Round-3 corrected)

**Research execution date:** 2026-12-06 (UTC). Labels: **[V]** verified from a cited source; **[A]** modeled assumption; **[U]** unknown / not established.

## 1. Facts [V]

- **49 sources** inventoried; status totals: VERIFIED COMMERCIAL ACCESS 3; AVAILABLE, APPROVAL REQUIRED 6; PUBLIC ACCESS, RIGHTS UNCLEAR 26; RESTRICTED 12; UNVERIFIED 2.
- **Supply categories:** A — Legally cleared 3; B — Conditional supply 18; C — Technical potential 28.
- **NAV job data is governed by contractual API terms, NOT MIT.** Republish/display on own services and statistical/analytical use permitted, free of charge, with mandatory removal/update/deep-link/personal-data/registration obligations. [navikt.github.io/pam-stilling-feed; arbeidsplassen.nav.no/vilkar-api]
- **NAV permission split:** user-facing republication on own service `Yes`; third-party sublicensing/redistribution `Unclear`; AI processing `Conditional`.
- **NAV onboarding:** written acceptance of terms + private-token registration are **prerequisites**, **not** discretionary commercial approval.
- **USAJOBS** — open licence (44 U.S.C. §§ 3502, 3506(b)(6)); redistributable with credit. [developer.usajobs.gov]
- **Sweden JobTech** — CC0 1.0; commercial reuse/redistribution permitted. [jobtechdev.se]
- **Permission semantics:** Yes / No — prohibited / Unclear / Conditional. **Onboarding semantics:** Yes / No / Unclear.

## 2. Assumptions [A]

- **Overlap rate (0.55)** and **freshness retention (0.65)** are modeled assumptions with sensitivity ranges, **not measured**.
- **All gross-volume figures** (0.45M / 1.94M / 4.2M) are **hypothetical planning assumptions** with no source-specific evidence — **not estimates of actual available listings**.
- **1M required gross (~3.42M central; ~2.2M–5.2M range)** derived from central yield 0.2925.
- **Cost figures** are [V] list prices where cited and [A] modeled estimates otherwise; provider quotes are **unquoted estimates**.
- **No volume is assumed for USAJOBS, NAV or JobTech** — legally cleared volume is **unquantified** pending measurement.

## 3. Unknowns [U]

- **Legally cleared active-unique volume** for the three Category A sources (not established; must be measured).
- **Operational eligibility** for **all** sources (Meridian has not registered/authenticated with any source).
- **Production verification** for **all** sources (no production collection has occurred).
- **NAV AI-processing scope** (Conditional — analytical-use clause; confirm with NAV before enrichment).
- **NAV third-party sublicensing/redistribution** (Unclear).
- **Redistribution/sublicensing** permission for all non-verified sources.
- **Last-verified date = unknown** for InfoJobs, SEPE, JobKorea, Jobindex.
- **Personal-data transfer mechanics** for NAV and other sources (GDPR / Norwegian Personal Data Act) — not fully resolved.
- **Closed-platform partnership** availability for Indeed, LinkedIn, SEEK, StepStone, iCIMS.

## 4. Limitations

- Classifications reflect **research**, not provider-approved contracts. **Not legal advice.**
- **Legal permission ≠ operational eligibility ≠ production verification.** A source with established legal permission is not operationally ready until onboarding is complete and production is verified.
- No live crawl or real listing acquisition was performed (read-only constraint).
- **No empirical validation** of overlap/freshness/volume is claimed.
- The blended overlap rate is a simplification; true multi-source duplicate structure is unknown.
- **Mission012 is NOT claimed complete or accepted. No implementation has been started.**
