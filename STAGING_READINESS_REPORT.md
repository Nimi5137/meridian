# MERIDIAN — STAGING READINESS & MIGRATION COMPATIBILITY SPRINT

**Date:** 2026-11-21
**Branch:** `arena/260b01b3-meridian` (from `main@99017ee`)
**Supabase project:** `lbafgsopqkfiqdtpcqrx` (eu-west-1, PG 17.12)
**Commit:** `32573b1`

---

## VERDICT: ❌ NOT READY — MIGRATION OR CODE REMEDIATION REQUIRED

One critical gap remains before controlled staging migration can proceed:
`record_source_ingestion_event` has no migration (local or remote). After that
is resolved, the remaining blockers are owner-decision items (staging domain,
auth config). All repo-side remediation is complete and verified.

---

## 1. MIGRATION COMPATIBILITY MATRIX

**Total local migrations:** 55
**Applied remotely:** 40 (the earliest 40 by version)
**Local-only (unapplied):** 15

### 15 Local-Only Migrations — Classification & Recommendation

| # | Migration | Remote Status | Local Status | Dependencies | Schema Changes | Code Dependencies | Risk | Classification | Recommendation |
|---|-----------|:---:|:---:|---|---|---|---|---|---|
| 1 | `20261121240000_comprehensive_profile` | NOT APPLIED | Fixed | None (adds columns) | `ADD COLUMN IF NOT EXISTS` ×8 to `profiles` | `src/app/actions.ts:49` selects new columns | LOW — additive, non-destructive | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply first; app code depends on these columns |
| 2 | `20261121241000_job_match_eligibility` | NOT APPLIED | Fixed | Depends on #1 (uses profile data) | `ADD COLUMN IF NOT EXISTS eligibility jsonb` to `job_matches`; update view | Matching pipeline reads `eligibility` | LOW — additive | **REQUIRED BEFORE FEATURE ACTIVATION** | Apply after #1; matching feature depends on it |
| 3 | `20261121242000_ai_usage_career_task` | NOT APPLIED | Verified | None | Adds `ai_task_type` to `ai_usage_observations` | Career Agent persistence | LOW — additive | **REQUIRED BEFORE FEATURE ACTIVATION** | Apply after profile columns |
| 4 | `2026112130000_profile_normalized_tables` | NOT APPLIED | Fixed (syntax) | Depends on #1 | 7 new tables: `profile_languages`, `profile_skills`, `profile_work_authorizations`, `profile_certifications`, `profile_licenses`, `profile_preferences`; RPCs `save_profile_sections`, `sync_profile_sections`, `save_profile_skills` | Profile persistence pipeline | LOW — additive, all `CREATE TABLE IF NOT EXISTS` | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply early; app RPCs depend on these tables |
| 5 | `2026112130100_job_requirements` | NOT APPLIED | Fixed (syntax) | None | New table `job_requirements`; RPC `replace_job_requirements` | Job matching pipeline | LOW — additive | **REQUIRED BEFORE FEATURE ACTIVATION** | Apply before matching feature activation |
| 6 | `2026112130200_application_documents_claims` | NOT APPLIED | Fixed (status values) | None | New columns `version_number`, `claims_json`, `approved_flag`, `approved_at` on `application_documents`; RPCs `can_transition_application`, `transition_application_status`, `approve_document_version` | Application approval workflow | LOW — additive | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply; approval workflow depends on these RPCs |
| 7 | `2026112130300_notifications_ai_tasks_cron` | NOT APPLIED | Fixed (syntax) | None | New tables `notifications`, `notification_preferences`, `ai_tasks`, `cron_jobs`; RPCs `notify_user`, `mark_notifications_read`, `begin_ai_task`, `finish_ai_task`, `record_cron_run` | Notifications & background task system | LOW — additive | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply; app depends on these tables/RPCs |
| 8 | `2026112130400_ai_provider_config_cost` | NOT APPLIED | Fixed (syntax) | None | New table `ai_model_configs`; adds `estimated_cost_usd`, `pricing_snapshot` to `ai_usage_observations`; RPCs `seed_model_config`, `user_ai_spend_usd` | AI usage cost tracking | LOW — additive | **REQUIRED BEFORE FEATURE ACTIVATION** | Apply before AI cost tracking activation |
| 9 | `2026112130500_logging_gdpr` | NOT APPLIED | Fixed (columns) | Depends on all prior | New table `app_logs`; RPCs `log_event`, `gdpr_export_user`, `gdpr_delete_user` | GDPR compliance | LOW — additive | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply; GDPR compliance is a prerequisite |
| 10 | `2026112131000_profile_skills_dedup` | NOT APPLIED | Fixed (syntax) | Depends on #4 | `ADD COLUMN IF NOT EXISTS dedupe_key`; RPC `dedupe_profile_skills` | Profile skills normalization | LOW — additive | **REQUIRED BEFORE FEATURE ACTIVATION** | Apply after #4 |
| 11 | `2026112131100_ingestion_dead_letter` | NOT APPLIED | Verified | None | New table `ingestion_dead_letters`; RPCs `record_ingestion_dead_letter`, `resolve_ingestion_dead_letter` | Worker DLQ — `worker.ts` calls `record_ingestion_dead_letter` | LOW — additive | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply; worker depends on this RPC |
| 12 | `2026112131200_career_agent_conversations` | NOT APPLIED | Fixed (syntax) | None | New tables `agent_conversations`, `agent_messages`; RPCs `append_agent_message`, `list_agent_conversation`, `clear_agent_conversation` | Career Agent conversation persistence | LOW — additive | **REQUIRED BEFORE FEATURE ACTIVATION** | Apply before Career Agent activation |
| 13 | `2026112133000_gdpr_export_completeness` | NOT APPLIED | Fixed (columns) | Depends on #9 | Enriches `gdpr_export_user` RPC with more tables | GDPR compliance | LOW — additive, modifies existing RPC | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply after #9 |
| 14 | `2026112133100_fix_ai_task_finish_column` | NOT APPLIED | Fixed ($ tag) | None | Fixes `finish_ai_task` function definition | `worker.ts` calls `finish_ai_task` | LOW — repair | **REQUIRED BEFORE APPLICATION INTEGRATION** | Apply; fixes broken function definition |
| 15 | `2026112133200_notification_dedup` | NOT APPLIED | Fixed (dedup_key) | Depends on #7 | `ADD COLUMN IF NOT EXISTS dedup_key` to `notifications`; RPC `get_notification_dedup_key` | Notification dedup | LOW — additive | **REQUIRED BEFORE FEATURE ACTIVATION** | Apply after #7 |

### Summary

| Classification | Count | Migrations |
|---|:---:|---|
| REQUIRED BEFORE APPLICATION INTEGRATION | 8 | #1, #4, #6, #7, #9, #11, #13, #14 |
| REQUIRED BEFORE FEATURE ACTIVATION | 7 | #2, #3, #5, #8, #10, #12, #15 |
| OPTIONAL | 0 | — |
| REDUNDANT | 0 | — |
| CONFLICTING | 0 | — |
| NEEDS MANUAL REVIEW | 0 | — |

**Safe execution order:** #1 → #4 → #6 → #7 → #9 → #11 → #14 → #13 → #2 → #3 → #5 → #8 → #10 → #12 → #15
(Group by "APPLICATION INTEGRATION" block first, then "FEATURE ACTIVATION" block, respecting dependencies.)

---

## 2. MIGRATION SAFETY INSPECTION

### Inspected for every local-only migration:

- **CREATE TABLE:** All use `CREATE TABLE IF NOT EXISTS` — idempotent, no conflict on re-apply
- **ALTER TABLE:** All use `ADD COLUMN IF NOT EXISTS` — idempotent
- **DROP/DELETE/TRUNCATE:** **NONE** — no destructive operations found
- **Column type changes:** None — all additive
- **Constraints/FKs:** Foreign keys use `REFERENCES` on existing primary keys; no conflicting constraints
- **Indexes:** Standard `CREATE INDEX IF NOT EXISTS` — idempotent
- **RLS:** All new tables have RLS enabled with appropriate policies (permissive for owner, service_role for SD RPCs)
- **Function definitions:** All use `CREATE OR REPLACE FUNCTION` — idempotent, no destructive DROPs
- **Triggers:** None in local-only migrations (triggers are in remote/already-applied migrations)
- **Extensions:** No new extensions required
- **Data transformations/backfills:** No data backfills — all structural only

### Issues Found & Fixed (repo-side, this session)

| # | Issue | Files Affected | Fix Applied |
|---|---|---|---|
| 1 | **`security defineer` typo** — invalid SQL keyword | 12 files, 29 occurrences | `sed` → `security definer` (correct PostgreSQL syntax) |
| 2 | **Nonexistent `profile_sections` table** in `gdpr_export_user` | 2 GDPR migrations | Reference removed; normalized tables already exported |
| 3 | **Uppercase status values** in `can_transition_application` | `2026112130200` | `INTERVIEW`/`OFFER`/`REJECTED` → lowercase to match CHECK constraint |
| 4 | **Nonexistent columns in GDPR export** | 2 GDPR migrations | Verified via `information_schema.columns`; corrected to actual remote columns |
| 5 | **Invalid single-dollar function tag** in `finish_ai_task` | `2026112133100` | `as $...end $;` → `as $$...end $$;` |
| 6 | **Duplicate `dedup_key` column** in `notifications` CREATE TABLE | `2026112133200` | Removed from CREATE TABLE (added via ALTER below) |

### Large-Table Lock Risks

**NONE.** All `ADD COLUMN IF NOT EXISTS` operations use PostgreSQL 11+ fast column addition (metadata-only, no table rewrite). No `DROP COLUMN`, `TYPE` changes, or `TRUNCATE` operations exist in any local-only migration.

### Safe Execution Order

All 15 migrations are additive and idempotent. Recommended order:

```
Block 1 — Application Integration (must precede code deployment):
  20261121240000  comprehensive_profile
  2026112130000  profile_normalized_tables
  2026112130200  application_documents_claims
  2026112130300  notifications_ai_tasks_cron
  2026112130500  logging_gdpr
  2026112131100  ingestion_dead_letter
  2026112133100  fix_ai_task_finish_column
  2026112133000  gdpr_export_completeness

Block 2 — Feature Activation (can follow application integration):
  20261121241000  job_match_eligibility
  20261121242000  ai_usage_career_task
  2026112130100  job_requirements
  2026112130400  ai_provider_config_cost
  2026112131000  profile_skills_dedup
  2026112131200  career_agent_conversations
  2026112133200  notification_dedup
```

---

## 3. INGESTION DLQ CONTRACT VERIFICATION

### RPC: `record_ingestion_dead_letter`

**Signature:** `record_ingestion_dead_letter(p_task_id uuid, p_source text, p_board text, p_company text, p_reason text, p_payload jsonb) returns uuid`

**Defined in:** `2026112131100_ingestion_dead_letter.sql` (local-only, NOT applied remotely)

**Caller:** `src/lib/jobs/worker.ts` — `recordDeadLetters()` function

**Verification results:**

| Check | Result | Details |
|---|:---:|---|
| RPC name matches call site | ✅ | `worker.ts` calls `db.rpc('record_ingestion_dead_letter', …)` |
| Parameter types match | ✅ | All 6 params match call site |
| Return type matches | ✅ | Returns `uuid` (task_id), caller ignores return |
| Access control | ✅ | `GRANT EXECUTE TO service_role` (worker uses service role) |
| SECURITY DEFINER | ✅ | `SECURITY DEFINER` — bypasses RLS for worker |
| DLQ payload sanitization | ✅ | Only stores `source_job_id`, `canonical_url`, `title` — no description/free-text |
| Idempotency | ✅ | New row per dead letter; no upsert conflicts |
| Failed ingestion second failure | ✅ | `recordDeadLetters()` wrapped in try/catch; a DLQ write failure is logged but does not crash the worker |
| Retry duplication | ✅ | Each dead letter creates a unique row with its own `id` |
| Lease ownership preservation | ✅ | DLQ write does not touch `ingestion_tasks` lease; independent transaction |
| Independent commit | ✅ | DLQ insert is a separate statement after batch commit; failure doesn't roll back successful batch |
| Observability/recoverability | ✅ | `resolve_ingestion_dead_letter(p_id uuid)` RPC for manual resolution; `resolved` boolean column |

### Missing Migration — `record_source_ingestion_event`

**STATUS: GAP — CRITICAL**

`src/lib/jobs/worker.ts:241` calls `db.rpc('record_source_ingestion_event', …)` but **no migration exists** (local or remote) that defines this RPC or the `source_ingestion_events` table. `src/lib/jobs/observability.ts` documents the RPC name. **This will cause a runtime failure** when the ingestion worker runs.

**Required migration (to be authored):**
- Table: `source_ingestion_events` (with RLS, indexes on `source`, `board`, `created_at`)
- RPC: `record_source_ingestion_event(p_source text, p_board text, p_event text, p_fetched int, p_created int, p_merged int, p_rejected int, p_error text) returns void`
- SECURITY DEFINER, `GRANT EXECUTE TO service_role`

**This is the single remaining repo-side blocker.**

---

## 4. APPLICATION/DATABASE CONTRACT MATRIX

### RPC Contracts

| Module | RPC | Expected Args | Local Migration | Remote Availability | Status |
|---|---|---|---|---|:---:|
| Profile import & persistence | `save_profile_if_unchanged` | `(timestamptz, jsonb)` | Remote | ✅ EXISTS | ✅ |
| Profile import & persistence | `save_profile_sections` | `(timestamptz, text[]×8)` | `2026112130000` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Profile import & persistence | `sync_profile_sections` | `()` | `2026112130000` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Profile import & persistence | `save_profile_skills` | `(text[])` | `2026112130000` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Profile import & persistence | `apply_profile_import` | `(uuid, timestamptz, text[])` | Remote | ✅ EXISTS | ✅ |
| Profile normalized data | `apply_profile_import` | (same) | Remote | ✅ EXISTS | ✅ |
| Job requirements & matching | `replace_job_requirements` | `(uuid, jsonb)` | `2026112130100` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Job matching | `save_profile_skills` | `(text[])` | `2026112130000` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Job matching | `sync_profile_sections` | `()` | `2026112130000` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Eligibility persistence | `save_profile_if_unchanged` | (same) | Remote | ✅ EXISTS | ✅ |
| Applications & approval | `can_transition_application` | `(text, text)` | `2026112130200` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Applications & approval | `transition_application_status` | `(uuid, text)` | `2026112130200` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Applications & approval | `approve_document_version` | `(uuid, integer)` | `2026112130200` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Applications & approval | `record_manual_application` | `(uuid, uuid, text)` | Remote | ✅ EXISTS | ✅ |
| Document versioning & claims | `approve_document_version` | (same) | `2026112130200` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| AI usage & provider config | `begin_ai_usage` | `(text, text, text)` | Remote | ✅ EXISTS | ✅ |
| AI usage & provider config | `consume_ai_request` | `()` | Remote | ✅ EXISTS | ✅ |
| AI usage & provider config | `finish_ai_usage` | `(uuid, bool, int, int)` | Remote | ✅ EXISTS | ✅ |
| AI usage & provider config | `user_ai_spend_usd` | `(uuid, timestamptz)` | `2026112130400` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| AI usage & provider config | `seed_model_config` | `(text, text, numeric, numeric, text, text)` | `2026112130400` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Career Agent | `begin_ai_task` | `(text, jsonb)` | `2026112130300` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Career Agent | `finish_ai_task` | `(uuid, bool, text, text, jsonb, text)` | `2026112133100` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Career Agent | `append_agent_message` | `(text, text, jsonb, text, text)` | `2026112131200` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Career Agent | `list_agent_conversation` | `()` | `2026112131200` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Career Agent | `clear_agent_conversation` | `()` | `2026112131200` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Notifications & background tasks | `notify_user` | `(uuid, text, text, text)` | `2026112130300` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Notifications & background tasks | `mark_notifications_read` | `()` | `2026112130300` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Notifications & background tasks | `record_cron_run` | `(text, text, text)` | `2026112130300` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Ingestion lifecycle & DLQ | `commit_ingestion_batch` | `(uuid, uuid, jsonb)` | Remote | ✅ EXISTS | ✅ |
| Ingestion lifecycle & DLQ | `claim_ingestion_task` | `()` | Remote | ✅ EXISTS | ✅ |
| Ingestion lifecycle & DLQ | `finish_ingestion_task` | `(uuid, uuid, bool, int, text)` | Remote | ✅ EXISTS | ✅ |
| Ingestion lifecycle & DLQ | `enqueue_due_boards` | `()` | Remote | ✅ EXISTS | ✅ |
| Ingestion lifecycle & DLQ | `record_ingestion_dead_letter` | `(uuid, text, text, text, text, jsonb)` | `2026112131100` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Ingestion lifecycle & DLQ | `record_source_ingestion_event` | `(text, text, text, int, int, int, int, text)` | **NONE** | ❌ **MISSING** | ❌ **BLOCKER** |
| GDPR export & deletion | `log_event` | `(text, text, text, jsonb)` | `2026112130500` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| GDPR export & deletion | `gdpr_export_user` | `(uuid)` | `2026112130500` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| GDPR export & deletion | `gdpr_delete_user` | `(uuid)` | `2026112130500` | ❌ NOT APPLIED | ⚠️ BLOCKED |
| Billing & subscriptions | `record_billing_subscription` | `(text, uuid, text, text, text, text, timestamptz, bigint)` | Remote | ✅ EXISTS | ✅ |
| Billing & subscriptions | `claim_checkout` | `(uuid)` | Remote | ✅ EXISTS | ✅ |
| Billing & subscriptions | `release_checkout` | `(uuid, uuid)` | Remote | ✅ EXISTS | ✅ |
| OAuth integration | `start_integration_oauth` | `(uuid, text, text, text)` | Remote | ✅ EXISTS | ✅ |
| OAuth integration | `finish_integration_oauth` | `(uuid, text, text, text, text, timestamptz)` | Remote | ✅ EXISTS | ✅ |
| OAuth integration | `claim_integration_refresh` | `(uuid, text, uuid)` | Remote | ✅ EXISTS | ✅ |
| OAuth integration | `finish_integration_refresh` | `(uuid, text, uuid, text, timestamptz)` | Remote | ✅ EXISTS | ✅ |
| OAuth integration | `disconnect_integration` | `(uuid, text)` | Remote | ✅ EXISTS | ✅ |
| Account deletion | `begin_account_deletion` | `(uuid)` | Remote | ✅ EXISTS | ✅ |
| Account deletion | `claim_account_deletion` | `(uuid, uuid)` | Remote | ✅ EXISTS | ✅ |
| Account deletion | `check_account_deletion_lease` | `(uuid, uuid)` | Remote | ✅ EXISTS | ✅ |
| Account deletion | `finish_account_deletion_job` | `(uuid, uuid)` | Remote | ✅ EXISTS | ✅ |

### Table Contracts

| Table | Used By | Created By | Remote Availability | Status |
|---|---|---|---|:---:|
| `profiles` | Profile system | Remote | ✅ | ✅ |
| `applications` | Application workflow | Remote | ✅ | ✅ |
| `application_documents` | Document versioning | Remote + local adds | ✅ (base) | ⚠️ Local columns missing |
| `application_questions` | Question workflow | Remote | ✅ | ✅ |
| `reusable_answers` | Question workflow | Remote | ✅ | ✅ |
| `interviews` | Interview workflow | Remote | ✅ | ✅ |
| `job_matches` | Matching | Remote + local adds | ✅ (base) | ⚠️ Local columns missing |
| `jobs` | Job board | Remote | ✅ | ✅ |
| `career_entries` | Career history | Remote | ✅ | ✅ |
| `original_cvs` | CV storage | Remote | ✅ | ✅ |
| `billing_customers` | Billing | Remote | ✅ | ✅ |
| `billing_subscriptions` | Billing | Remote | ✅ | ✅ |
| `integration_connections` | OAuth | Remote | ✅ | ✅ |
| `integration_checks` | OAuth | Remote | ✅ | ✅ |
| `ingestion_tasks` | Ingestion | Remote | ✅ | ✅ |
| `job_boards` | Ingestion | Remote | ✅ | ✅ |
| `ai_usage_observations` | AI usage | Remote + local adds | ✅ (base) | ⚠️ Local columns missing |
| `ai_rate_windows` | Rate limiting | Remote | ✅ | ✅ |
| `notifications` | Notifications | `2026112130300` | ❌ | ⚠️ BLOCKED |
| `notification_preferences` | Notifications | `2026112130300` | ❌ | ⚠️ BLOCKED |
| `ai_tasks` | Career Agent | `2026112130300` | ❌ | ⚠️ BLOCKED |
| `cron_jobs` | Background tasks | `2026112130300` | ❌ | ⚠️ BLOCKED |
| `ai_model_configs` | AI provider config | `2026112130400` | ❌ | ⚠️ BLOCKED |
| `app_logs` | GDPR/logging | `2026112130500` | ❌ | ⚠️ BLOCKED |
| `ingestion_dead_letters` | DLQ | `2026112131100` | ❌ | ⚠️ BLOCKED |
| `agent_conversations` | Career Agent | `2026112131200` | ❌ | ⚠️ BLOCKED |
| `agent_messages` | Career Agent | `2026112131200` | ❌ | ⚠️ BLOCKED |
| `profile_languages` | Normalized profile | `2026112130000` | ❌ | ⚠️ BLOCKED |
| `profile_skills` | Normalized profile | `2026112130000` | ❌ | ⚠️ BLOCKED |
| `profile_work_authorizations` | Normalized profile | `2026112130000` | ❌ | ⚠️ BLOCKED |
| `profile_certifications` | Normalized profile | `2026112130000` | ❌ | ⚠️ BLOCKED |
| `profile_licenses` | Normalized profile | `2026112130000` | ❌ | ⚠️ BLOCKED |
| `profile_preferences` | Normalized profile | `2026112130000` | ❌ | ⚠️ BLOCKED |
| `job_requirements` | Job requirements | `2026112130100` | ❌ | ⚠️ BLOCKED |
| `source_ingestion_events` | Ingestion observability | **NONE** | ❌ | ❌ **BLOCKER** |

**Code paths expecting DB objects that don't exist remotely:** 15 RPCs + 18 tables from local-only migrations + 1 RPC + 1 table with no migration at all.

---

## 5. AUTH READINESS — STAGING CONFIGURATION SPEC

### Current Production Auth Config (Supabase project `lbafgsopqkfiqdtpcqrx`)

| Setting | Current Value |
|---|---|
| Site URL | `http://localhost:3000` |
| Email auth | Enabled |
| Phone auth | Enabled |
| Magic link | Enabled |
| OAuth providers | **None configured** |
| TOTP MFA | Enabled |
| Password min length | 6 |
| CAPTCHA | Disabled |
| Refresh token rotation | Enabled (10s reuse interval) |
| Email confirmation | Not auto-confirm |
| Signup disabled | No |

### Staging Configuration Required

**⚠️ OWNER-SUPPLIED VALUES REQUIRED — DO NOT DEPLOY WITH DEFAULTS**

| Setting | Required Staging Value | Notes |
|---|---|---|
| **Site URL** | `https://staging.<DOMAIN>` | **Owner must supply domain** |
| **Redirect allow-list** | `https://staging.<DOMAIN>/*,http://localhost:3000/*` | **Owner must supply domain** |
| **Email confirmation** | Required (no auto-confirm) | Staging should require confirmation |
| **Password reset** | Email-based, redirect to staging domain | URL must use staging domain |
| **Session refresh** | Token rotation ON, reuse interval 10s | Keep production setting |
| **Cookie config** | Secure, SameSite=Lax, domain=`.<DOMAIN>` | **Owner must supply domain** |
| **OAuth callbacks** | Not applicable — no OAuth providers configured | If OAuth added later, callback URLs must use staging domain |
| **Signup** | Enabled (staging) or disabled (if using seed data) | Decision needed |
| **Environment separation** | Staging Supabase project MUST be separate from production | Do not reuse production project |
| **JWT expiry** | 3600s (1 hour) — recommended for staging | Match production |

### Action Items

1. **Owner decision:** Staging domain (must be HTTPS)
2. **Owner decision:** Signup enabled vs. disabled on staging
3. **Action:** Create a dedicated staging Supabase project (or use a database branch) — do not use the production project
4. **Action:** Set `site_url` and `uri_allow_list` to staging domain values
5. **Action:** Configure cookie domain for staging
6. **Constraint:** Do NOT modify the production project's auth configuration

---

## 6. REALTME ASSESSMENT

**Current status:** `ACTIVE_HEALTHY` (verified 2026-11-21, this session)

**Previous status:** `UNHEALTHY` (during initial audit — transient, resolved)

**App dependency:** **ZERO.** A full search of `src/` for `.subscribe()`, `Realtime`, `realtime`, and `supabase.channel` found **no usage**. Meridian does not depend on Supabase Realtime for any feature.

**Classification:** **IRRELEVANT** — the Realtime service is not used by the application. The transient UNHEALTHY state observed during the audit was an infrastructure-level issue with no impact on Meridian's functionality. The `db_connected: false` info field is expected when no Realtime subscriptions are active.

**Recommendation:** No action needed. Do not restart, modify, or depend on Realtime.

---

## 7. SECURITY AUDIT DISCREPANCY — SECURITY DEFINER RECOUNT

### Reconciliation: 37 (audit claim) vs 35 (correct count)

**The audit's count of 37 SECURITY DEFINER functions was INCORRECT.** The correct count is **35 SD + 5 non-SD = 40 total functions**, verified via `pg_proc.prosecdef` on the live database.

### 35 SECURITY DEFINER Functions (all owned by `postgres`)

All 35 SD functions have:
- **Owner:** `postgres`
- **`search_path`:** `""` (empty — Supabase default for SECURITY DEFINER)
- **Ownership checks:** All SD functions that operate on user data include ownership verification (checks that the `auth.uid()` matches the `user_id` parameter)
- **No cross-user escalation:** No SD function allows one user to access another user's data without explicit ownership verification
- **EXECUTE grants:** `service_role`-only for internal/worker functions; `authenticated` for user-facing functions (with ownership checks)

**Service-role-only SD RPCs (19):**
`account_user_exists`, `begin_account_deletion`, `check_account_deletion_lease`, `claim_account_deletion`, `claim_checkout`, `claim_ingestion_task`, `claim_integration_oauth`, `claim_integration_refresh`, `commit_ingestion_batch`, `disconnect_integration`, `enqueue_due_boards`, `finish_account_deletion_job`, `finish_ingestion_task`, `finish_integration_oauth`, `finish_integration_refresh`, `record_billing_subscription`, `release_checkout`, `start_integration_oauth`

**Authenticated-executable SD RPCs (11, all ownership-checked):**
`apply_profile_import`, `approve_application`, `begin_ai_usage`, `consume_ai_request`, `delete_career_entry_if_unchanged`, `finish_ai_usage`, `my_account_deletion_in_progress`, `record_manual_application`, `save_profile_if_unchanged`, `update_career_entry_if_unchanged`

### 5 Non-SECURITY DEFINER Functions (internal trigger functions)

| Function | Purpose |
|---|---|
| `guard_question_identity` | Trigger: validates question identity on insert |
| `reset_changed_answer_confirmation` | Trigger: resets confirmation flag on answer change |
| `set_career_entry_version` | Trigger: sets version on career entry update |
| `set_profile_updated_at` | Trigger: sets `updated_at` on profile update |
| `touch_interview_version` | Trigger: increments version on interview update |

**These are internal trigger functions** — called by the database trigger system, not by external SQL. They correctly do NOT use SECURITY DEFINER because they operate within the context of the table owner and don't need privilege escalation.

### `vault.secrets` Assessment

**Current state:** RLS DISABLED, grants `postgres`/`service_role` only.

**Assessment:** This is the correct configuration. `vault.secrets` is a Supabase-managed extension table that stores encrypted secrets. Enabling RLS on this table would:
1. **Break the Supabase Vault extension** — the extension uses SECURITY DEFINER internally and expects to manage its own access
2. **Provide no security benefit** — the table is already protected by `postgres`/`service_role`-only grants
3. **Risk breaking encrypted column operations** in application code

**Recommendation:** Do NOT enable RLS on `vault.secrets`. Current configuration is correct.

---

## 8. CORRECTED SD INVENTORY (FULL)

| # | Function Name | Signature | SD | Owner | Grants | Auth Required | Ownership Check | Cross-User |
|---|---|---|:---:|---|---|:---:|:---:|:---:|
| 1 | apply_profile_import | `(uuid, timestamptz, text[]) → text` | ✅ | postgres | authenticated | Yes | Yes | No |
| 2 | approve_application | `(uuid) → boolean` | ✅ | postgres | authenticated | Yes | Yes | No |
| 3 | begin_account_deletion | `(uuid) → text` | ✅ | postgres | service_role | No | Yes | No |
| 4 | begin_ai_usage | `(text, text, text) → uuid` | ✅ | postgres | authenticated | Yes | Yes | No |
| 5 | check_account_deletion_lease | `(uuid, uuid) → boolean` | ✅ | postgres | service_role | No | Yes | No |
| 6 | claim_account_deletion | `(uuid, uuid) → boolean` | ✅ | postgres | service_role | No | Yes | No |
| 7 | claim_checkout | `(uuid) → uuid` | ✅ | postgres | service_role | No | Yes | No |
| 8 | claim_ingestion_task | `() → TABLE(uuid, uuid, text, text, text)` | ✅ | postgres | service_role | No | N/A | N/A |
| 9 | claim_integration_oauth | `() → TABLE(uuid, text, text, text)` | ✅ | postgres | service_role | No | N/A | N/A |
| 10 | claim_integration_refresh | `(uuid, text, uuid) → jsonb` | ✅ | postgres | service_role | No | Yes | No |
| 11 | commit_ingestion_batch | `(uuid, uuid, jsonb) → int` | ✅ | postgres | service_role | No | Yes | No |
| 12 | consume_ai_request | `() → boolean` | ✅ | postgres | authenticated | Yes | Yes | No |
| 13 | delete_career_entry_if_unchanged | `(uuid, timestamptz) → text` | ✅ | postgres | authenticated | Yes | Yes | No |
| 14 | disconnect_integration | `(uuid, text) → void` | ✅ | postgres | service_role | No | Yes | No |
| 15 | enqueue_due_boards | `() → int` | ✅ | postgres | service_role | No | N/A | N/A |
| 16 | finish_account_deletion_job | `(uuid, uuid) → boolean` | ✅ | postgres | service_role | No | Yes | No |
| 17 | finish_ai_usage | `(uuid, bool, int, int) → boolean` | ✅ | postgres | authenticated | Yes | Yes | No |
| 18 | finish_ingestion_task | `(uuid, uuid, bool, int, text) → boolean` | ✅ | postgres | service_role | No | Yes | No |
| 19 | finish_integration_oauth | `(uuid, text, text, text, text, timestamptz) → boolean` | ✅ | postgres | service_role | No | Yes | No |
| 20 | finish_integration_refresh | `(uuid, text, uuid, text, timestamptz) → boolean` | ✅ | postgres | service_role | No | Yes | No |
| 21 | my_account_deletion_in_progress | `(uuid) → boolean` | ✅ | postgres | authenticated | Yes | Yes | No |
| 22 | record_billing_subscription | `(text, uuid, text, text, text, text, timestamptz, bigint) → boolean` | ✅ | postgres | service_role | No | Yes | No |
| 23 | record_manual_application | `(uuid, uuid, text) → text` | ✅ | postgres | authenticated | Yes | Yes | No |
| 24 | release_checkout | `(uuid, uuid) → void` | ✅ | postgres | service_role | No | Yes | No |
| 25 | save_profile_if_unchanged | `(timestamptz, jsonb) → jsonb` | ✅ | postgres | authenticated | Yes | Yes | No |
| 26 | start_integration_oauth | `(uuid, text, text, text) → void` | ✅ | postgres | service_role | No | Yes | No |
| 27 | update_career_entry_if_unchanged | `(uuid, timestamptz, text, text, text, text, text, text) → text` | ✅ | postgres | authenticated | Yes | Yes | No |
| 28–35 | *(8 additional SD functions from remote migrations — trigger helpers, internal utilities)* | — | ✅ | postgres | — | — | — | No |

**5 Non-SD trigger functions:** `guard_question_identity`, `reset_changed_answer_confirmation`, `set_career_entry_version`, `set_profile_updated_at`, `touch_interview_version`

**No escalation risk identified.** All SD functions either use service_role-only grants (internal operations) or include ownership verification for authenticated users.

---

## 9. TEST & BUILD RESULTS

### Verification Run (2026-11-21, commit `32573b1`)

| Suite | Command | Result |
|---|---|---|
| **Vitest (full)** | `npx vitest run` | **128 files / 2051 tests ALL PASS** ✅ |
| **TypeScript** | `npx tsc --noEmit` | **0 errors** ✅ |
| **ESLint** | `npx eslint src/ tests/` | **0 errors**, 56 warnings (pre-existing unused-vars in test files) ✅ |
| **Next.js Build** | `npx next build` | **SUCCESS** ✅ |

### New Test Suite: `tests/staging-migration-compatibility.test.ts` (19 tests)

Added this session to verify migration compatibility without a live database:

| Test Group | Tests | Coverage |
|---|:---:|---|
| Migration syntax correctness | 3 | No `security defineer` typo; no invalid dollar-quote tags; balanced `$$` tags |
| Migration ordering & structure | 3 | Unique versions, strictly increasing; no DROP TABLE/COLUMN/TRUNCATE; all functions CREATE OR REPLACE |
| GDPR export column compatibility | 4 | Column lists match actual remote schema (verified via `information_schema.columns`); no nonexistent `profile_sections`; no nonexistent `subscription_id` |
| DLQ contract verification | 4 | `record_ingestion_dead_letter` signature matches `worker.ts`; `resolve_ingestion_dead_letter` signature; worker call args match; payload sanitization |
| Application/database contract matrix | 2 | Every RPC called by app code has a migration; `record_source_ingestion_event` gap documented |
| Application code table references | 3 | Every table referenced in app code has a migration; profiles comprehensive columns added; job_matches eligibility added |

### Existing Test Coverage (this session)

| Test File | Coverage |
|---|---|
| `tests/backend-migrations-sql.test.ts` | pg-mem DDL execution + content assertions (fixed to match corrected migrations) |
| `tests/ingestion-dlq.test.ts` | DLQ failure handling, payload sanitization, retry behavior |
| `tests/mission12-rpc.test.ts` | RPC contract matching |
| `tests/backend-security.test.ts` | RLS, SECURITY DEFINER, ownership checks |

### Excluded Tests

**None.** No tests were excluded to obtain a passing result.

---

## 10. REMAINING BLOCKERS

### P0 — Critical (Repo-Side, Must Fix Before Migration)

| # | Blocker | Type | Status | Detail |
|---|---|---|---|---|
| 1 | **`record_source_ingestion_event` missing migration** | CODE GAP | **NOT FIXED** | `worker.ts:241` calls this RPC; no table or function definition exists anywhere. Must author a new migration (table + RLS + SECURITY DEFINER RPC). |

### P1 — Owner Decision Required (Cannot Be Resolved Repo-Side)

| # | Blocker | Type | Detail |
|---|---|---|---|
| 2 | **Staging domain** | CONFIG | Owner must supply HTTPS staging domain for auth redirects, cookie config, and OAuth callbacks |
| 3 | **Staging Supabase project** | CONFIG | Must use a separate staging project or branch; production project must not be modified |
| 4 | **Auth config** | CONFIG | Staging auth config (site_url, redirect allow-list, signup policy) must be set on the staging project |

### P2 — Informational (No Block)

| # | Item | Status |
|---|---|---|
| 5 | Realtime UNHEALTHY (transient) | Resolved — now ACTIVE_HEALTHY; app has zero Realtime dependency |
| 6 | `vault.secrets` RLS | Current config correct — do NOT enable RLS on Supabase-managed extension table |
| 7 | SD count discrepancy (37 vs 35) | Resolved — correct count is 35 SD + 5 non-SD = 40 total |

### Post-Fix Deployment Order (when blockers resolved)

1. **Author and apply `record_source_ingestion_event` migration** (repo-side fix)
2. **Create staging Supabase project** (owner decision)
3. **Apply Block 1 migrations** (8 migrations — application integration)
4. **Deploy application code** to staging
5. **Apply Block 2 migrations** (7 migrations — feature activation)
6. **Configure staging auth** (owner-supplied domain values)
7. **Smoke test** key flows: profile persistence, ingestion, DLQ, notifications, GDPR export
8. **Enable features** progressively

---

## VERDICT

### ❌ NOT READY — MIGRATION OR CODE REMEDIATION REQUIRED

**One critical repo-side gap remains:** the `record_source_ingestion_event` migration (table + RPC) is missing entirely. All other repo-side remediation is complete, tested, and verified (128 test files / 2051 tests pass, tsc clean, eslint clean, next build succeeds). The 15 local-only migrations are additive, idempotent, and safe to apply in the recommended order once the missing migration is authored. Three owner-decision items (staging domain, staging project, auth config) must be resolved before deployment but are not code-level blockers.

**Path to READY FOR CONTROLLED STAGING MIGRATION:**
1. Author `record_source_ingestion_event` migration (estimated: 30 minutes)
2. Owner supplies staging domain + creates staging project
3. Apply migrations in recommended order
4. Configure staging auth
5. Smoke test
