# Meridian beta acceptance matrix

This is the release checklist for a real, paid beta. A green unit-test suite is necessary but does not substitute for hosted end-to-end verification.

## Release decision

**Current status: NOT READY for an external paid beta.**

Reasons confirmed on 2026-12-11:
- Railway staging environment exists but has no services or deployments.
- Railway GitHub App access to `Nimi5137/meridian` was previously denied; this blocks repository-based deployment.
- Staging Supabase is healthy but contains no auth users, jobs, profiles, applications or CV objects.
- AI provider credentials and production-quality provider execution have not been verified in a hosted environment.
- Job-source configurations are absent; staging has no real job inventory.
- CV scanner and parser services are not deployed; CV upload must remain fail-closed.
- No hosted browser-tested end-to-end journey has been completed.
- Billing, email delivery, OAuth connection flows and production monitoring are not verified end to end.

## Acceptance matrix

| Area | Acceptance test | Required evidence | Status |
|---|---|---|---|
| Build | Clean install, lint, typecheck, unit tests, production build | CI run attached to exact main commit | Previously passed on PR #16/#17 baseline; rerun after changes |
| Auth | Signup, email verification, login, logout, reset password, session refresh | Browser test with real staging account | Blocked: app not deployed |
| Profile | CV import, review, manual edits, normalized profile save, conflict handling | PDF/DOCX fixtures and persisted staging rows | Partially implemented; hosted E2E unverified |
| Career Agent | Multi-turn continuity, prompt-injection resistance, honest uncertainty, user-specific profile grounding | Browser tests plus trace-free logs | Bounded history fix merged; hosted E2E unverified |
| Job ingestion | Source registration, scheduled crawl, retry, dedupe, freshness, closure detection, dead-letter recovery | Approved source configs and actual source run | Blocked: no source configs or staging jobs |
| Job discovery | Search, country/location, remote/workplace, language, seniority and employment filters | Deterministic fixtures plus browser tests | Unverified |
| Matching | Eligibility gates, explainable score, missing-data handling, no fabricated requirements | Golden profile/job dataset and precision/recall review | Unverified |
| Feed | Curated ranked opportunities, freshness, no duplicates, useful empty states | Multi-user staging walkthrough | Unverified |
| Application preparation | CV tailoring, cover letter, question answers, evidence provenance, manual editing | Golden job/profile cases with human review | Unverified |
| Approval safety | No external submission without explicit, current user approval | Negative tests for stale/changed document/question versions | Database mechanisms exist; hosted E2E unverified |
| CV upload | Scan before storage; EICAR rejected; clean PDF/DOCX accepted; scanner/parser unavailable fails closed | Hosted staging run, logs, storage inspection | Blocked: services not deployed |
| Storage privacy | Cross-user object reads/writes denied; private bucket; no direct upload bypass | Two-user integration test | Boundary migration applied; hosted test outstanding |
| AI reliability | Provider credentials, schema validation, retries/timeouts, rate limits, cost caps, provider outage behavior and one canonical task taxonomy across TypeScript/SQL/usage tracking | Real staging calls with redacted telemetry | Blocked: provider setup not verified; task taxonomy mismatch tracked in issue #20 |
| Usage accounting | Server-authoritative usage for billing; client observations never determine charges | Adversarial token-count tests and billing reconciliation | Needs audit; do not use self-reported usage as billing authority |
| Billing | Checkout, webhook signature, idempotency, subscription lifecycle, cancellation, entitlement enforcement | Stripe test-mode full lifecycle | Unverified |
| Email | Verification, reset, notifications, unsubscribe/preferences, deliverability | Test inbox evidence | Unverified |
| OAuth | Google/Microsoft connect, least-privilege scopes, refresh/revoke, deletion | Staging callback tests | Unverified |
| GDPR | Export, deletion, retention, consent, audit trail | End-to-end export/deletion test | Schema foundations exist; hosted tests outstanding |
| Monitoring | Error reporting, service health, alert thresholds, log redaction, backup/restore | Hosted alert test and restore evidence | Blocked: no deployed services |
| Legal/product | Terms, privacy notice, AI disclosure, job-source terms, regional compliance, support process | Reviewed published documents | Not verified |

## Required first staging journey

Use a dedicated synthetic test account and synthetic CV data. Do not use real personal CVs until the CV security gate passes.

1. Deploy the reviewed `railway/staging` branch to the dedicated Railway staging project.
2. Configure only staging Supabase URL, publishable key, service-role key and required AI credentials in Railway secret variables.
3. Deploy the web application and verify health, auth callback and session persistence.
4. Configure one permitted job source with documented terms and rate limits; ingest a small test batch.
5. Create a synthetic profile and verify profile persistence and conflict handling.
6. Verify job search, filters, ranking and explanations against known fixtures.
7. Run multi-turn Career Agent interactions; verify context continuity and that stored history is treated as untrusted input.
8. Generate a CV and cover letter; manually edit both; verify evidence and provenance.
9. Verify application approval is bound to the exact current documents/questions and that no submission occurs without explicit approval.
10. Deploy scanner and parser privately, after confirming resource limits; run clean, infected (EICAR), wrong-token, timeout and unavailable-service tests.
11. Verify upload → scan → private storage → extraction, plus cross-user denial.
12. Run Stripe test-mode checkout, webhook retries, subscription changes and entitlement checks.
13. Test email and OAuth flows, account export and deletion.
14. Verify logs, alerts, backup and restore, and ensure no sensitive documents or secrets appear in telemetry.

## Non-negotiable release gates

- No production resources or real candidate data used for staging tests.
- No application submission without current explicit user approval.
- No CV storage before an explicit clean scanner verdict.
- No public scanner/parser endpoints.
- No billing based on client-submitted token counts.
- No launch based only on mocked AI responses or seeded demo jobs.
- No claims of global job coverage without measured source/country/language coverage.
- Every release candidate is tested from a clean deploy and exact commit SHA.

Related AI reliability follow-up: https://github.com/Nimi5137/meridian/issues/20\n\n## Current engineering baseline

The prior verified CI baseline on PR #16 included 2,138 passing tests across 132 files, lint, typecheck, production build, zero high-severity npm audit findings and a successful parser Docker build. This is historical evidence for that commit, not a substitute for rerunning CI on later commits or for hosted acceptance tests.
