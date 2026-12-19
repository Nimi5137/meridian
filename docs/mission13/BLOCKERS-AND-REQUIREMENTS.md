# Mission013 — Blockers and Requirements

Every test or verification that could not be performed, with the exact
configuration/authorization needed to unblock it. **No secret values are
included** — only environment-variable names and the required action.

## Verified environment baseline — 2026-12-19

This section supersedes the older "no hosted Supabase" status below. It distinguishes existing staging infrastructure from integrations that are still unconfigured or unverified.

- **Supabase staging:** the isolated `Meridian Staging` project (`wtvjlrjjwpzfcttkrizu`) exists. The launch-gap register records 64/64 canonical migrations applied, RLS enabled on all 48 public tables, and rollback-only staging checks for core isolation and storage ownership. This does not authorize applying further migrations or changing hosted schema.
- **Application hosting:** a Vercel `meridian-staging` project exists, but its first deployment failed because the Vercel team did not have a GitHub App installation/namespace for this repository. A dedicated `staging` branch exists. The application is not yet demonstrated as deployed and browser-tested against the staging Supabase project.
- **Google Cloud scanner infrastructure:** the user previously reported creating the Google Cloud project and Artifact Registry repository and enabling the required API. No ClamAV Cloud Run service or runtime instance had yet been deployed at the last verified checkpoint. The repository includes `scripts/deploy-clamav-gateway.ps1`; it expects the `meridian-services` Artifact Registry repository in `europe-west1` and a Secret Manager secret named `meridian-cv-scanner-token` with an enabled 64-character random token version. The script creates the dedicated runtime identity, grants access only to that secret, builds the gateway and deploys a bounded Cloud Run service. It also enables public platform invocation; the gateway still requires its bearer token. Deployment has not been executed by this coding session.
- **CV parser:** the isolated parser container definition exists at `services/cv-parser/Dockerfile`. It must be deployed as a private service and configured with the staging application. No live parser connection has been verified.
- **Credentials and egress:** no provider secrets are available to this repository automation context. Live provider verification must run from an authorized staging environment with the required egress and staging-only secrets. Never paste secrets into chat or commit them.

## Remaining operator actions

| Area | Exact action still required |
| --- | --- |
| Vercel staging | Install/authorize the GitHub App for the repository, connect the existing staging branch, verify the project points only to the staging Supabase project, and deploy the exact integration commit. |
| Google Cloud scanner | Confirm the project and repository selected in `gcloud`, create the scanner token in Secret Manager, then run `scripts/deploy-clamav-gateway.ps1 -ProjectId <staging-project-id>` from an authorized workstation. |
| Parser | Deploy the parser image as a private staging service and configure `CV_PARSER_URL` and `CV_PARSER_TOKEN` in the staging application secret store. |
| Supabase Auth hook | Configure the staging Before User Created hook and matching secret; run the direct-signup rejection test before setting the verification attestation. |
| Other providers | Configure staging-only AI, SMTP, Stripe test-mode and approved job-source credentials only when each corresponding test is ready. |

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
