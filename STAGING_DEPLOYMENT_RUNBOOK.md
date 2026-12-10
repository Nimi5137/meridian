# Meridian — Staging Deployment Runbook

**Branch:** `arena/260b01b3-meridian`
**Expected commit:** `20723ce322f4523f942f1e8e6b4736b07122ae81`
**Last updated:** 2026-11-21
**Supabase staging project ref:** `wtvjlrjjwpzfcttkrizu`
**Staging URL:** `https://wtvjlrjjwpzfcttkrizu.supabase.co`
**Region:** `eu-west-1` · **PostgreSQL:** 17

> **PRODUCTION SAFETY — DO NOT MODIFY.**
> This runbook targets the isolated **Meridian Staging** project only
> (`wtvjlrjjwpzfcttkrizu`). The following projects must **never** be connected
> to, migrated, reset, or modified by any step in this runbook:
> - Production Meridian: `lbafgsopqkfiqdtpcqrx`
> - Old job-platform: `zqsqsucaysdzblmknyzx`
>
> No migration in this runbook has been applied to any hosted project. The
> staging project was independently verified as a fresh, empty project:
> active/healthy, **zero applied migrations, zero public tables, zero Storage
> buckets**.

Each step is tagged with its verification level:

- **[LOCAL]** — Verified by Arena locally (repo-side tests, typecheck, build).
- **[STAGING]** — Requires a live staging Supabase project and deployment.
- **[OWNER]** — Requires owner-supplied configuration or decision.

---

## 1. Local Rehearsal vs. Hosted Staging Deployment (exact distinction)

These are **two different things** and must not be conflated:

- **[LOCAL] Local rehearsal** — running the migrations against a disposable
  local PostgreSQL / Supabase instance (Docker or local CLI). In the current
  Arena sandbox, **no local PostgreSQL rehearsal was performed**: Docker, the
  Supabase CLI, `psql`, and all PostgreSQL binaries are unavailable. Local
  verification is therefore limited to **static SQL inspection, the Vitest
  suite (which uses pg-mem / mocked clients), TypeScript, ESLint, and the
  Next.js production build**. A pg-mem or mocked test is **not** a real
  PostgreSQL migration rehearsal.
- **[STAGING] Hosted staging deployment** — applying the 59 migrations to the
  hosted staging project (`wtvjlrjjwpzfcttkrizu`) via the Supabase CLI. This
  has **not** been performed. Only a **remote dry-run/plan** is permitted
  before explicit approval (see Section 11).

**A successful local rehearsal is not the same as a successful hosted staging
deployment. They are reported separately.**

---

## 2. Required Environment Variables (NAMES only)

**[OWNER]** — Values must be supplied for the staging environment. Do not
commit real values to Git. Only the names are listed here.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_APP_URL` | Public app URL (staging) |
| `NEXT_PUBLIC_SUPABASE_URL` | Staging Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Staging anon/publishable key (browser-safe) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side service-role key (server-only; never in browser code) |
| `INGESTION_CRON_SECRET` | Shared secret gating the ingestion cron route |
| `AI_DEFAULT_PROVIDER` | Default AI provider for server tasks |
| `AI_DEFAULT_MODEL` | Default AI model |
| `GROQ_API_KEY` / `GROQ_MODEL` | Groq provider (optional) |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | OpenAI provider (optional) |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | Anthropic provider (optional) |
| `GOOGLE_API_KEY` / `GOOGLE_MODEL` | Google provider (optional) |
| `CV_SCANNER_SOCKET` | Unix socket for the CV scanner service (fail-closed if absent) |
| `CV_PARSER_SOCKET` | Unix socket for the CV parser service (fail-closed if absent) |
| `STRIPE_SECRET_KEY` | Stripe secret key (staging account) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (staging) |
| `STRIPE_PRO_MONTHLY_PRICE_ID` / `STRIPE_PRO_ANNUAL_PRICE_ID` | Recurring price IDs |
| `STRIPE_PREMIUM_*` / `STRIPE_ULTIMATE_*` | Recurring price IDs |
| `BILLING_ENFORCE_AI` | Whether an active subscription gates AI generation |
| `INTEGRATION_ADMIN_USER_IDS` | Comma-separated auth UUIDs allowed to view readiness |
| `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` | Google OAuth connections |
| `MICROSOFT_OAUTH_CLIENT_ID` / `MICROSOFT_OAUTH_CLIENT_SECRET` | Microsoft OAuth connections |
| `INTEGRATION_ENCRYPTION_KEY` | 32-byte base64 encryption key for integrations |
| `ACCOUNT_DELETION_ENABLED` | Staging-only; keep `false` until live tests pass |

**[LOCAL]** — Verified that the app reads these from `process.env` and does
not hardcode values. `.env.example` is the only committed env template (all
values empty).

---

## 3. Required Supabase Project Settings

**[OWNER]** — These settings must be configured on the **staging** project
(`wtvjlrjjwpzfcttkrizu`).

| Setting | Required Value | Notes |
|---|---|---|
| Site URL | `https://wtvjlrjjwpzfcttkrizu.supabase.co` | Project URL |
| Redirect allow-list | Staging app domain(s) | **Owner must supply domain** |
| Email auth | Enabled | |
| Phone auth | Enabled or disabled (decision) | |
| Email confirmation | Required (no auto-confirm) | |
| Password reset | Email-based, redirect to staging domain | |
| Refresh token rotation | Enabled | |
| JWT expiry | 3600s | |
| Signup | Enabled or disabled (decision) | Disable if using seed data |
| Realtime | Not required | App has zero Realtime dependency |

**Constraint:** Never modify production (`lbafgsopqkfiqdtpcqrx`) or the old
job-platform (`zqsqsucaysdzblmknyzx`).

---

## 4. Authentication Setup and Redirect URLs

**[OWNER]**

- Register the staging application URL(s) in the Supabase Dashboard →
  Authentication → URL Configuration → **Site URL** and **Redirect URLs**.
- Confirmation and password-reset emails must resolve to the staging domain.
- OAuth (Google / Microsoft) callback URLs must be registered on the staging
  project if those integrations are enabled (see Section 15).
- The ingestion cron (`POST /api/cron/ingestion`) is gated by
  `INGESTION_CRON_SECRET`, not by Supabase auth.

---

## 5. Storage Bucket Setup

**[STAGING]** — The `career-documents` bucket is **created by a migration**,
not manually. Migration `20261121142803_original_cvs.sql` executes:

```sql
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('career-documents','career-documents',false,5242880,
       array['application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
```

Bucket requirements (verified from the migration and the app code):

- **Name:** `career-documents`
- **Public:** `false` (private)
- **File-size limit:** `5242880` bytes (5 MiB)
- **Allowed MIME types:** PDF and DOCX only
- **Upload path:** `${user.id}/${uuid}.${ext}` — user-scoped path isolation
- **Download:** via signed URLs (`createSignedUrl`), private bucket
- **Upload authorization:** authenticated users upload to their own prefix;
  the app records the path in `original_cvs`

**Do NOT manually create the bucket on the hosted staging project** — the
migration creates it. After deployment, verify it exists and is empty rather
than duplicating it. The account-deletion flow removes a user's objects from
this bucket via `admin.storage.from('career-documents').remove(...)`.

---

## 6. Required Migration Order (all 59 migrations)

**Total migrations:** **59**. All filename versions are **unique**.

### How the order was verified

The Supabase CLI applies migrations in **lexicographic (string) order of the
filename**, not numeric order of the version prefix. This matters here because
15 migrations use a **13-digit** version prefix
(`2026112130000` … `2026112133500`) while the rest use a **14-digit** prefix.
Under **numeric** sort the 13-digit block would sort *before* the 14-digit
block (wrong). Under **lexicographic string** sort the order is monotonic and
correct. The exact Supabase CLI binary could not be installed in this sandbox
(download host not reachable), so the ordering rule is established from the
CLI's documented filename-sort behavior and verified by string sort; it is
**not** confirmed by executing the CLI.

The verified execution order (Supabase CLI lexicographic order):

| # | Migration file |
|---|---|
| 1 | `20261121142105_foundation.sql` |
| 2 | `20261121142236_job_search_vector.sql` |
| 3 | `20261121142608_application_documents.sql` |
| 4 | `20261121142803_original_cvs.sql` |
| 5 | `20261121142916_api_grants.sql` |
| 6 | `20261121142929_ingestion_grants.sql` |
| 7 | `20261121161340_profile_imports_and_matches.sql` |
| 8 | `20261121161408_atomic_profile_import_review.sql` |
| 9 | `20261121161620_career_entries.sql` |
| 10 | `20261121161753_durable_ingestion_queue.sql` |
| 11 | `20261121161955_billing_foundation.sql` |
| 12 | `20261121162015_checkout_reservations.sql` |
| 13 | `20261121162043_billing_event_order.sql` |
| 14 | `20261121162543_integration_checks.sql` |
| 15 | `20261121162804_safe_career_entry_cascade.sql` |
| 16 | `20261121163152_manual_application_workflow.sql` |
| 17 | `20261121163330_approval_version_guards.sql` |
| 18 | `20261121163509_application_statuses.sql` |
| 19 | `20261121163645_application_questions.sql` |
| 20 | `20261121163724_limit_application_updates.sql` |
| 21 | `20261121163858_fenced_ingestion_batches.sql` |
| 22 | `20261121164026_strict_lease_clock.sql` |
| 23 | `20261121164214_serialize_documents_and_question_review.sql` |
| 24 | `20261121164234_approve_expected_question_version.sql` |
| 25 | `20261121165237_ai_usage_observations.sql` |
| 26 | `20261121165940_profile_conflicts_and_provenance.sql` |
| 27 | `20261121170014_profile_source_conflict_fix.sql` |
| 28 | `20261121170831_google_readonly_connections.sql` |
| 29 | `20261121171446_microsoft_readonly_connections.sql` |
| 30 | `20261121172412_account_deletion_guards.sql` |
| 31 | `20261121172500_account_deletion_leases.sql` |
| 32 | `20261121172515_account_deletion_lease_release.sql` |
| 33 | `20261121172539_account_deletion_reconciliation.sql` |
| 34 | `20261121172930_fence_oauth_finish_during_deletion.sql` |
| 35 | `20261121173739_manual_interviews.sql` |
| 36 | `20261121174443_bound_user_written_records.sql` |
| 37 | `20261121174535_revoke_dangerous_table_privileges.sql` |
| 38 | `20261121232237_career_entry_versions.sql` |
| 39 | `20261121232404_lever_eu_board_source.sql` |
| 40 | `20261121232604_interview_ai_usage.sql` |
| 41 | `20261121240000_comprehensive_profile.sql` |
| 42 | `20261121241000_job_match_eligibility.sql` |
| 43 | `20261121242000_ai_usage_career_task.sql` |
| 44 | `2026112130000_profile_normalized_tables.sql` |
| 45 | `2026112130100_job_requirements.sql` |
| 46 | `2026112130200_application_documents_claims.sql` |
| 47 | `2026112130300_notifications_ai_tasks_cron.sql` |
| 48 | `2026112130400_ai_provider_config_cost.sql` |
| 49 | `2026112130500_logging_gdpr.sql` |
| 50 | `2026112131000_profile_skills_dedup.sql` |
| 51 | `2026112131100_ingestion_dead_letter.sql` |
| 52 | `2026112131200_career_agent_conversations.sql` |
| 53 | `2026112133000_gdpr_export_completeness.sql` |
| 54 | `2026112133100_fix_ai_task_finish_column.sql` |
| 55 | `2026112133200_notification_dedup.sql` |
| 56 | `2026112133300_source_ingestion_events.sql` |
| 57 | `2026112133400_mission12_job_schema.sql` |
| 58 | `2026112133500_ingestion_batch_provenance.sql` |
| 59 | `20261121340000_notification_cron_hardening.sql` |

The final migration (`20261121340000_notification_cron_hardening.sql`) applies
last and contains the security fixes:
- `record_cron_run` executable by **service_role only** (explicit revoke from
  `PUBLIC`, `anon`, and `authenticated`).
- `mark_notifications_read` returns the actual affected row count
  (`GET DIAGNOSTICS n = ROW_COUNT`).
- The obsolete **four-argument** `notify_user` overload is removed (the
  five-argument defaulted implementation remains; all call sites are
  compatible).

**[LOCAL]** — Migration order, version uniqueness, and strictly-increasing
versions are verified by `tests/staging-migration-compatibility.test.ts`.

---

## 7. Pre-Deployment Backup and Recovery

**[STAGING]** — The staging project is fresh/empty, so this is a baseline.

1. **Database backup:** Take a full dump (`pg_dump` or Supabase console
   backup) before applying any migration.
2. **Schema snapshot:** Record `information_schema.tables`, `pg_proc`, and
   `pg_policies` state for comparison.
3. **Migration record:** Verify
   `supabase_migrations.schema_migrations` is empty before starting.
4. **Storage:** Verify no `career-documents` bucket exists yet (it will be
   created by migration 4, `20261121142803_original_cvs.sql`).
5. **Auth:** Verify no staging users exist (clean slate).

### Recovery limitations

**[STAGING]** — Migrations are **forward-only additive**; there is no
generated reverse-migration set. Rollback therefore means:

- **Stop immediately** on any failure; do not apply subsequent migrations.
- **Restore from the pre-deployment backup** (the only reliable full rollback
  for a fresh staging project).
- **Re-apply all 59 migrations** from the beginning, one at a time, in the
  order in Section 6.
- Partial rollback of a single migration is **not** generally safe because the
  migrations are additive and interdependent; a failed migration's objects may
  be referenced by later ones. Prefer full restore + re-apply.

---

## 8. Migration Execution Procedure (hosted staging)

**[STAGING]** — Use the Supabase CLI against the staging project. **Do not
apply migrations without explicit approval.**

```bash
# 1. Link the staging project (explicit project ref)
supabase link --project-ref wtvjlrjjwpzfcttkrizu

# 2. DRY-RUN / preview first (does NOT apply anything)
supabase db push --remote --dry-run

# 3. Only after review + approval, apply
supabase db push --remote
```

The CLI applies pending migrations in lexicographic filename order (Section 6)
and records each in `supabase_migrations.schema_migrations`. Confirm with:

```bash
supabase migration list --remote
```

**Critical:**
- Apply via the CLI; do **not** apply migrations through the Supabase dashboard
  SQL editor (the CLI's golden rule: never change the remote DB directly).
- Stop immediately on any SQL error; do not apply subsequent migrations.
- Do not modify, rename, or reorder already-applied migrations.

**[LOCAL]** — Migration SQL is validated by pg-mem / static tests only:
`tests/backend-migrations-sql.test.ts`,
`tests/staging-migration-compatibility.test.ts`,
`tests/mission12-job-schema.test.ts`,
`tests/source-ingestion-events.test.ts`,
`tests/ingestion-pipeline-complete.test.ts`,
`tests/migration-hardening.test.ts`. **These are not a real PostgreSQL run.**

---

## 9. Post-Deployment Schema Verification

**[STAGING]** — After all **59** migrations are applied, verify:

```sql
-- Migration count (expect 59)
SELECT count(*) FROM supabase_migrations.schema_migrations;

-- Expected tables
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
AND table_name IN (
  'notifications','ai_tasks','cron_jobs','app_logs',
  'ingestion_dead_letters','source_ingestion_events',
  'agent_conversations','agent_messages',
  'profile_languages','profile_skills','profile_work_authorizations',
  'profile_certifications','profile_licenses','profile_preferences',
  'job_requirements','job_source_links','job_enrichments',
  'profile_normalized_tables','profile_field_sources'
);

-- Canonical view
SELECT * FROM information_schema.views
WHERE table_name = 'job_source_board_canonical';

-- Security: record_cron_run effective ACL (expect service_role only)
SELECT r.rolname, p.proacl
FROM pg_proc p
JOIN pg_roles r ON r.oid = ANY(p.proacl)
WHERE p.proname = 'record_cron_run';

-- Security: commit_ingestion_batch / record_source_ingestion_event service_role-only
SELECT p.proname, p.proacl
FROM pg_proc p
WHERE p.proname IN ('commit_ingestion_batch','record_source_ingestion_event');

-- Storage bucket
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets WHERE name = 'career-documents';
```

**[LOCAL]** — Schema/contract logic is tested in
`tests/staging-migration-compatibility.test.ts` (table/RPC contracts, ordering).

---

## 10. Security Verification

**[STAGING]** — Verify effective PostgreSQL privileges (use `aclexplode` /
`pg_get_function_arguments`, not just raw ACL text):

- RLS enabled where required; policies scoped correctly.
- `SECURITY DEFINER` functions use deliberate `SET search_path`.
- `record_cron_run` — service_role only (not anon/authenticated).
- `record_source_ingestion_event` — service_role only.
- `commit_ingestion_batch` — service_role only.
- `mark_notifications_read`, `notify_user(uuid,text,text,text,text)` —
  authenticated only; no 4-arg `notify_user` overload remains.
- No accidental `PUBLIC` access on sensitive functions.

**[LOCAL]** — Security grants are statically inspected and tested in
`tests/migration-hardening.test.ts`, `tests/backend-security.test.ts`,
`tests/record-bounds-and-privileges.sql`. **No live privilege check was
performed** (no PostgreSQL engine available).

---

## 11. Pre-Deployment Dry-Run Procedure

**[STAGING]** — Before any apply, run the remote dry-run/plan:

```bash
supabase link --project-ref wtvjlrjjwpzfcttkrizu
supabase db push --remote --dry-run
```

Verify the plan:
- The linked project ref is exactly `wtvjlrjjwpzfcttkrizu`.
- It proposes exactly **59** migrations.
- No unexpected drops, destructive operations, or ordering anomalies.
- The final migration proposed is
  `20261121340000_notification_cron_hardening.sql`.

**Do not apply the plan.** A dry-run is not a deployment.

> **Blocked in the current sandbox:** the Supabase CLI could not be installed
> (the release-asset download host is outside the sandbox's allowed hosts) and
> no authenticated CLI connection is available. **No hosted dry-run was
> performed.** The repository owner must authenticate the CLI
> (`supabase login`, or a valid `SUPABASE_ACCESS_TOKEN`) and run the dry-run
> against `wtvjlrjjwpzfcttkrizu` to complete this step.

---

## 12. Smoke-Test Plan

**[STAGING]** — After deployment:

1. **Auth:** sign up, email confirmation, login, password reset, session
   refresh, JWT expiry.
2. **Profile import:** upload a PDF CV to `career-documents`, run extraction,
   approve the import, verify normalized profile tables are populated.
3. **Ingestion:** add a `job_boards` row, trigger
   `POST /api/cron/ingestion` (with `INGESTION_CRON_SECRET`), verify
   `ingestion_tasks` claim, `commit_ingestion_batch` writes,
   `finish_ingestion_task`, `record_source_ingestion_event`, and DLQ.
4. **Matching/eligibility:** verify `job_matches` with eligibility,
   `replace_job_requirements`.
5. **Applications:** create/approve a document, verify status transitions and
   `approve_document_version`.
6. **Documents:** generate PDF/DOCX, verify versioning and download routes.
7. **Career Agent:** start a conversation, verify `agent_conversations` /
   `agent_messages`, `begin_ai_task` / `finish_ai_task`.
8. **GDPR:** call `gdpr_export_user` and `gdpr_delete_user`, verify no
   nonexistent tables/columns are referenced and data is removed.
9. **Billing:** configure Stripe staging creds, checkout, webhook, portal.

**[LOCAL]** — Covered by the Vitest suite (auth, profile, ingestion, DLQ,
matching, applications, documents, agent, GDPR, billing, webhook tests).

---

## 13. External Integrations Not Yet Configured or Tested

**[OWNER]** — These require owner configuration and have **not** been tested
against the staging project:

- **Stripe** billing (secret key, webhook secret, price IDs) — not configured.
- **AI providers** (Groq / OpenAI / Anthropic / Google API keys + models) —
  not configured; AI-dependent flows will fail closed without a key.
- **CV scanner / parser services** (`CV_SCANNER_SOCKET`, `CV_PARSER_SOCKET`) —
  local Unix-socket services; not provisioned for staging. Uploads/extraction
  fail closed without them.
- **Google OAuth connections** — not configured.
- **Microsoft OAuth / Graph connections** — not configured.
- **Integration encryption key** (`INTEGRATION_ENCRYPTION_KEY`) — must be
  generated and stored in a secret manager.
- **Email delivery** — Supabase email provider configuration (owner decision).
- **Cron scheduling** — the ingestion cron must be scheduled externally
  (Supabase Scheduler or an external trigger) pointing at
  `POST /api/cron/ingestion`.

---

## 14. Rollback and Recovery

See Section 7 (backup) and Section 8. Summary:

- Stop immediately on failure; do not continue.
- Full rollback = restore the pre-deployment backup and re-apply all 59
  migrations in order.
- No reverse migrations exist; single-migration rollback is not generally safe.
- Re-run Sections 9–12 after any recovery.

**[LOCAL]** — Rollback is documented but not testable locally without a live
database.

---

## Deployment Checklist

**[OWNER] — Before starting:**
- [ ] Staging domain supplied
- [ ] Staging Supabase project `wtvjlrjjwpzfcttkrizu` confirmed fresh/empty
- [ ] Staging environment variables configured (names in Section 2)
- [ ] Staging Stripe / AI / CV-service / OAuth integrations configured
- [ ] CLI authenticated (`supabase login`) and linked to the staging ref

**[STAGING] — Migration phase:**
- [ ] Pre-deployment backup taken
- [ ] Remote dry-run (`supabase db push --remote --dry-run`) reviewed — 59 migrations
- [ ] `supabase db push --remote` applied
- [ ] Migration count verified = 59
- [ ] Post-deployment schema + security verification passed

**[STAGING] — Verification phase:**
- [ ] Auth smoke tests passed
- [ ] Profile import tests passed
- [ ] Ingestion and DLQ tests passed
- [ ] Matching and eligibility tests passed
- [ ] Application and approval tests passed
- [ ] Document versioning tests passed
- [ ] Career Agent persistence tests passed
- [ ] GDPR export/deletion verified
- [ ] Billing and webhook verified

**[STAGING] — Sign-off:**
- [ ] Staging is ready for controlled user access
