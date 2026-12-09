# Mission012 — Research Methodology (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC). This documents how the corrected strategy was produced. **READ-ONLY** — no application code, tests, dependencies, migrations, hosted Supabase, Stripe, env/secrets, deployment, or crawls were touched.

## 1. Method

1. **Read-only repository inspection.** Reviewed `src/lib/jobs/*` (normalize, dedupe, lifecycle, enrichment, pipeline, sources, source-registry, connectors, store-supabase, worker, observability), `scripts/ingestion-worker.ts`, the proposed lifecycle migration, and the durable-queue migration — to assess the actual architecture and separate **implemented** from **verified**.

2. **Fresh web research (2026-12-06).** Re-examined the flagged providers and re-verified classifications using **provider-primary** sources (terms of service, legal terms, API docs, pricing pages):
   - **Adzuna** — API Terms of Service (licence required after 14-day trial).
   - **Reed** — developer portal + website policies (commercial copying barred; API terms thin).
   - **The Muse** — API V2 Terms of Use (limited, revocable, non-sublicensable; no cloning).
   - **Aggregators** — LoopCV Terms (non-commercial only), JobsPipe Terms (no bulk redistribution), CleanJobData Enterprise (redistribution needs Enterprise).
   - **Nordic official APIs** — JobTech (Sweden, CC0), NAV (Norway, MIT), Job Market Finland (KEHA; no forwarding to third parties).
   - **USAJOBS** — current API Terms (open licence; redistributable).
   - **Careerjet, Jooble, Saramin** — FAQs / API terms / usage cautions.

3. **Per-source structured capture.** For each of **49 sources**, captured the original fields plus the seven-permission breakdown and evidence fields. Output: `SOURCE-ACQUISITION-INVENTORY.csv`.

4. **Status re-classification.** Applied one standard: a public endpoint, developer key, API docs page, or paid subscription is **not** by itself proof of commercial redistribution rights. Demoted sources whose permissions were not established; promoted/confirmed the genuinely rights-clear sources.

5. **Coverage model rebuild.** Adopted a single transparent formula and recomputed all three scenarios; corrected the realistic-scenario arithmetic inconsistency and added sensitivity ranges.

6. **Economics rebuild.** Separated one-time (initial) costs from recurring monthly run-rate; aligned scenario definitions and totals with the executive summary.

7. **Legal/architecture correction.** Qualified the ATS "strongest rights" claim and the "production-ready" claim; added the six-level use taxonomy and the verification-level distinction.

## 2. Research-date discipline

Four distinct dates are distinguished:

- **Research execution date:** 2026-12-06 (UTC) for the correction round (fresh web research). 2026-11-21 for the original session.
- **Provider page publication/update date:** where the source states one (e.g., Job Market Finland terms updated 25.3.2026; USAJOBS terms revised Oct 2026).
- **Access date:** the date a page was retrieved (recorded per-source as `last_verified_date`).
- **Evidence-package generation date:** 2026-12-06.

**No research date was invented.** Where a source's terms/price could not be established, `last_verified_date` is marked `unknown` and the source flagged for re-verification (InfoJobs, SEPE, JobKorea, Jobindex).

## 3. Evidence standards

- **Primary legal evidence preferred** (terms, legal docs, API references, pricing pages).
- **Third-party technical articles** may supplement but do **not** substitute for primary legal evidence.
- **Broken, irrelevant, speculative, or unsupported citations** were removed or corrected.
- **Provider listing counts** are treated as marketing claims, not unique accessible active listings.

## 4. What was NOT done (read-only compliance)

- No application source, dependencies, package files, or tests modified.
- No migrations applied or modified; no hosted Supabase accessed or modified.
- No Stripe/billing/auth/env/secrets/production config changed.
- No deployment, publish, push, merge, or release.
- **No crawls, scraping, or real job-listing collection.**
- No external accounts created, subscriptions purchased, or provider terms accepted.
- No other mission started.
- **Mission012 is NOT claimed complete or accepted.**

## 5. Validation

Structural validation of the CSV and a consistency scan across the package are recorded in `VALIDATION-EVIDENCE.md`.
