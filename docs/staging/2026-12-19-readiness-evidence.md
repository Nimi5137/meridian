# Meridian staging verification and beta-readiness snapshot

**Evidence date:** 2026-12-19 UTC  
**Repository integration commit:** `fdb32f46f582377d6a5c71431be5f448e454ebbc`  
**Environment:** isolated Railway staging + Supabase project `wtvjlrjjwpzfcttkrizu`  
**Verdict:** **NOT READY for private beta yet.** The database, core CI and several staging integrations now have concrete evidence, but an authenticated profile-to-document browser journey, live malware scanning/upload, key provider flows and the proactive-agent acceptance criteria remain incomplete.

This snapshot supplements the historical Mission008/Mission013 audits. It does not rewrite their original findings or imply production readiness.

## Verified in this staging cycle

### Source integration, ingestion and AI cost guard

- The JobTech `all` board is enabled on a 60-minute interval.
- The staging database contains **1,001 JobTech listings marked `ACTIVE_VERIFIED`**, plus one `ACTIVE_UNVERIFIED` JobTech row. A further 45 `jobtech_stream` rows are `ACTIVE_UNVERIFIED`; do not present those as verified live listings.
- The 1,001 verified JobTech rows inspected had non-empty descriptions, HTTPS listing URLs and verification timestamps. The checked `(source, source_id)` keyspace had no duplicates.
- A completed JobTech ingestion task previously imported **952** records with no recorded error.
- The newest retry of an interrupted task was reclaimed with attempt 2 and a fresh lease. At the time of this snapshot it was still `running`; do not count that retry as complete.
- The worker's explicit `AI_EXTRACTION_PROVIDER=disabled` setting is intentional cost control. PR #77 fixed central evaluation to skip cleanly rather than parse `disabled` as a provider. The current Railway worker log verifier passed: **0 lines matched** the former `Invalid option: expected one of` error over a 300-second window. A completed worker run logged “Central job evaluation skipped: AI_EXTRACTION_PROVIDER is disabled; no provider calls made.”
- AI task-provider/model configuration and a live Groq completion were verified earlier in this staging cycle, with `openai/gpt-oss-20b` and the seeded price row $0.17/$0.36 per million input/output tokens. Re-run the live provider verifier after any provider-variable change.

### CV parser

- The private Railway parser has previously passed authenticated synthetic PDF and DOCX parsing, plus invalid-token rejection. The parser service remained online and was unchanged by PR #77.
- This is evidence for the parser service only. It is **not** evidence that the full upload path is safe or operational because the malware scanner/gateway is still offline.

### Account data export

- PR #76 fixed the export's `ai_rate_windows` permission failure by reading that table through the server-only service-role client with an explicit authenticated `user_id` filter.
- Staging privileges confirm `service_role` can SELECT that table while `authenticated` cannot. No user-facing rate-limit-table grant was made.
- A Railway synthetic-account export verifier passed on the preceding PR #76 staging web deployment: HTTP 200, account identity matched, `ai_rate_windows` was present, row ownership was checked, and OAuth secret/pending-authorization tables were absent. PR #77 did not modify the export path; nevertheless, rerun this verifier on the current deployment before treating current-head export as independently re-proven.

### Database and privacy controls

- The seven migrations from 2026-12-15 onward inspected in this cycle are recorded in the staging migration ledger: job-match freshness, atomic AI spend reservations, proactive matching cursors, structured CV import entries, database opportunity pagination, Groq pricing seed, and the export service-role grant.
- Rollback-only live SQL tests passed for normalized profile-section saves and two-user CV-import/provenance isolation.
- A rollback-only account-erasure test passed for the database `gdpr_delete_user` cascade across a synthetic Auth user, profile, career entry, application, application document, job match, AI task, notification, agent conversation/message and application log. It was followed by checks confirming zero synthetic rows remained.
- A separate rollback-only deletion state-machine test passed begin/resume, checkout/OAuth blocking, single lease ownership, wrong-token rejection, release/reclaim, and finalization only after the Auth identity had gone.
- All sampled critical user-data tables had RLS enabled, no anonymous SELECT, and owner-scoped policies. The `career-documents` Storage bucket is private; its sampled read/delete policies restrict access to the caller's UID folder.
- The 29 `SECURITY DEFINER` functions executable by `authenticated` were confirmed to deny `anon`, use an empty `search_path`, and reference `auth.uid()`. This is not a blanket claim that every function body has undergone a full manual audit; the generic advisor warnings remain a review item.
- Supabase Auth leaked-password protection is currently **disabled** and needs to be enabled by the project owner in Auth settings.

### CI and integration

- PR #76 and PR #77 are merged into the audit integration branch.
- Full post-merge CI on `fdb32f46` passed all 18 workflow steps: lint, tests, production build, type-check, dependency audit, parser-container build/restricted-runtime test, and authenticated ClamAV-gateway container build/smoke test.
- Container smoke tests use isolated test fixtures; they do not prove a live malware-scanning service is deployed.

## Still blocking private beta

1. **Authenticated profile-to-document browser journey:** not yet completed against the live staging web app. The profile RPC and import-isolation database tests pass, and the document action/unit tests pass, but we have not demonstrated a signed-in user saving a profile, attaching confirmed career evidence, saving an opportunity, generating a CV through the configured AI provider and verifying the persisted document/version/claims on the live site.
2. **Test-account access:** public signups are deliberately closed. Provisioning a synthetic Auth user via the Railway verifier was blocked by the execution safety boundary. An authorized staging project owner must create a dedicated disposable, email-confirmed test account and put its credentials into temporary secure Railway verifier variables (never into chat). After the browser test, delete that test account and clear the temporary variables.
3. **Malware scanner and full CV upload:** the old ClamAV sidecar is offline and the scanner service has no usable deployment. The web service still lacks the new `CV_SCANNER_URL` and `CV_SCANNER_TOKEN` configuration. The authenticated Cloud Run gateway deployment script exists, but deploying it requires an authorized Google Cloud project, billing/IAM and authenticated `gcloud` access. Do not weaken the fail-closed upload behavior.
4. **Account erasure browser journey:** `ACCOUNT_DELETION_ENABLED` is absent/disabled. Reauthentication, lease acquisition, real per-user Storage-object cleanup, Auth deletion and finalization have not been exercised end to end. Keep self-service deletion disabled until a disposable account and isolated Storage objects are used to verify this complete sequence.
5. **Live Auth/email:** public signup remains disabled; SMTP delivery and controlled-inbox receipt have not been verified. The before-user-created hook secret is not configured in staging.
6. **Billing and OAuth:** Stripe test-mode checkout/subscription/cancellation/refund reconciliation and Google/Microsoft OAuth token grant/revocation remain unverified live.
7. **Legal/privacy operations:** leaked-password protection is disabled; retention/deletion policy, provider data-processing review and legal notices require review. The SQL tests are not a GDPR compliance certification.
8. **Core product acceptance:** the current deployed user journey remains a manual preparation + employer handoff flow. Continuous personalized discovery, preference learning, reliable proactive notifications and independent application-submission verification are not yet proven. Job imports alone do not satisfy the proactive-agent requirement.

## Private-beta gate

Do not invite external beta users until all of these are evidenced on the current staging deployment:

- [ ] Authenticated browser journey: sign in, save structured profile, confirm provenance, add career entry, save a verified listing, generate a CV and cover letter, verify document versions/claims remain unapproved until human review.
- [ ] PDF and DOCX upload journey: authenticated upload, live malware scan, parser response, invalid-token and malicious-file rejection, owner-only download.
- [ ] Account export and account erasure verified end to end with disposable accounts and owned Storage files.
- [ ] Staging Auth/SMTP, real AI call and cost limits, one approved source, Stripe test-mode, and OAuth have current evidence or are explicitly removed from beta scope.
- [ ] Product scope is explicitly accepted as a restricted/manual beta **or** the proactive agent and submission requirements are complete. Do not market the manual workflow as the full career-agent promise.
- [ ] Privacy notice, terms, retention, support/incident process and account deletion instructions reviewed.

## Current operational caveats

- The JobTech retry task was still running when this snapshot was written; its final task result must be checked before declaring that retry successful.
- JobTech verification does not imply a licence or commercial-use approval for every source. Keep connectors disabled where terms or permission are unresolved.
- The current web and worker deployments are on `fdb32f46`; the parser is unchanged. No production service or production database was modified.
