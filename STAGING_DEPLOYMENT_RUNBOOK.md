# Meridian — Staging Deployment Runbook

**Branch:** `arena/260b01b3-meridian`
**Last updated:** 2026-11-21
**Supabase project ref:** `lbafgsopqkfiqdtpcqrx` (production — do NOT modify)

This runbook covers the controlled staging deployment of Meridian. Each step
is tagged with its verification level:

- **[LOCAL]** — Can be verified by Arena locally (repo-side tests, build).
- **[STAGING]** — Requires a live staging Supabase project and deployment.
- **[OWNER]** — Requires owner-supplied configuration or decision.

---

## 1. Required Environment Variables (by name only)

**[OWNER]** — Values must be supplied for the staging environment. Do not
commit real values to Git.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Staging Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side service-role key for staging project |
| `INGESTION_CRON_SECRET` | Shared secret for the ingestion cron route |
| `STRIPE_SECRET_KEY` | Stripe secret key (staging account) |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret (staging) |
| `AI_PROVIDER_API_KEY` | AI provider API key (staging account) |
| `CV_PARSER_URL` | URL of the CV parser service (staging) |
| `MALWARE_SCANNER_URL` | URL of the malware scanner service (staging) |

**[LOCAL]** — Verify the app reads these from `process.env` and does not
hardcode any values.

---

## 2. Required Supabase Project Settings

**[OWNER]** — These settings must be configured on the staging Supabase project.

| Setting | Required Value | Notes |
|---|---|---|
| Site URL | `https://staging.<DOMAIN>` | **Owner must supply domain** |
| Redirect allow-list | `https://staging.<DOMAIN>/*` | **Owner must supply domain** |
| Email auth | Enabled | |
| Phone auth | Enabled or disabled (decision) | |
| Email confirmation | Required (no auto-confirm) | |
| Password reset | Email-based, redirect to staging domain | |
| Refresh token rotation | Enabled (10s reuse) | |
| JWT expiry | 3600s | |
| Signup | Enabled or disabled (decision) | If using seed data, disable |
| Storage bucket | `career-documents` | Non-public, MIME-restricted (PDF, DOCX) |
| Realtime | Not required | App has zero Realtime dependency |

**Constraint:** Do NOT modify the production project (`lbafgsopqkfiqdtpcqrx`).
Create a separate staging project or use a database branch.

---

## 3. Required Migration Order

**Total local migrations:** 57 (55 original + 2 new this sprint)
**Applied remotely:** 40
**Pending:** 17

### Block 1 — Application Integration (must precede code deployment)

Apply in this exact order. These migrations add the tables, columns, and RPCs
that the deployed application code depends on.

| Order | Migration | Purpose |
|---|---|---|
| 1 | `20261121240000_comprehensive_profile` | Adds 8 columns to `profiles` |
| 2 | `2026112130000_profile_normalized_tables` | Creates 7 normalized profile tables + RPCs |
| 3 | `2026112130200_application_documents_claims` | Adds document versioning columns + RPCs |
| 4 | `2026112130300_notifications_ai_tasks_cron` | Creates notifications, ai_tasks, cron_jobs + RPCs |
| 5 | `2026112130500_logging_gdpr` | Creates app_logs + GDPR RPCs |
| 6 | `2026112131100_ingestion_dead_letter` | Creates DLQ table + RPCs |
| 7 | `2026112133100_fix_ai_task_finish_column` | Fixes finish_ai_task function definition |
| 8 | `2026112133300_source_ingestion_events` | Creates source event table + RPC (NEW) |
| 9 | `2026112133400_mission12_job_schema` | Creates job_source_links, job_enrichments, canonical view (NEW) |
| 10 | `2026112133000_gdpr_export_completeness` | Enriches gdpr_export_user RPC |

### Block 2 — Feature Activation (can follow application integration)

Apply after Block 1 and after code deployment. These activate features that
are not required for basic application functionality.

| Order | Migration | Purpose |
|---|---|---|
| 11 | `20261121241000_job_match_eligibility` | Adds eligibility column to job_matches |
| 12 | `20261121242000_ai_usage_career_task` | Adds ai_task_type to ai_usage_observations |
| 13 | `2026112130100_job_requirements` | Creates job_requirements table + RPC |
| 14 | `2026112130400_ai_provider_config_cost` | Creates ai_model_configs + cost columns |
| 15 | `2026112131000_profile_skills_dedup` | Adds dedupe_key to profile_skills |
| 16 | `2026112131200_career_agent_conversations` | Creates agent conversation tables + RPCs |
| 17 | `2026112133200_notification_dedup` | Adds dedup_key to notifications |

**[LOCAL]** — Migration order is verified by `tests/staging-migration-compatibility.test.ts` (version uniqueness, strictly increasing).

---

## 4. Pre-Deployment Backup Requirements

**[STAGING]** — Before applying any migrations to the staging project:

1. **Database backup:** Export the full database dump (`pg_dump` or Supabase
   console backup). Staging is a fresh project, so this is a baseline backup.
2. **Schema snapshot:** Record the current `information_schema.tables`,
   `pg_proc`, and `pg_policies` state for comparison.
3. **Migration record:** Verify the `supabase_migrations.schema_migrations`
   table shows exactly 40 applied migrations.
4. **Storage:** Verify the `career-documents` bucket exists and is empty.
5. **Auth:** Verify no staging users exist yet (clean slate).

---

## 5. Migration Execution Procedure

**[STAGING]** — Apply migrations via the Supabase CLI or dashboard.

```bash
# Connect to the staging Supabase project
npx supabase db push --linked --schema public

# OR apply each migration file individually via the SQL editor:
# For each file in supabase/migrations/ (in the order listed above):
#   1. Open the file content
#   2. Execute in the Supabase SQL editor
#   3. Verify no errors
#   4. Verify the migration appears in supabase_migrations.schema_migrations
```

**Critical:** Apply migrations ONE AT A TIME. If a migration fails:
1. Stop immediately.
2. Do not apply subsequent migrations.
3. Roll back the failed migration (see Section 16).
4. Investigate and fix before retrying.

**[LOCAL]** — Migration SQL syntax is verified by:
- `tests/backend-migrations-sql.test.ts` (pg-mem DDL execution)
- `tests/staging-migration-compatibility.test.ts` (syntax, ordering, contracts)
- `tests/mission12-job-schema.test.ts` (job schema migration)
- `tests/source-ingestion-events.test.ts` (source events migration)

---

## 6. Post-Migration Schema Verification

**[STAGING]** — After all 17 migrations are applied, verify:

```sql
-- Verify all new tables exist
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
AND table_name IN (
  'notifications', 'notification_preferences', 'ai_tasks', 'cron_jobs',
  'ai_model_configs', 'app_logs', 'ingestion_dead_letters',
  'agent_conversations', 'agent_messages',
  'profile_languages', 'profile_skills', 'profile_work_authorizations',
  'profile_certifications', 'profile_licenses', 'profile_preferences',
  'job_requirements', 'source_ingestion_events',
  'job_source_links', 'job_enrichments'
);

-- Verify the canonical view exists
SELECT * FROM information_schema.views
WHERE table_name = 'job_source_board_canonical';

-- Verify new columns exist
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
AND (column_name IN ('languages', 'licenses', 'certifications',
  'work_authorization', 'employment_preferences', 'salary_expectations',
  'career_goals', 'additional_qualifications', 'eligibility',
  'version_number', 'claims_json', 'approved_flag', 'approved_at',
  'estimated_cost_usd', 'pricing_snapshot', 'dedup_key',
  'ai_task_type', 'dedupe_key'))
ORDER BY table_name, column_name;

-- Verify new RPCs exist
SELECT p.proname, p.prosecdef
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
AND p.proname IN (
  'save_profile_sections', 'sync_profile_sections', 'save_profile_skills',
  'replace_job_requirements', 'can_transition_application',
  'transition_application_status', 'approve_document_version',
  'notify_user', 'mark_notifications_read', 'begin_ai_task', 'finish_ai_task',
  'record_cron_run', 'seed_model_config', 'user_ai_spend_usd',
  'log_event', 'gdpr_export_user', 'gdpr_delete_user',
  'record_ingestion_dead_letter', 'resolve_ingestion_dead_letter',
  'record_source_ingestion_event',
  'append_agent_message', 'list_agent_conversation', 'clear_agent_conversation'
);

-- Verify migration count
SELECT count(*) FROM supabase_migrations.schema_migrations;
-- Expected: 57
```

**[LOCAL]** — Schema verification logic is tested in
`tests/staging-migration-compatibility.test.ts` (table contracts, RPC contracts).

---

## 7. Authentication Smoke Tests

**[STAGING]** — After deployment:

1. **Sign up:** Create a new user via email/password on staging.
2. **Email confirmation:** Verify the confirmation email is sent and the link
   works with the staging domain.
3. **Login:** Verify a confirmed user can log in.
4. **Password reset:** Request a reset, verify the email, and complete the reset.
5. **Session refresh:** Verify the session persists across page navigation.
6. **OAuth (if configured):** Verify OAuth callback flow (none configured by default).
7. **Session expiry:** Verify JWT expires after 3600s and refresh works.

**[LOCAL]** — Auth flows are tested in `tests/auth-actions.test.ts`,
`tests/auth-callback.test.ts`, `tests/auth-credentials.test.ts`.

---

## 8. Profile Import and Persistence Tests

**[STAGING]** —

1. Upload a PDF CV to the `career-documents` bucket.
2. Run the CV extraction flow.
3. Verify the `profile_imports` row is created with status `pending`.
4. Approve the import.
5. Verify `profiles` row is updated with the extracted fields.
6. Verify normalized profile tables (`profile_languages`, `profile_skills`, etc.)
   are populated.
7. Verify `save_profile_if_unchanged` RPC works (idempotency check).
8. Verify `save_profile_sections` RPC works for normalized profile data.

**[LOCAL]** — Profile persistence is tested in `tests/profile-form.test.ts`,
`tests/profile-model.test.ts`, `tests/mission12-store.test.ts`.

---

## 9. Job Ingestion and DLQ Tests

**[STAGING]** —

1. Add a `job_boards` row (e.g., greenhouse, test board).
2. Trigger the ingestion cron (`POST /api/cron/ingestion` with cron secret).
3. Verify an `ingestion_tasks` row is created and claimed.
4. Verify `commit_ingestion_batch` inserts/updates `jobs` rows.
5. Verify `finish_ingestion_task` marks the task as succeeded.
6. Verify `record_source_ingestion_event` inserts a row in `source_ingestion_events`.
7. Verify `record_ingestion_dead_letter` inserts a row in `ingestion_dead_letters`
   when a listing is rejected.
8. Verify `resolve_ingestion_dead_letter` marks a DLQ entry as resolved.

**[LOCAL]** — Ingestion and DLQ are tested in `tests/ingestion-worker.test.ts`,
`tests/ingestion-dlq.test.ts`, `tests/ingestion-cron-route.test.ts`,
`tests/source-ingestion-events.test.ts`, `tests/mission12-rpc.test.ts`.

---

## 10. Job Matching and Eligibility Tests

**[STAGING]** —

1. Verify `job_matches` rows are created with the `eligibility` column populated.
2. Verify `replace_job_requirements` RPC creates/updates `job_requirements` rows.
3. Run the matching pipeline and verify `job_matches` rows have `analysis` data.
4. Verify the eligibility engine produces valid JSON in the `eligibility` column.

**[LOCAL]** — Matching is tested in `tests/match.test.ts`,
`tests/eligibility-engine.test.ts`, `tests/eligibility-state-invariants.test.ts`.

---

## 11. Application Creation and Approval Tests

**[STAGING]** —

1. Create an application from a saved job.
2. Verify `applications` row is created with `status` and `notes`.
3. Verify `can_transition_application` RPC allows valid status transitions.
4. Verify `transition_application_status` RPC updates the status.
5. Verify `approve_document_version` RPC sets `approved_flag` and `approved_at`.
6. Verify `record_manual_application` RPC creates an `application_approvals` row.
7. Verify application events are recorded in `application_events`.

**[LOCAL]** — Application workflow is tested in `tests/e2e-workflow-integration.test.ts`,
`tests/document-versioning-actions.test.ts`, `tests/approval-claims-validation.test.ts`.

---

## 12. Document Generation and Versioning Tests

**[STAGING]** —

1. Generate a document for an application.
2. Verify `application_documents` row is created with `version_number = 1`.
3. Verify `claims_json` is populated.
4. Verify `approve_document_version` sets `approved_flag = true`.
5. Generate a new version and verify `version_number` increments.
6. Verify document download routes work (PDF and DOCX).

**[LOCAL]** — Document versioning is tested in `tests/document-versioning-actions.test.ts`,
`tests/pdf.test.ts`, `tests/docx.test.ts`, `tests/pdf-route.test.ts`.

---

## 13. Career Agent Persistence Tests

**[STAGING]** —

1. Start a Career Agent conversation.
2. Verify `agent_conversations` row is created.
3. Verify `append_agent_message` RPC adds messages to `agent_messages`.
4. Verify `list_agent_conversation` RPC returns the conversation.
5. Verify `clear_agent_conversation` RPC clears the conversation.
6. Verify `begin_ai_task` and `finish_ai_task` RPCs create/update `ai_tasks` rows.

**[LOCAL]** — Career Agent is tested in `tests/agent-conversation-persistence.test.ts`,
`tests/ai-task-runner.test.ts`.

---

## 14. GDPR Export/Deletion Verification

**[STAGING]** —

1. Call `gdpr_export_user` RPC for a test user.
2. Verify the returned JSON contains all expected tables:
   profiles, profile_skills, profile_languages, profile_work_authorizations,
   profile_certifications, profile_licenses, profile_preferences,
   profile_field_sources, applications, application_documents, job_matches,
   notifications, ai_usage, ai_tasks, billing_subscriptions.
3. Verify no nonexistent columns or tables are referenced.
4. Call `gdpr_delete_user` RPC for a test user.
5. Verify the user's data is deleted from all tables.
6. Verify the auth user is deleted.

**[LOCAL]** — GDPR is tested in `tests/account-export.test.ts`,
`tests/account-deletion.test.ts`.

---

## 15. Billing and Webhook Verification

**[STAGING]** —

1. Configure Stripe staging credentials.
2. Create a checkout session and complete a subscription.
3. Verify `billing_customers` and `billing_subscriptions` rows are created.
4. Send a test webhook event to `/api/stripe/webhook`.
5. Verify `record_billing_subscription` RPC updates the subscription.
6. Verify `claim_checkout` and `release_checkout` RPCs work.
7. Verify the billing portal is accessible.

**[LOCAL]** — Billing is tested in `tests/billing.test.ts`, `tests/webhook.test.ts`.

---

## 16. Rollback and Recovery Procedure

**[STAGING]** —

### Rollback Triggers

- A migration fails mid-application.
- Post-migration verification finds missing objects.
- Smoke tests reveal a critical failure.

### Rollback Steps

1. **Stop the deployment** — Do not apply further migrations.
2. **Identify the failed migration** — Check the Supabase SQL editor error log.
3. **Restore from backup** — If the failure corrupted data, restore from the
   pre-deployment backup (Section 4).
4. **Re-apply migrations** — Re-apply all migrations from the beginning,
   one at a time, in the order specified in Section 3.
5. **Re-run verification** — Re-run Section 6 schema verification.
6. **Re-run smoke tests** — Re-run Sections 7–15.

### Partial Rollback (single migration failure)

If only one migration fails and the rest succeed:
1. Note the failed migration.
2. Fix the migration SQL (if it's a repo-side defect).
3. Re-apply the failed migration alone.
4. Verify the migration record is created.
5. Continue with remaining migrations.

### Recovery from Application Errors

If the application runs but some features fail:
1. Check the application logs for RPC or query errors.
2. Verify the specific table/RPC exists in the database.
3. Cross-reference with the migration matrix in `STAGING_READINESS_REPORT.md`.
4. If an object is missing, apply the corresponding migration.

**[LOCAL]** — Rollback procedures are documented but not testable locally
without a live database.

---

## Deployment Checklist

**[OWNER] — Before starting:**
- [ ] Staging domain supplied
- [ ] Staging Supabase project created
- [ ] Staging environment variables configured
- [ ] Staging Stripe account created
- [ ] Staging AI provider account created

**[STAGING] — Migration phase:**
- [ ] Pre-deployment backup taken
- [ ] Block 1 migrations applied (10 migrations)
- [ ] Post-migration schema verification passed
- [ ] Application code deployed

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

**[STAGING] — Feature activation:**
- [ ] Block 2 migrations applied (7 migrations)
- [ ] Feature smoke tests passed
- [ ] Staging is ready for controlled user access
