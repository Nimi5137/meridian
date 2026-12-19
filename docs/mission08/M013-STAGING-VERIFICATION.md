# M013 — Staging Integration Verification Runbook

**Scope:** isolated staging only. This runbook is an evidence checklist, not permission to change production, run migrations, enable public signup, or incur provider charges.

## Entry conditions

- [ ] The staging deployment is connected to the dedicated `staging` branch and its exact commit SHA is recorded.
- [ ] The deployment uses only the isolated Meridian Staging Supabase project and staging provider credentials.
- [ ] A staging operator has confirmed the project, environment, billing account and cost limits before enabling paid services.
- [ ] Test accounts and synthetic data are used. Do not upload real CVs or personal data.
- [ ] Public signup, billing enforcement, live proactive matching, autopilot and external submission remain disabled unless a separate launch checklist explicitly authorises a staging-only test.

Record: deployment URL, commit SHA, deployment timestamp, Supabase project reference, operator, and test-account IDs (never passwords or tokens).

## Verification sequence

Run these checks in order. A failure blocks the dependent checks; record the error class and correlation/request ID, not credentials or personal data.

### 1. Application and authentication

- [ ] Staging deployment health endpoint returns the documented healthy response.
- [ ] Signup and login work using a dedicated test account while public launch remains closed (use the approved staging-only account creation path).
- [ ] Logout and session refresh behave correctly.
- [ ] Direct Supabase Auth signup is rejected by the configured **Before User Created** hook while public signups are closed.
- [ ] OAuth callback behaviour is checked for each provider enabled in staging.
- [ ] A second test account cannot read or modify the first account's profile, CV metadata, documents, conversations, applications or notifications.

Evidence: redacted HTTP status/result, Auth user IDs, hook delivery/result, and isolation test output.

### 2. Database and profile

- [ ] Confirm the staging migration baseline with the database owner; do not apply or repair migrations as part of this runbook.
- [ ] Profile sections save, reload and preserve confirmed facts.
- [ ] Concurrent edits do not silently overwrite newer data.
- [ ] RLS and storage ownership tests pass using two separate test users.
- [ ] Application event and duplicate-application constraints behave as expected.

Evidence: migration inventory supplied by the database owner, test output and redacted record identifiers.

### 3. AI provider

- [ ] A real, low-cost staging request succeeds through the configured primary provider.
- [ ] A controlled primary-provider failure exercises the configured fallback provider.
- [ ] Task-specific provider/model selection is correct.
- [ ] Quota warning and cap behaviour is verified without spending beyond the approved test budget.
- [ ] Provider failure, quota failure and usage-finalisation failure fail closed.
- [ ] Logs contain no prompt secrets, CV contents, API keys or full personal profile data.

Evidence: provider/model identifiers, request IDs, latency and redacted outcome. Never include API keys or full prompts.

### 4. Job sources and opportunity feed

- [ ] At least one source is explicitly approved for the intended use and configured in staging.
- [ ] A bounded ingestion run completes and persists jobs.
- [ ] Imported jobs retain source provenance, canonical apply URL and freshness timestamp.
- [ ] Descriptions and structured fields are checked for completeness; unknown values remain unknown.
- [ ] Re-running ingestion does not create duplicates.
- [ ] Feed pagination, filters and ranking return the expected test-user results.
- [ ] Expired or closed jobs are not presented as active.

Evidence: source name, bounded run ID, counts, timestamps and redacted sample job IDs. Do not enable a source until its terms and data-use permissions have been reviewed.

### 5. Application document evidence

- [ ] Generate a CV and cover letter from a staging test profile with confirmed career-entry dates.
- [ ] Verify malformed or over-limit structured claims cause a safe validation error and no document version is saved.
- [ ] Verify experience-year claims do not exceed date-backed confirmed career history.
- [ ] Verify C++ and C# (and other punctuation-significant skills) remain distinct during claim validation.
- [ ] Review the generated document text itself; structured claim checks are not a semantic proof of every sentence.

Evidence: staging document/version IDs, claim-validation outcomes and reviewer sign-off. Use synthetic test profiles only.

### 6. CV security and extraction

Do not enable CV uploads until both services are deployed and the operator has completed the scanner checklist.

- [ ] ClamAV gateway rejects missing and incorrect bearer tokens.
- [ ] Clean sample receives the exact clean verdict.
- [ ] EICAR test sample receives the infected verdict and is never stored.
- [ ] Stale signature database, timeout, malformed response and unavailable service all fail closed.
- [ ] Parser is reachable only through its intended private authenticated channel.
- [ ] Oversized, unsupported, malformed and adversarial files are rejected safely.
- [ ] Full upload → scan → private storage → parser → extraction → user review flow succeeds with synthetic test documents.
- [ ] Logs and traces contain no CV bytes, extracted contents or secrets.

Use `scripts/verify-clamav-gateway.mjs` for the gateway smoke test. Keep scanner and parser credentials in the approved secret stores and shell environment only; never paste them into tickets or chat.

Evidence: smoke-test output, service revision, scanner database age, parser test result and redacted request IDs.

### 7. Stripe test mode

- [ ] Confirm the account and API keys are Stripe test-mode credentials.
- [ ] Complete checkout using an approved Stripe test payment method.
- [ ] Verify webhook signature handling and idempotent event processing.
- [ ] Verify subscription activation, renewal/period updates, cancellation and portal access.
- [ ] Verify refund and reconciliation behaviour before treating billing as launch-ready.
- [ ] Confirm no live-mode charge or production customer was involved.

Evidence: redacted Stripe test event IDs and resulting staging subscription state. Never include secret keys or payment details.

### 8. Notifications and scheduled work

- [ ] Admin readiness reports SMTP configuration only as `configured; unverified`; configuration presence is not accepted as delivery evidence.
- [ ] Staging SMTP host, sender, port and optional auth pair are valid; no production mail credentials are used.
- [ ] A newly created test account has every email category disabled until the user explicitly opts in.
- [ ] Each notification preference can be enabled, disabled and saved from Settings; choices persist after reload.
- [ ] A missing preference row or a disabled category suppresses email delivery.
- [ ] A test notification is persisted and delivered to an operator-controlled staging inbox only after explicit opt-in.
- [ ] Proactive match alerts require a saved `match_alerts=true` preference; a missing preference row is not consent.
- [ ] Proactive email recipients are resolved from Supabase Auth and must have a confirmed email address; profile-entered email fields are not used.
- [ ] The service-role worker persists notification rows through the service client, and a duplicate `dedup_key` is confirmed to return no new row.
- [ ] Email is attempted only when a new idempotent notification row was created; repeated events do not produce duplicate emails.
- [ ] The Activity center lists only the signed-in user's recent notifications and shows read/unread state.
- [ ] A user can mark one notification or all of their unread notifications as read; the update is owner-scoped.
- [ ] A two-user test proves one user cannot mark another user's notification as read, even when submitting a known notification UUID.
- [ ] Proactive in-app match alerts respect the match-alert preference; other in-app notices follow their documented event policy.
- [ ] SMTP failure is visible and has a durable, idempotent retry path before launch; the current sender is best-effort and does not provide an email outbox.
- [ ] Scheduled ingestion/agent jobs run with bounded scope and observable outcomes.
- [ ] Failed jobs retry safely and alert the configured operator.
- [ ] No background job can submit an employer application or send an unapproved external message.

Evidence: redacted delivery IDs, preference-state screenshots, scheduler run IDs, retry counts and alert receipt. Never use real candidate addresses or personal data for delivery tests.

### 9. Browser journeys and concurrency

- [ ] Complete a browser journey: sign in → profile → preferences → opportunity feed → role details → generated application material → manual handoff/status record.
- [ ] Keyboard-only navigation and mobile viewport checks pass on critical paths.
- [ ] Two users can operate concurrently without cross-user data leakage.
- [ ] Repeated requests, refreshes and retries do not duplicate applications, billing events or notifications.
- [ ] Errors are understandable and do not expose stack traces, secrets or internal identifiers.

Evidence: test report, browser/version, viewport, commit SHA and redacted screenshots.

## Exit decision

M013 is **not passed** until every applicable critical check above has evidence and the staging owner signs off. A configured environment variable is not proof that an integration works.

Record each item as `PASS`, `FAIL`, or `BLOCKED`, with evidence location and owner. Do not convert `BLOCKED` into `PASS` based on a configuration check or a manual assertion.

### Required operator sign-off

- [ ] Staging project and deployment identity confirmed.
- [ ] All critical provider tests passed with staging credentials.
- [ ] Security and cross-user isolation tests passed.
- [ ] No production resources or real-user data were touched.
- [ ] Cost and usage reviewed.
- [ ] Outstanding failures have owners and remediation issues.

**Release controls:** Keep `PUBLIC_LAUNCH_ENABLED`, `PUBLIC_SIGNUPS_ENABLED`, `BILLING_ENFORCE_AI`, `AI_AUTOPILOT_ENABLED`, `EXTERNAL_APPLICATION_SUBMISSION_ENABLED` and live proactive matching disabled until their separate acceptance criteria and approvals are satisfied.
