# Mission013 — Mission Roadmap Update

How the **verified integration state** from Mission013 affects the recommended
sequence for **M012, M011, M009, M010, M014**. This document **does not**
start or implement any of them; it only updates the sequencing rationale with
Mission013's evidence.

## Baseline sequence (from Mission008)

`M013 → M012/M011 → M009/M010 → M014`, with M014 cross-cutting/parallelizable,
and **M013 first** because everything depends on verified providers.

## What Mission013 actually established

1. **M013's premise is confirmed but not yet satisfied.** Mission013 was
   intended to *verify* integrations live. It found that **no integration can
   be verified live in the current environment** — none is configured and
   external egress is blocked. The integration code is high quality and
   fail-closed, and the CV boundary protocol is verified locally, but
   **certified live operation is still outstanding.**
2. **The gating dependency is now sharper.** Every downstream mission
   (M012 discovery, M011 communication, M009 agent, M010 submission, M014
   ops) depends on a working, verified integration substrate. Mission013 shows
   that substrate is **code-complete but not yet environment-verified**.
3. **The CV boundary is locally verified but not deployed.** Scanner/parser
   sockets are absent; uploads/extraction correctly fail closed. This blocks
   the CV-dependent parts of M009/M010/M014 until the services are deployed.

## Revised sequencing recommendation (still M013-first)

The recommended **order does not change** — M013 remains first — but the
**content of M013 must be completed in a configured staging environment**
before the sequence can advance. Concretely:

| Mission | Original role | Effect of Mission013's findings | Recommendation |
| --- | --- | --- | --- |
| **M013** (Provider/Integration Live Hardening) | First; blocks everything | **Incomplete as delivered.** Live verification could not be performed (no creds/egress). Code inspection + local CV-boundary tests are done; **live verification is still required.** | **Re-run/complete M013 in a configured staging environment** (Supabase, AI, CV scanner/parser, OAuth, Stripe test-mode, job boards). M013 cannot be declared complete until live tests are executed and recorded. |
| **M012** (Global Job Discovery & Enrichment) | Substrate for the agent | Depends on **verified job-board connectors** and a working ingestion worker + Supabase. Mission013 confirmed connector code is correct but **live board access is unverified**. | **Hold.** M012 should not begin its global-expansion work until M013 verifies at least one connector live end-to-end against staging. |
| **M011** (Communication & Notifications) | Substrate for agent/submission | Requires an **email provider**, which does **not exist in the codebase** (Mission013 confirmed no SMTP/email code). Also depends on M013's verified sending path. | **Blocked on a new integration.** M011 needs an email-delivery integration to be implemented first (a feature gap, not part of M013's permitted changes). Sequence it after the email provider exists and M013 verifies delivery in staging. |
| **M009** (Proactive Agent Core) | Core product promise | Depends on M012 (discovery) + M011 (communication) + M013 (verified providers). Mission013 confirms none of those substrates is live-verified. | **Hold.** Do not start until M012/M011/M013 are live-verified. |
| **M010** (Application Submission) | Promise items 5–7 | Depends on M011 (status) + M013 (verified providers) + CV boundary for document handling. | **Hold.** Do not start until M013 verifies providers live and the CV boundary is deployed. |
| **M014** (Privacy, Legal & Operations Readiness) | Cross-cutting; blocks public launch | Mission013 confirmed **no structured logging/monitoring/alerting** exists (only `console.error`), and the dependency vulnerability (`cross-spawn`) remains unfixed. M014 is the natural owner of these. | **Can proceed in parallel on the governance/privacy/ops items** that do not depend on live providers, but its `npm audit clean` acceptance criterion depends on a controlled dependency update (separate authorization), and its monitoring/alerting work is independent of live integration tests. |

## Key conclusions for sequencing

- **M013 must be completed for real (live) before M012/M011/M009/M010.** The
  Mission013 evidence package is ready for independent review, but it
  **documents that live verification is still outstanding** — it does not
  certify the integrations.
- **M011 has an additional prerequisite:** an email-delivery integration must
  be implemented (none exists). This is a new integration, which Mission013
  was explicitly **not** authorized to add.
- **M014 can partially proceed in parallel** on privacy/legal/ops items, but
  its "integrations verified / `npm audit` clean" criteria remain gated on
  M013 completion and a separate dependency-update authorization.
- **The migration-discrepancy governance gate remains open** and is a
  separate prerequisite for any hosted-database action; it is not part of any
  numbered mission and requires explicit authorization.

## Scope guard

This update recommends **sequencing only**. No mission was started or
implemented. Mission013 did not modify migrations, the hosted database, Stripe
billing, or production state, and did not preserve-or-alter the accepted
Mission006/Mission007 work beyond confirming it is intact.
