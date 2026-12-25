## Verified implementation update — 2026-12-19

This section supersedes stale implementation statements below where they conflict. It records repository/CI evidence, not live staging verification.

### What has changed since the original Mission013 sequencing note

- **M011 email integration now exists in code.** A Nodemailer SMTP sender, SMTP readiness gate, per-category user preferences, explicit opt-in enforcement for proactive match alerts, confirmed-Auth-email recipient resolution, idempotent notification persistence and a signed-in Activity centre are merged into the non-production feature branch (PRs #55, #57, #59 and #60). The SMTP sender remains best-effort: there is no durable email outbox/retry state, and no controlled-inbox staging delivery has been verified.
- **M009 has a durable proactive matching implementation in review.** PR #42 adds per-user lease-fenced cursors, bounded keyset discovery, confirmed-profile eligibility, deterministic matching, idempotent notifications and explicit disabled/dry-run/live gates. Its exact latest head passed the full GitHub Actions CI run on 2026-12-19. It remains a draft stacked on PR #41; neither its migration nor live matching has been deployed or enabled.
- **M012 has a permission-gated Workable adapter.** PR #58 is merged, but commercial use remains disabled by default and no Workable account was registered or queried. PR #61 adds the legacy job-search filter mapping and is still undergoing CI at the time of this update. No live Workable ingestion or commercial permission is claimed.
- **CV scanning has a tested deployment design, not a live service.** The authenticated Cloud Run gateway and restricted parser/gateway container smoke tests are in CI. These tests use synthetic/fake services and do not prove a deployed Cloud Run gateway, current ClamAV signatures, or a full staging upload/extraction journey.
- **M013 remains incomplete.** The staging runbook still requires real authenticated checks for Supabase Auth, AI providers, an approved job source, Stripe test mode, OAuth, SMTP delivery, scanner/parser and browser journeys. CI success is not a substitute for these checks.

### Updated sequencing

Implementation can proceed in parallel where it is safe and does not activate unapproved integrations. The earlier blanket recommendation to hold all M012/M011/M009 code work until M013 is live-verified is therefore too restrictive. The correct distinction is:

1. Continue building and testing isolated code slices on non-production branches.
2. Keep provider activation, live ingestion, notification delivery, migrations and service deployment behind their documented approval and staging gates.
3. Complete M013 live verification before inviting beta users or treating any integration as operational.
4. Keep M009 live matching disabled until the dependency PRs, migration governance, subscription entitlements and staging dry-run review are complete.
5. Keep Workable commercially disabled until written permission for Meridian's intended collection, retention, enrichment and display is recorded.

### Current evidence and blockers

| Area | Evidence | Still required |
| --- | --- | --- |
| M011 notifications | PRs #55, #57, #59, #60 merged; PR #60 CI passed | Controlled staging inbox delivery, durable outbox/retries, scheduling and delivery observability |
| M009 proactive matching | PR #42 latest CI passed | PR #41 dependency/review, migration governance and authorized staging verification; live gates remain off |
| M012 Workable | PR #58 merged; PR #61 filter integration in CI | Written commercial permission, account onboarding and bounded live ingestion |
| CV security | Parser and gateway container checks passed in CI | Deploy staging services, verify real signatures/EICAR, parser reachability and complete synthetic upload flow |
| M013 integrations | Runbook and code-level hardening exist | Authenticated staging tests across providers and browser journeys |

**No production service, production database, production setting, live notification, external application or Workable account was changed or activated by these code changes.** The separate migration-governance discrepancy documented in Mission008 remains an approval gate for hosted database actions.

---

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
