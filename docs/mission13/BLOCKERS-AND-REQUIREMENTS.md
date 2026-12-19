# Mission013 — Blockers and Requirements

Every test or verification that could not be performed, with the exact
configuration/authorization needed to unblock it. **No secret values are
included** — only environment-variable names and the required action.

## Verified environment baseline — 2026-12-19

This status is based on live read-only Railway and Supabase checks performed on 19 December 2026. A successful platform deployment is not proof that the full integration works.

### Railway staging

- **Project:** `Meridian Staging`, environment `staging` (project ID `76462173-0263-4145-a9e3-9627e7e1db29`, environment ID `841cf809-f886-4e2e-855f-315294af9374`).
- **Web:** latest deployment `f6386238-aa2b-48f3-b46c-006e8f13d714` is `SUCCESS`, serving `https://meridian-web-staging.up.railway.app`, but is pinned to commit `d822e40830c0b90aa1214cf44105bba5e1e5c6f5` from the audit branch. Railway verified HTTP 200 on the homepage and browser checks for public login/signup plus unauthenticated redirects from `/profile`, `/opportunities`, `/applications` and `/settings`. It is not yet running the latest integrated code.
- **Worker:** latest deployment `530fdd35-afea-47a2-aeed-d27ade0298b4` is `SUCCESS`, scheduled every 15 minutes, also pinned to commit `d822e40830c0b90aa1214cf44105bba5e1e5c6f5`. Runtime logs show the worker completes without processing errors, but central job intelligence reports `0/0` ready and makes zero provider calls.
- **CV parser:** latest deployment `45593676-82ef-4e53-9338-657d7ed7a5c0` is `SUCCESS`, built from commit `6d7741416021cbea92cd7f2e76cbe2d73625fcb5` on the audit branch. Current-deployment Railway verifiers proved the private TCP service rejects unauthenticated requests and extracts text from synthetic PDF and DOCX files with its valid service token. The full upload-to-review flow remains unverified.
- **ClamAV:** a Railway service exists but has no live deployment. Its previous `clamav/clamav:1.4.7` deployment is removed. The current web service has legacy `CV_SCANNER_HOST`/`CV_SCANNER_PORT` variables but no `CV_SCANNER_URL`/`CV_SCANNER_TOKEN`; the current scanner client requires the authenticated HTTPS gateway and fails closed without it. Do not try to run ClamAV on the existing 1 GB Railway resource allocation.
- **Web smoke test:** Five Railway verifiers are VERIFIED on the current web and parser deployments: homepage HTTP 200; public login/signup; unauthenticated redirects from private routes; parser TCP authentication rejection; and valid-token synthetic PDF and DOCX extraction.
- **Staged configuration:** Railway reports no staged changes. Web and worker are pinned to an older commit; parser follows the audit branch. Align their source revisions only after the application code and database migrations are ready together.

### Job-discovery staging data

- The staging database currently contains 45 jobs, all marked `ACTIVE_UNVERIFIED`, all from source `jobtech_stream`; there are 45 enrichments, 50 source links, and one successful ingestion task. No job is currently eligible for proactive matching because the source/job verification gate has not promoted any listing to `ACTIVE_VERIFIED`.
- The worker is scheduled, but its `0/0` central-intelligence result is expected with this data state. Source-policy approval and a controlled verification pass are required before proactive matching can produce real results. Do not weaken the verification gate just to create matches.

### Supabase staging

- **Project:** `Meridian Staging`, ref `wtvjlrjjwpzfcttkrizu`, region `eu-west-1`, status `ACTIVE_HEALTHY`, PostgreSQL 17.12.
- **Migration baseline:** 64 migrations are applied through `20261215000000_job_match_content_freshness`.
- **Four repository migrations are still missing from staging:** `20261215220000_atomic_ai_spend_reservations`, `20261215230000_proactive_matching_cursors`, `20261218100000_structured_cv_import_entries`, and `20261218110000_database_opportunity_feed_pagination`.
- These are additive/application-contract migrations, but the opportunity-feed migration revokes direct authenticated writes to `job_matches`. Apply them only after the integrated web and worker code is ready to deploy; otherwise the currently pinned older web application could be incompatible.
- Supabase security advisors currently report intentional RLS-enabled/no-policy service-only tables, authenticated SECURITY DEFINER RPC warnings, and leaked-password protection disabled. Review these as part of the auth/security gate; do not blanket-remove the ownership-checked RPCs. Performance advisors report unindexed foreign keys that should be prioritized after the core staging flow is stable.
- **Read-only two-user RLS check:** under the `authenticated` database role with each of the two existing profile IDs set as the JWT subject, each subject saw exactly one profile. The 14 agent messages split 12/2, the 10 profile-field-source rows split 7/3, and the single profile-language row was visible only to its owner. Counts across both subjects matched the service-role totals. No row contents or user IDs were returned. This verifies RLS for these sampled tables, not every table or the full browser workflow. Applications and notifications currently have zero rows.

### Google Cloud scanner infrastructure

- The user previously reported creating the Google Cloud project and Artifact Registry repository and enabling the required API.
- No Cloud Run ClamAV gateway deployment has been verified. The Railway `clamav` service has no live deployment.
- `scripts/deploy-clamav-gateway.ps1` is present. It expects the `meridian-services` Artifact Registry repository in `europe-west1` and an enabled Secret Manager secret named `meridian-cv-scanner-token` containing a 64-character random token. It creates a dedicated runtime identity, grants access only to that secret, builds the gateway and deploys a bounded Cloud Run service. Platform-level invocation is public, but the gateway enforces its bearer token.
- The script has not been executed in this session. The scanner endpoint is not yet connected to the web service.

## Remaining operator actions

| Area | Exact action still required |
| --- | --- |
| Integrated app deployment | After PR #70 is integrated and the four staging migrations are applied, update the web and worker source revisions from the old pinned commit to the verified integration commit; then verify the exact deployed SHA and health. |
| Supabase migrations | Apply the four missing repository migrations in timestamp order to the isolated staging project, then verify the migration list, database advisors, expected tables/RPCs, and RLS/privileges. No production project is in scope. |
| Google Cloud scanner | Confirm the intended project/repository in `gcloud`, create the scanner token in Secret Manager, and run `scripts/deploy-clamav-gateway.ps1 -ProjectId <staging-project-id>` from an authorized workstation. |
| Parser | Keep the parser private. PDF and DOCX extraction plus authentication rejection are verified. Still verify malformed/oversized rejection and the complete upload → scan → private storage → parser → extraction → review flow. |
| Supabase Auth hook | Verify the staging Before User Created hook and matching secret; run the direct-signup rejection test while public signup is closed. |
| Other providers | Verify real staging AI, SMTP, Stripe test mode and at least one approved job source with bounded synthetic tests. |

## Integration-specific blockers

### 1. Supabase authentication and server/client access
- **Blocked check:** live sign-in / sign-up / password-reset / callback.
- **Missing:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, and a reachable hosted Supabase.
- **Human action:** Configure a staging Supabase project; provision a test
  account; run the auth flows against staging and record results. Do **not**
  change RLS/schema/functions.

### 2. Supabase database access and workflows
- **Blocked check:** live profile/job/application read-write workflows and RLS
  enforcement against real data.
- **Missing:** staging Supabase + service-role key; authorized test records.
- **Human action:** Run read/write workflows against staging using existing
  authorized test records. Do **not** modify RLS, schemas, functions, or
  hosted config.

### 3. AI providers
- **Blocked check:** live provider call, timeout/error/malformed-response
  handling against a real provider.
- **Missing:** at least one of `GROQ_API_KEY`/`GROQ_MODEL`, `OPENAI_API_KEY`/`OPENAI_MODEL`,
  `ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL`, `GOOGLE_API_KEY`/`GOOGLE_MODEL`; plus
  egress to the provider API.
- **Human action:** Configure a staging AI key + model (server-only) and run a
  minimal, non-sensitive generation to confirm the live path. **Do not** change
  pricing/subscriptions or use real user data.

### 4. SMTP / email
- **Code status:** Implemented. `src/lib/notifications/notifier.ts` sends notification email through Nodemailer when `SMTP_HOST` and `SMTP_FROM` are configured. Optional `SMTP_PORT`, `SMTP_USER` and `SMTP_PASSWORD` settings are documented in `.env.example`.
- **Preference gate:** Email categories are disabled by default for accounts without a saved preference record. Users can opt in per category from Settings. The proactive in-app match alert also respects the match-alert preference.
- **Live verification:** **NOT VERIFIED.** No staging SMTP delivery or mailbox receipt has been confirmed.
- **Human action:** Configure SMTP only in the staging secret store, send a non-sensitive test to an operator-controlled test inbox, verify successful delivery and verify that disabled categories suppress email. Do not send test messages to real candidates.

### 5. Job-board connectors and ingestion
- **Blocked check:** live read-only request against a public board endpoint;
  live ingestion worker run.
- **Missing:** network egress to board APIs; a configured board
  (`scripts/add-board.ts`) and `SUPABASE_SERVICE_ROLE_KEY`/`NEXT_PUBLIC_SUPABASE_URL`.
- **Human action:** From an egress-enabled staging host, run a **read-only**
  fetch against a permitted public board, then a staged ingestion worker run.
  Do **not** bulk-import into production or scrape prohibited content.

### 6. Google OAuth
- **Blocked check:** live authorization → exchange → store → read
  (Gmail metadata / Calendar read-only).
- **Missing:** `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`,
  `INTEGRATION_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_APP_URL`, an authorized test
  Google account, and egress to Google endpoints.
- **Human action:** Register the callback (`/api/integrations/google/callback`)
  with restricted scopes in a Google OAuth console (staging), configure the
  keys, and run a live connect test with an authorized test account. Do **not**
  broaden scopes.

### 7. Microsoft OAuth
- **Blocked check:** live authorization → exchange → store → read
  (Outlook basic mail / Calendar read-only).
- **Missing:** `MICROSOFT_OAUTH_CLIENT_ID`, `MICROSOFT_OAUTH_CLIENT_SECRET`,
  `INTEGRATION_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_APP_URL`, an authorized test
  Microsoft account, and egress to Microsoft endpoints.
- **Human action:** Register the callback in Azure AD (staging), configure
  keys, and run a live connect test with an authorized test account. Do **not**
  broaden scopes.

### 8. Stripe
- **Blocked check:** live **test-mode, non-mutating** checks.
- **Missing:** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, at least one
  `STRIPE_*_PRICE_ID`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`,
  and egress to Stripe.
- **Human action:** Configure Stripe **test-mode** keys/prices and run a
  non-mutating verification (e.g., a read-only account/price check). **Do not**
  create charges, subscriptions, refunds, customers, or payment links; **do
  not** change products/prices/webhooks/billing. (No live Stripe call was made
  in Mission013.)

### 9. CV upload / storage / parser (hosted end-to-end)
- **Blocked check:** full upload → scan → store → extract against hosted
  storage.
- **Missing:** `CV_SCANNER_SOCKET` (ClamAV), `CV_PARSER_SOCKET` (isolated
  parser), and a hosted Supabase with the `career-documents` bucket/RLS.
- **Human action:** Deploy the ClamAV socket and parser container (see
  `services/cv-parser/Dockerfile`) in staging, configure the socket paths, and
  run the upload→scan→store→extract path with **synthetic** test documents
  only. Do **not** upload real personal CVs.

## Standing restrictions (unchanged)

- **Do not** modify, apply, create, delete, rename, repair, or reconcile
  migrations; do **not** run `supabase db push` or mark migrations applied.
- **Do not** modify the hosted Supabase database, schema, RLS, functions, or
  storage policies.
- **Do not** change Stripe billing, products, prices, webhooks, or live
  payment configuration.
- **Do not** deploy/publish, push/merge, submit real applications, send real
  emails, or modify production data.
- **Do not** add or expose secrets.
- **Migration discrepancy (40 vs 50)** remains open and requires **separate
  explicit authorization**; it is **not** used here as a reason to touch
  migrations.
