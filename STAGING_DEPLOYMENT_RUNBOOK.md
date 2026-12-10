# Meridian — Staging Deployment and Verification Runbook

**Status verified:** 2026-12-10  
**Main commit at verification:** `038fcefcc7ec9914c26a8e414f38f092c1d6b00b`  
**Staging project:** `wtvjlrjjwpzfcttkrizu` (`Meridian Staging`, `eu-west-1`, PostgreSQL 17)  
**Staging URL:** `https://wtvjlrjjwpzfcttkrizu.supabase.co`

## Production safety

This runbook is for the isolated staging project only.

- **Staging:** `wtvjlrjjwpzfcttkrizu`
- **Production Meridian — DO NOT MODIFY:** `lbafgsopqkfiqdtpcqrx`
- **Old job-platform — DO NOT MODIFY:** `zqsqsucaysdzblmknyzx`

No production migration, reset, seed, or data mutation was performed.

## Current verified state

The staging database deployment is complete.

| Check | Verified result |
|---|---:|
| Canonical migrations applied | **64 / 64** |
| Public tables | **48** |
| Public tables with RLS enabled | **48 / 48** |
| Private `career-documents` bucket | Present |
| Storage bucket file-size limit | 5 MiB |
| Storage MIME allow-list | PDF and DOCX |
| Auth users | 0 |
| Profiles / applications / jobs | 0 |
| Job-board configurations | 0 |
| Cron configuration rows | 3 |
| AI model configuration rows | 6 |

The security-hardening migration `20261210204920_staging_security_hardening.sql` sets the two exposed views to `security_invoker`, removes anonymous execution from trigger-only functions, restricts backend-only notification and ingestion RPCs to `service_role`, and hardens the application transition helper. The profile-save repair `20261210220000_fix_profile_preferences_save.sql` fixes a missing `remote_preference` value. The ingestion repairs `20261210230000_fix_ingestion_timestamp_casts.sql` and `20261210233000_fix_ingestion_job_id_ambiguity.sql` correct JSON timestamp casts, boolean typing and the enrichment job-ID variable collision. The latest migration, `20261210240000_enforce_cv_upload_scan_boundary.sql`, removes direct authenticated Storage writes to the CV bucket; the upload action now writes through its server-only service-role client only after a clean scanner verdict. Live rollback-only profile, ingestion and CV boundary tests pass.

The nine initial Supabase bootstrap migration records were reconciled to the repository's canonical versions before applying the remaining migrations. That reconciliation changed migration-history metadata only; it did not rerun the original schema SQL.

## Verification performed against live staging

The following tests ran against the hosted PostgreSQL staging database in explicit transactions and were rolled back:

- Two synthetic users could see their own profile but not each other's.
- A user could not read another user's agent messages or conversation.
- The authenticated agent-message RPC could write and read back the current user's own message.
- Application creation produced the expected activity event.
- Full profile save plus normalized language, work authorization and preference writes passed after the profile RPC repair.
- Full ingestion batch commit with job timestamps, provenance timestamps and enrichment timestamps passed after the ingestion RPC repairs.
- Basic ingestion lease fencing, job upsert, timestamp mapping, provenance writes and enrichment writes passed against the live database.
- All 18 repository SQL smoke fixtures passed on staging; each fixture used a rollback-only transaction.
- Duplicate application creation was rejected.
- The AI request limit allowed the configured first ten requests and rejected the next.
- Authenticated users can read their own CV object metadata but cannot insert directly; the server action writes through service role only after a clean scanner verdict.

The storage bucket is private. The effective storage policies are scoped to `authenticated` and to the first path segment matching `auth.uid()`.

## Database security review

The Supabase security linter currently reports **22 authenticated-callable SECURITY DEFINER functions**. The live catalog review found:

- 0 of the 57 public SECURITY DEFINER functions executable by `anon`.
- All 22 authenticated-callable functions reference `auth.uid()`.
- All 57 public SECURITY DEFINER functions set an explicit empty `search_path`.
- The other 35 functions are not callable by `anon` or `authenticated`; they are service-role-only or trigger-only.

The 22 warnings are therefore not being treated as 22 confirmed vulnerabilities. They still warrant periodic function-by-function review, especially when adding new RPCs. Do not blanket-revoke them: several are intentionally used by authenticated application flows and enforce user scoping internally.

## Application CI status

The following checks passed on main after the dependency remediation:

- `npm ci`
- ESLint
- Vitest: **2,138 tests across 132 test files**
- Next.js production build
- TypeScript typecheck
- `npm audit --audit-level=high`: **0 vulnerabilities**

The dependency fix updated only `package-lock.json`, patching `cross-spawn` and `minimatch`.

## Web hosting investigation

A Vercel project named `meridian-staging` exists:
- Project ID: `prj_ilmGCxTXdGOMDZPAGrbBOfWdcrZV`
- Team: Hobby plan, SSO protection enabled for deployments.
- Node.js: 22.x.
- Preview/Development have the staging Supabase URL and publishable key.
- The initial deployment failed with `git_info_fail`; the Vercel team currently has no GitHub namespace/installation available, so the repository is not connected. No live web deployment resulted.
- GitHub branch `staging` was created from the CI-verified main commit `8c6f8caf8dd5978c2b1f6dcf7a9bcecdd02e3b4f`.

Before connecting GitHub in Vercel, set the project's **Production Branch** to `staging`. This prevents pushes to `main` from deploying to the staging project's production target. Then connect the GitHub App to `Nimi5137/meridian` and grant access to this repository. Do not connect it until the branch setting is confirmed.

Vercel can host the Next.js web application, but it cannot host the current local Unix-socket ClamAV and isolated parser services inside serverless functions. CV upload remains fail-closed until those services are hosted in a container-capable environment or the transport is redesigned as authenticated network services. The Railway integration is a candidate for the container-host path.

## Important limitations — staging is not launch-ready

The database being deployed does not mean the product has been validated end to end.

Still unverified or not configured:

1. No real staging auth account has been created; signup, email confirmation, login and password reset have not been tested through the browser.
2. The staging database currently has no job-board configurations and no job records. The opportunity feed cannot be considered operational until sources are configured and imported.
3. The scheduled ingestion workflow is opt-in and has not been enabled or proven to run successfully. Its repository variable and service-role secret must be configured before it can run.
4. No live AI provider request has been verified from the deployed app. AI provider credentials and production-like runtime configuration remain required.
5. Email delivery is not verified; in-app notification tables/RPCs alone do not prove email delivery.
6. Stripe checkout, webhooks, cancellation and refunds are not live-verified.
7. Google and Microsoft OAuth are not live-verified.
8. The CV scanner and isolated parser require runtime Unix-socket services. Their local protocol tests pass, but hosted deployment and real upload/extraction have not been verified.
9. No browser-based authenticated E2E suite or multi-user load/concurrency run has been completed against a deployed web application.
10. The product still lacks a complete proactive discovery/agent loop and verified automated employer submission. Manual approval/handoff is not the same as automated submission.

Do not claim launch readiness until the relevant items above have been tested and signed off.

## Safe staging operations

- Always verify the target project ref before any database operation.
- Use the repository's GitHub Actions workflow `.github/workflows/deploy-meridian-staging.yml` for migrations.
- Review the migration preview before any manual apply.
- Never point the workflow at production or the old job-platform project.
- Never place service-role keys, database passwords, OAuth secrets, Stripe secrets, or AI provider keys in Git or chat.
- Keep account deletion disabled in staging until live recovery and erasure tests have passed.
- Use synthetic data for tests and wrap database smoke tests in transactions that end in `ROLLBACK`.

## Next engineering priorities

1. Configure a staging web deployment and its staging-only environment variables.
2. Create a test account and verify signup/login/password recovery.
3. Configure one approved job source and verify the full ingestion path, then expand source coverage.
4. Verify one real AI call and the document generation path.
5. Deploy and verify CV scanning/parser services.
6. Add and run browser-based E2E coverage for onboarding → profile → opportunities → document preparation → approval/manual handoff.
7. Verify email, Stripe test mode, and OAuth independently.
8. Complete privacy, retention, legal and operational sign-off before inviting beta users.

---
**Last verified by:** read-only GitHub/Supabase inspection plus rollback-only live staging SQL tests.  
**Production project was not accessed for modification.**


## Railway staging environment — verified 2026-12-10

A separate private Railway project exists for the container-host path:

| Item | Value |
|---|---|
| Project | `Meridian Staging` |
| Project ID | `76462173-0263-4145-a9e3-9627e7e1db29` |
| Environment | `staging` |
| Environment ID | `841cf809-f886-4e2e-855f-315294af9374` |
| Services | **0** |

The initial repository-backed deployment was refused because Railway's GitHub App could not read `Nimi5137/meridian`. No Railway service or deployment was created. To proceed, grant Railway's GitHub App access to this repository in Railway's GitHub integration settings, then retry from branch `railway/staging`. That branch was created from main commit `8c6f8caf8dd5978c2b1f6dcf7a9bcecdd02e3b4f`.

Do not add production credentials to this staging project. Configure staging-only secrets only after the service topology and deployment source are reviewed.

## CV scanner/parser topology constraint

At the time of the original implementation, the web app and parser used local Unix sockets, which cannot cross Railway service boundaries. The private TCP refactor is merged in `038fcefcc7ec9914c26a8e414f38f092c1d6b00b`: ClamAV on port 3310 using its native `INSTREAM` protocol, and the parser on port 8081 using a shared-token handshake. The target topology and controls are specified in `CV_SECURITY.md`.

Railway private networking supports internal TCP service-to-service traffic over encrypted WireGuard tunnels and isolates networks by project/environment. The intended internal hostnames are `clamav.railway.internal` and `cv-parser.railway.internal`. Neither service may have a public domain or TCP proxy. The parser token must be a unique staging secret stored only in the web and parser service secret stores.

The refactor passes CI, including a parser Docker image build, but neither CV service is deployed. Keep CV uploads fail-closed until both services are deployed privately, parser resource limits are verified, and the complete upload → scan → store → extract journey passes.

## Vercel connection state

The existing `meridian-staging` Vercel project was inspected through the connected account. It is not live; its latest deployment is in `ERROR`. The Vercel team currently has no GitHub namespace or linked Git projects, so the repository is not connected. Do not treat the Vercel project as a working staging deployment.
