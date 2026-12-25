# Mission008 — Launch Gap Register

Every identified gap, with severity, user impact, technical impact, dependencies,
recommended resolution and verification criteria. Severity reflects **launch
risk** (user impact × likelihood × blast radius).

**Counts:** CRITICAL 5 · HIGH 8 · MEDIUM 11 · LOW 6 · **Total 30**.


---

## Verified status update — 2026-12-19

This update supersedes older status statements below where they conflict. It records code changes only; it is not evidence of live staging verification or deployment.

- **M011 / C3 — partial code progress:** A Nodemailer-backed SMTP sender already exists in `src/lib/notifications/notifier.ts`. Settings now exposes per-category notification controls and saves the user's complete preference set through the authenticated session client. Accounts with no preference row default to all email categories off; proactive in-app match alerts also require explicit opt-in. Automated tests cover preference parsing, preference persistence/merge, suppression without opt-in and deduplication.
- **Still open:** No staging email delivery or mailbox receipt has been verified. Digest/reminder scheduling, quiet hours/timezone, delivery-state observability, and bounce/complaint handling remain incomplete. No real email was sent by this change.

This update supersedes older status statements below where they conflict. The original gap descriptions remain useful as a record of what was identified, but they are not a current deployment report.

### Completed since the original gap audit

- **Staging database baseline:** 64/64 canonical migrations are applied to the isolated `Meridian Staging` project (`wtvjlrjjwpzfcttkrizu`). Production was not modified.
- **RLS:** all 48 public tables have row-level security enabled.
- **CV storage boundary:** the `career-documents` bucket exists, is private, has a 5 MiB limit, and permits PDF/DOCX MIME types. Rollback-only live SQL tests confirmed owner-prefix access and cross-user denial.
- **Core database isolation:** rollback-only live staging tests passed for profile and agent-conversation isolation, application event triggers, duplicate application rejection, and the per-user AI request limit.
- **Database function grants:** no public SECURITY DEFINER function is executable by `anon`; all 22 authenticated-callable SECURITY DEFINER functions have an `auth.uid()` guard/reference and an explicit empty `search_path`. The remaining SECURITY DEFINER functions are service-role-only or trigger-only. The 22 generic linter warnings remain documented for ongoing review; they are not 22 confirmed vulnerabilities.
- **Dependency risk (M7):** resolved. `cross-spawn` and `minimatch` were updated in `package-lock.json`; `npm audit --audit-level=high` now reports zero vulnerabilities.
- **Profile persistence:** a live staging test exposed and then verified the repair of a missing value in `save_profile_sections`; normalized languages, work authorization and employment preferences now save successfully.
- **Ingestion persistence:** live staging tests exposed and verified fixes for timestamp cast precedence, boolean casting and the `job_id` enrichment variable collision. The lease-fenced batch, provenance and enrichment paths now pass rollback-only SQL tests.
- **CV Storage bypass:** resolved for new writes. Authenticated direct inserts into the private CV bucket are denied; the server action now uses its server-only service-role client only after a clean malware-scan verdict. Scanner/parser deployment remains a separate blocker.
- **M014 / H8 — account export code:** the bounded owner-scoped `/account/export` route now includes normalized profile data, career/application records, agent conversations, notifications, AI task/usage records, billing metadata and user-scoped logs. OAuth token ciphertext and pending OAuth authorization material are explicitly excluded. PR #64 passed full CI. Live staging export/erasure verification, retention policy and legal/privacy review remain open; this is not a claim of completed GDPR compliance.
- **Automated CI:** latest main CI passed lint, all 2,138 tests (132 files), production build, TypeScript typecheck, and npm audit.

### Remaining launch blockers

- **C1 — Proactive agent:** still incomplete. Durable agent conversation/task infrastructure exists, but continuous personalized discovery, feedback learning and autonomous proactive operation are not verified.
- **C2 — Employer submission:** still incomplete. Approval and manual handoff exist; verified automated submission and independent outcome confirmation do not.
- **C3 — Notifications:** in-app notification schema/RPCs exist, but real email delivery and reminder/follow-up scheduling are not verified.
- **C4 — Personalized live opportunity feed:** still incomplete in staging. The database currently has zero job-board configurations and zero job records; a live ingestion run and ranking/feed validation remain required.
- **C5 — Live integrations:** still blocked pending real staging configuration and authenticated tests for Supabase Auth/email, AI, job sources, Stripe, Google and Microsoft OAuth. A Vercel `meridian-staging` project exists and is SSO-protected, but its first deployment failed with `git_info_fail` because the Vercel team has no GitHub App namespace/installation for this repository. A dedicated GitHub `staging` branch exists; connect GitHub and set it as the Vercel project's Production Branch before enabling deployments.
- **H2 — CV security boundary:** authenticated direct writes to the private CV bucket are now denied and the server action writes with the service role only after a clean scanner verdict. Hosted ClamAV/parser services and real upload/extraction still need deployment and adversarial verification. Vercel serverless functions cannot host the original local Unix-socket services. The private TCP refactor for Railway is merged; hosted services and end-to-end validation remain open.
- **H5 — Authenticated browser E2E and concurrency:** still incomplete. Unit/integration tests are not a substitute for browser journeys against a deployed staging app.
- **H6 — Scheduler/monitoring:** scheduled ingestion is opt-in and not verified running; monitoring and alerting still need operational setup.
- **H8 — Privacy/legal:** legal notices, retention policy, provider data-processing review and complete live GDPR export/erasure verification remain necessary.
- **M8 — Accessibility:** still needs broader automated and manual accessibility review.
- **M9 — Structured global job fields:** schema and extraction foundations exist, but real source coverage and completeness across languages, salary and employment type remain unverified.

### Current launch verdict

**Database foundation and code CI are in good shape; Meridian is not production- or beta-ready yet.** The next critical milestone is a staging web deployment with real test credentials, at least one approved job source, and a complete browser-tested user journey. No real user data should be loaded until those checks pass.

## CRITICAL — block both private beta and public launch

### C1. No proactive agent layer
- **User impact:** The product does not behave as a "proactive AI career agent."
  The user must manually initiate every useful action; there is no continuous
  discovery, no agent activity, no feedback loop, no preference learning.
- **Technical impact:** No agent model, no background loop, no conversational
  surface, no preference-learning store. The core promise (items 1–8) is
  undelivered.
- **Dependencies:** Discovery infrastructure (C4/H1), a scheduler (H6), a
  notification channel (C3).
- **Resolution:** Build the agent core: a durable discovery/evaluation loop, an
  agent activity model, a ranked opportunity model, feedback capture and
  preference learning.
- **Verification:** New opportunities appear and are evaluated without manual
  action; agent actions are recorded and visible; feedback measurably changes
  future recommendations.

### C2. No application submission
- **User impact:** Users cannot submit applications through Meridian; they are
  handed off to the employer listing and must apply manually.
- **Technical impact:** No employer-form, email, or browser-based submission; no
  submission verification; no audited submission record. Promise items 5–7
  (prepare, submit, track) are incomplete.
- **Dependencies:** A submission channel (C3 for status communication), employer
  integrations, approval UX (exists).
- **Resolution:** Implement submission (initially browser-assisted with explicit
  user approval), independent result verification, duplicate prevention and a
  persisted submission record.
- **Verification:** A submission is attempted, its result verified, recorded and
  reported — with real evidence (not self-reported only).

### C3. Notification delivery and scheduling are not live-verified
- **User impact:** Users cannot yet rely on timely opportunity alerts, status
  changes, reminders or follow-ups.
- **Technical impact:** The in-app notification RPC and Nodemailer SMTP sender
  exist; Settings now exposes per-category opt-in controls. Proactive match
  alerts require an explicit saved opt-in, resolve only a confirmed Supabase Auth
  email, and gate email on creation of a new idempotent notification row. An
  owner-scoped Activity center now lists the latest 50 notifications and supports
  marking one or all of the signed-in user's items as read.
  Live SMTP delivery, durable email-outbox/retry state, reminder/digest scheduling,
  quiet hours/timezone, delivery-state observability, and bounce/complaint handling
  are not verified or complete.
- **Dependencies:** A staging email provider and test inbox, the agent layer
  (C1), and an operational scheduler (H6).
- **Resolution:** Complete controlled-inbox staging delivery tests, implement
  the remaining scheduling and delivery controls, and add failure visibility.
- **Verification:** A user receives a relevant notification only after opting
  into the applicable channel; preferences and duplicates are handled correctly;
  delivery and failure outcomes are evidenced in staging.

### C4. No ranked, personalized, continuously-updated opportunity feed
- **User impact:** The "discover" surface shows a date-sorted list of whatever
  has been imported — not a ranked, personalized feed.
- **Technical impact:** `/jobs` sorts by date/source; only a "recent matches"
  list. No ranking model, no continuous ingestion (scheduler not deployed), no
  default data.
- **Dependencies:** Discovery coverage (H1), scheduler (H6), matching (exists).
- **Resolution:** Deploy a scheduler; build a ranking/prioritization model over
  matched opportunities with preference weighting.
- **Verification:** The feed is populated without manual action and returns a
  ranked, personalized, refreshed list.

### C5. All external integrations unverified live
- **User impact:** Nothing can be trusted end to end until providers are
  exercised with real credentials.
- **Technical impact:** Supabase auth/SMTP, AI providers, Stripe, job boards and
  Google/Microsoft OAuth have **mock/rollback tests only**; no live call has
  been made in this environment.
- **Dependencies:** Staging environments, credentials, provider accounts.
- **Resolution:** Stand up isolated staging; run live, authenticated end-to-end
  verification of every provider integration.
- **Verification:** Real signup/login, real AI call, real board import, real
  Stripe checkout/webhook and real OAuth connection succeed and are recorded.

## HIGH

### H1. Job discovery is narrow; no global coverage, dedup, or expiry
- **User impact:** Cannot reliably discover opportunities worldwide; only five
  ATS boards, no company career pages, no cross-source dedup, no automatic
  expiry, no salary/employment/language enrichment.
- **Technical impact:** `connectors.ts` supports 5 sources; `${board}:${id}`
  dedup is per-board only; no expiry job; SmartRecruiters descriptions empty.
- **Dependencies:** Approved source list, provider terms, scheduler (H6).
- **Resolution:** Add approved global sources/career-page crawling,
  cross-source dedup, auto-expiry, and description/enrichment completeness.
- **Verification:** A board imports fully with non-empty descriptions;
  cross-source duplicates are deduped; expired listings are auto-flagged.

### H2. CV upload/extraction security boundary not closed
- **User impact:** The CV feature cannot ship safely; uploads can bypass the
  gate via the storage API.
- **Technical impact:** Storage API bypass (S1); scanner/parser not deployed or
  validated (S2); downloads not scanned (S3).
- **Dependencies:** Scanner/parser deployment, security review.
- **Resolution:** Enforce scan/type/size at a trusted boundary; deploy and
  validate parser isolation; review the quarantine design.
- **Verification:** Direct storage writes are rejected; scanner/parser are live
  and adversarially tested.

### H3. Billing/Stripe unverified; refunds missing
- **User impact:** Cannot charge users; refunds cannot be handled.
- **Technical impact:** Stripe code complete but never tested against a real
  account; `refund` handling not implemented; `BILLING_ENFORCE_AI` unverified.
- **Dependencies:** Stripe test/staging account, webhook registration.
- **Resolution:** Test checkout/webhook/portal/cancellation in Stripe test mode;
  implement refund handling and reconciliation.
- **Verification:** Full subscription lifecycle verified in test mode; refunds
  processed and recorded.

### H4. Migration baseline discrepancy
- **User impact:** Database state may not match the approved baseline; risk of
  unreviewed or lost schema changes.
- **Technical impact:** Current 40 migrations (`f7395af0…`) vs historical
  approved 50 (`666b7a52…`).
- **Dependencies:** Database owner / migration history.
- **Resolution:** Reconcile applied migrations vs the approved baseline; do not
  modify migrations during audit.
- **Verification:** Applied migration list matches the approved baseline (or a
  documented, approved reconciliation).

### H5. No authenticated E2E, browser, load or concurrency testing
- **User impact:** Real user flows, multi-user isolation under load, and
  concurrency are unverified.
- **Technical impact:** No E2E framework; tests are unit/integration with
  mocks/rollback; README states concurrency is untested.
- **Dependencies:** Network-enabled staging, test accounts.
- **Resolution:** Add browser E2E and load/concurrency tests; run in staging.
- **Verification:** E2E journeys pass in staging; load/concurrency tests pass.

### H6. No scheduler, observability or monitoring deployed
- **User impact:** Discovery never runs automatically; failures are invisible.
- **Technical impact:** Ingestion requires an external scheduler (GitHub
  workflow disabled); only a read-only readiness page; no alerting.
- **Dependencies:** Scheduler platform, monitoring stack.
- **Resolution:** Deploy a scheduler and monitoring/alerting; verify failure
  visibility.
- **Verification:** Scheduled runs occur and are observable; failures alert.

### H7. AI gateway lacks resilience and cost controls
- **User impact:** A single provider failure breaks AI features; costs are
  unbounded beyond a per-user hourly counter.
- **Technical impact:** No retries, no fallback, no health monitoring, no cost
  caps; usage not billing-grade.
- **Dependencies:** Provider config, cost policy.
- **Resolution:** Add retries/fallback/health monitoring and cost budgets.
- **Verification:** Provider failure degrades gracefully; costs are capped and
  measured.

### H8. Privacy, retention and legal foundation incomplete
- **User impact:** Privacy obligations (access, erasure, retention) and legal
  documents are incomplete; provider data-processing terms unverified.
- **Technical impact:** Export partial/non-transactional; deletion disabled; no
  retention policy; no privacy notice/terms.
- **Dependencies:** Legal/privacy review, provider terms.
- **Resolution:** Author privacy notice/terms; complete export/erasure; define
  retention; verify provider data terms.
- **Verification:** Legal/privacy review passes; export/erasure workflows are
  verified.

## MEDIUM

### M1. Profile completeness and conversational editing missing
- **User impact:** No guidance on profile completeness; no conversational editing.
- **Technical impact:** No completeness engine; `ProfileForm` is a plain form.
- **Resolution:** Add a completeness score/guide; evaluate conversational edit.
- **Verification:** Completeness guidance is accurate; conversational edit
  persists correctly.

### M2. Privacy, agent and autopilot controls remain incomplete
- **User impact:** Users can manage notification categories, but cannot yet
  manage granular privacy, agent permissions or future autopilot controls.
- **Technical impact:** Notification preference controls now exist in Settings;
  broader privacy controls and a complete agent permission model do not.
- **Resolution:** Extend Settings with explicit privacy and agent controls after
  defining the permission model.
- **Verification:** Each control is enforced end to end and covered by
  cross-user and permission-boundary tests.

### M3. Document quality and ATS compatibility unverified
- **User impact:** Generated CVs/cover letters may not be ATS-compatible or
  accurate.
- **Technical impact:** AI drafts with disclaimers only; no grounding
  enforcement; no ATS validation.
- **Resolution:** Validate outputs against ATS expectations; add grounding.
- **Verification:** Generated docs pass ATS parsing checks; grounding verified.

### M4. No structured logging or incident response
- **User impact:** No detection/forensic trail for abuse or failures.
- **Technical impact:** `console.error` only; no structured logs/alerts.
- **Resolution:** Add structured, PII-aware logging and an IR runbook.
- **Verification:** Logs/alerts are produced and the runbook is exercised.

### M5. AI usage observations not billing-grade
- **User impact:** Usage cannot be trusted for billing.
- **Technical impact:** RPCs callable by signed-in users; data can be missing.
- **Resolution:** Treat as observational; add integrity/reconciliation if needed
  for billing.
- **Verification:** Usage is tamper-resistant and reconciled.

### M6. No application-level rate limiting
- **User impact:** Brute-force/abuse possible up to provider limits.
- **Technical impact:** Only the AI hourly counter exists.
- **Resolution:** Add edge/app rate limiting for auth, checkout, upload, etc.
- **Verification:** Abuse attempts are throttled.

### M7. Critical transitive dependency vulnerability
- **User impact:** Supply-chain risk (Windows-specific injection in
  `cross-spawn`).
- **Technical impact:** `npm audit` critical; not fixed (out of scope).
- **Resolution:** Apply `npm audit fix` in a controlled change and re-audit.
- **Verification:** Audit clean.

### M8. Accessibility effectively untested
- **User impact:** Accessibility risk; compliance exposure.
- **Technical impact:** One accessibility test only.
- **Resolution:** Add accessibility tests and remediate.
- **Verification:** Accessibility checks pass.

### M9. Structured profile/job fields missing (language, salary, employment type)
- **User impact:** Cannot match or filter on language, salary, or employment
  type; global matching is weaker.
- **Technical impact:** No structured fields; extracted only as free text.
- **Resolution:** Add structured fields and extraction.
- **Verification:** Fields persist and drive matching/filtering.

### M10. Google/Microsoft OAuth live-untested; disconnect does not revoke
- **User impact:** Connections unverified; revoked-access semantics unclear.
- **Technical impact:** Mock-tested only; disconnect removes stored tokens but
  not provider authorization.
- **Resolution:** Live staging + privacy review; document manual revocation.
- **Verification:** OAuth flows verified live; revocation documented.

### M11. SmartRecruiters descriptions empty
- **User impact:** SmartRecruiters jobs cannot be matched (empty description).
- **Technical impact:** No per-job detail fetch implemented.
- **Resolution:** Implement SmartRecruiters per-job detail fetch.
- **Verification:** SmartRecruiters descriptions are populated.

## LOW

### L1. Career goals not modeled
- **User impact:** Goals are limited to `desired_roles`.
- **Technical impact:** No dedicated goals model.
- **Resolution:** Add a career-goals model if product requires it.
- **Verification:** Goals persist and influence matching.

### L2. Preference matching is AI-only
- **User impact:** Preferences influence AI commentary but not deterministic
  ranking.
- **Technical impact:** No deterministic preference scoring.
- **Resolution:** Add deterministic preference-weighted ranking.
- **Verification:** Preferences demonstrably change ranked results.

### L3. No in-app background job framework
- **User impact:** Agent/async work has no durable in-app queue.
- **Technical impact:** Only external-script ingestion exists.
- **Resolution:** Add a durable job queue for agent work (or document the
  external-scheduler model).
- **Verification:** Jobs are durable, retried, and observable.

### L4. Legacy pre-namespacing imports need reconciliation
- **User impact:** Old imports may duplicate/conflict with new source IDs.
- **Technical impact:** Source IDs are now `${board}:${id}`; old records may
  collide.
- **Resolution:** Reconcile or migrate legacy imports before enabling the new
  worker.
- **Verification:** No duplicate/colliding records after reconciliation.

### L5. Legal documents not authored
- **User impact:** No terms/privacy notice for users.
- **Technical impact:** Missing docs.
- **Resolution:** Author terms and privacy notice (with legal review).
- **Verification:** Published and reviewed.

### L6. No analytics
- **User impact:** No product telemetry for growth/retention decisions.
- **Technical impact:** No analytics integration.
- **Resolution:** Add privacy-respecting analytics.
- **Verification:** Events flow with consent.
