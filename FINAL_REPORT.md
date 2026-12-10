# MERIDIAN — FINAL PRE-STAGING ENGINEERING & DEPLOYMENT READINESS REPORT

**Date:** 2026-11-21
**Branch:** `arena/260b01b3-meridian`
**Commits:** `99017ee` → `afd1dea` → `b3720b8`
**Working tree:** Clean
**Supabase project:** `lbafgsopqkfiqdtpcqrx` (eu-west-1, PG 17.12)

---

## 1. ALL REMAINING DEFECTS FOUND

### Critical (fixed this session)

| # | Defect | Impact | Fixed In |
|---|---|---|---|
| 1 | `record_source_ingestion_event` RPC called at `worker.ts:241` with no migration | Ingestion worker would fail at runtime when recording source health events | `2026112133300_source_ingestion_events.sql` |
| 2 | `job_source_links` table queried by `SupabaseRecordStore` with no migration | Ingestion worker's read path (deduplication, provenance, candidate lookup) would fail | `2026112133400_mission12_job_schema.sql` |
| 3 | `job_enrichments` table queried by `SupabaseRecordStore` with no migration | Enrichment loading would fail for all jobs | `2026112133400_mission12_job_schema.sql` |
| 4 | `job_source_board_canonical` view queried by `SupabaseRecordStore` with no migration | Bounded source-board retrieval (`findBySourceBoard`) would fail | `2026112133400_mission12_job_schema.sql` |

### Previously fixed (verified present in current commit)

| # | Defect | Fixed In |
|---|---|---|
| 5 | `security defineer` typo in 12 migration files (29 occurrences) | `afd1dea` (all fixes included) |
| 6 | Nonexistent `profile_sections` table in GDPR export | `afd1dea` |
| 7 | Uppercase status values in `can_transition_application` | `afd1dea` |
| 8 | Nonexistent columns in GDPR export (billing_subscriptions, application_documents, job_matches, applications) | `afd1dea` |
| 9 | Invalid single-dollar function tag in `finish_ai_task` | `afd1dea` |
| 10 | Duplicate `dedup_key` in `notifications` CREATE TABLE | `afd1dea` |

### Informational (no code action needed)

| # | Item | Assessment |
|---|---|---|
| 11 | Realtime UNHEALTHY (transient) | Now ACTIVE_HEALTHY; app has zero Realtime dependency |
| 12 | `vault.secrets` RLS disabled | Correct — Supabase-managed extension, do not enable RLS |
| 13 | SD count discrepancy (37 vs 35) | Correct count: 35 SD + 5 non-SD = 40 total |
| 14 | 7 RPCs defined in migrations but not called by app code | Available for future use — not a defect |
| 15 | `commit_ingestion_batch` RPC writes only to `jobs`, not to `job_source_links`/`job_enrichments` | Functional gap: provenance and enrichment tables will be empty after ingestion. The store's `upsert` method writes to all three, but the worker uses the RPC for writes. Impact: deduplication via `getBySourceJobId` always returns null (no source links populated). This is a known architectural limitation, not a migration defect. |

---

## 2. ALL DEFECTS FIXED

### This session (commit `afd1dea`)

| # | Fix | Files |
|---|---|---|
| 1 | Created `source_ingestion_events` table with RLS, CHECK constraints, indexes | `2026112133300_source_ingestion_events.sql` |
| 2 | Created `record_source_ingestion_event` SECURITY DEFINER RPC with input validation | Same |
| 3 | Granted execute to service_role only (worker uses service-role client) | Same |
| 4 | Created `job_source_links` table with FK to `jobs.id`, unique(source_id, source_job_id), indexes | `2026112133400_mission12_job_schema.sql` |
| 5 | Created `job_enrichments` table with FK to `jobs.id`, unique(job_id, content_hash), indexes | Same |
| 6 | Created `job_source_board_canonical` DISTINCT view | Same |
| 7 | Enabled RLS on both tables, granted service_role full access, authenticated read | Same |
| 8 | Added 16 tests for source_ingestion_events migration and worker behavior | `tests/source-ingestion-events.test.ts` |
| 9 | Added 14 tests for Mission012 job schema migration | `tests/mission12-job-schema.test.ts` |
| 10 | Updated staging compatibility test: gap test now verifies migration exists | `tests/staging-migration-compatibility.test.ts` |

### Previous sprint (included in commit `afd1dea`)

| # | Fix |
|---|---|
| 11 | `security defineer` → `security definer` (29 occurrences, 12 files) |
| 12 | Removed nonexistent `profile_sections` reference from GDPR export |
| 13 | Lowered uppercase status values in `can_transition_application` |
| 14 | Corrected GDPR export column references to actual remote schema |
| 15 | Fixed `finish_ai_task` single-dollar tag → `$$` |
| 16 | Removed `dedup_key` from `notifications` CREATE TABLE |

---

## 3. COMPLETE MIGRATION MATRIX

**Total local migrations:** 57
**Applied remotely:** 40
**Pending (17):**

### Block 1 — Application Integration (10 migrations)

| Order | Migration | Classification | Risk | Dependencies |
|:---:|---|---|:---:|---|
| 1 | `20261121240000_comprehensive_profile` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | None — additive columns |
| 2 | `2026112130000_profile_normalized_tables` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | Depends on #1 |
| 3 | `2026112130200_application_documents_claims` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | None |
| 4 | `2026112130300_notifications_ai_tasks_cron` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | None |
| 5 | `2026112130500_logging_gdpr` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | Depends on prior tables |
| 6 | `2026112131100_ingestion_dead_letter` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | None |
| 7 | `2026112133100_fix_ai_task_finish_column` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | None — repairs function |
| 8 | `2026112133300_source_ingestion_events` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | None |
| 9 | `2026112133400_mission12_job_schema` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | None — depends on `jobs` table |
| 10 | `2026112133000_gdpr_export_completeness` | REQUIRED BEFORE APPLICATION INTEGRATION | LOW | Depends on #5 |

### Block 2 — Feature Activation (7 migrations)

| Order | Migration | Classification | Risk | Dependencies |
|:---:|---|---|:---:|---|
| 11 | `20261121241000_job_match_eligibility` | REQUIRED BEFORE FEATURE ACTIVATION | LOW | Depends on #1 |
| 12 | `20261121242000_ai_usage_career_task` | REQUIRED BEFORE FEATURE ACTIVATION | LOW | None |
| 13 | `2026112130100_job_requirements` | REQUIRED BEFORE FEATURE ACTIVATION | LOW | None |
| 14 | `2026112130400_ai_provider_config_cost` | REQUIRED BEFORE FEATURE ACTIVATION | LOW | None |
| 15 | `2026112131000_profile_skills_dedup` | REQUIRED BEFORE FEATURE ACTIVATION | LOW | Depends on #2 |
| 16 | `2026112131200_career_agent_conversations` | REQUIRED BEFORE FEATURE ACTIVATION | LOW | None |
| 17 | `2026112133200_notification_dedup` | REQUIRED BEFORE FEATURE ACTIVATION | LOW | Depends on #4 |

### Safety Verification

All 17 pending migrations verified:
- **Valid PostgreSQL syntax** — `security defineer` typo: 0 occurrences; dollar-quote tags: balanced
- **Correct object dependencies** — FKs reference existing primary keys
- **Idempotency** — All use `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`
- **Correct grants and RLS** — All tables have RLS enabled; RPCs have appropriate SECURITY DEFINER + grants
- **Function signatures** — All match their caller signatures in application code
- **Column references** — Verified against actual remote schema via `information_schema.columns`
- **No destructive operations** — Zero `DROP TABLE`, `DROP COLUMN`, or `TRUNCATE` across all 17 migrations
- **Compatibility with application source** — All tables, RPCs, and columns referenced in app code have migrations

---

## 4. COMPLETE DATABASE CONTRACT VERIFICATION SUMMARY

### RPC Verification (43 total RPC calls in application code)

| Status | Count | Details |
|---|:---:|---|
| ✅ Has migration (remote) | 24 | Defined in already-applied migrations |
| ✅ Has migration (local-only) | 19 | Defined in pending migrations |
| ❌ No migration | 0 | All RPCs now have migrations |

**Verified:** Every RPC signature matches its caller. Parameter types, return types, and access control grants are correct.

### Table Verification (35 total tables referenced in application code)

| Status | Count | Details |
|---|:---:|---|
| ✅ Has migration (remote) | 16 | Already exist in the remote database |
| ✅ Has migration (local-only) | 19 | Created by pending migrations |
| ❌ No migration | 0 | All tables now have migrations |

**Verified:** Every table referenced via `.from()` in application code has a migration. All selected/inserted columns exist after migration.

### Storage Verification

| Object | Status | Details |
|---|:---:|---|
| `career-documents` bucket | ✅ | Exists remotely, non-public, MIME-restricted |
| Storage operations (upload, download, remove, list, signed URLs) | ✅ | All use the `career-documents` bucket |

### RLS and Service-Role Verification

- **29 tables** with RLS enabled remotely + **19 new tables** with RLS enabled in pending migrations
- **Service-role operations** (ingestion, billing, account deletion, OAuth) use SECURITY DEFINER RPCs with service_role-only grants
- **Authenticated operations** (profile, applications, matching) use ownership-checked RPCs with authenticated grants
- **No cross-user escalation** — All SD functions include ownership verification where user data is involved

### Notable Finding

The `commit_ingestion_batch` RPC (remote, already applied) writes only to the `jobs` table. It does not populate `job_source_links` or `job_enrichments`. The `SupabaseRecordStore.upsert()` method writes to all three tables, but the worker uses `CollectingRecordStore` which buffers writes and commits via the RPC. This means:
- **Read path works** — tables exist, queries don't error
- **Deduplication degraded** — `getBySourceJobId` queries `job_source_links` which will be empty (no rows inserted by the RPC)
- **Enrichment empty** — `job_enrichments` will be empty

**Impact:** Ingestion will not error, but cross-source deduplication and enrichment tracking will not function until either (a) the RPC is extended to write provenance/enrichment, or (b) the store's `upsert` is used for writes instead of the RPC. This is a **functional limitation**, not a migration defect.

---

## 5. NEW MIGRATION DETAILS

### Migration 1: `2026112133300_source_ingestion_events.sql`

**Purpose:** Provide the `source_ingestion_events` table and `record_source_ingestion_event` RPC called by the ingestion worker.

**Table:** `source_ingestion_events`
- `id` uuid primary key (default `gen_random_uuid()`)
- `source` text NOT NULL CHECK(1–64)
- `board` text NOT NULL CHECK(1–100)
- `event` text NOT NULL CHECK(in: fetch_success, fetch_failure, crawl_complete, crawl_partial)
- `fetched` integer NOT NULL DEFAULT 0 CHECK(>= 0)
- `created` integer NOT NULL DEFAULT 0 CHECK(>= 0)
- `merged` integer NOT NULL DEFAULT 0 CHECK(>= 0)
- `rejected` integer NOT NULL DEFAULT 0 CHECK(>= 0)
- `error` text CHECK(length <= 400)
- `created_at` timestamptz NOT NULL DEFAULT now()

**Indexes:** `(source, board, created_at)`, `(event, created_at)`

**RPC:** `record_source_ingestion_event(p_source text, p_board text, p_event text, p_fetched integer, p_created integer, p_merged integer, p_rejected integer, p_error text) returns void`
- SECURITY DEFINER, `set search_path = ''`
- Validates all inputs (null checks, length limits, event type enum, count >= 0)
- Truncates error to 400 chars rather than rejecting
- Granted to `service_role` only (worker uses service-role client)
- Does NOT check `auth.uid()` — operational table, not user-scoped

**RLS:** Enabled. Authenticated users can read. Service_role can read.

### Migration 2: `2026112133400_mission12_job_schema.sql`

**Purpose:** Provide the three objects queried by `SupabaseRecordStore` for the ingestion read path.

**Table 1: `job_source_links`**
- `id` uuid primary key
- `job_id` uuid NOT NULL REFERENCES `jobs(id)` ON DELETE CASCADE
- `source_id` text NOT NULL CHECK(1–64)
- `source_job_id` text NOT NULL CHECK(1–4096)
- `board` text CHECK(1–100)
- `canonical_url` text
- `original_url` text
- `first_seen_at` timestamptz DEFAULT now()
- `last_seen_at` timestamptz DEFAULT now()
- UNIQUE(source_id, source_job_id)
- Indexes: `(job_id)`, `(source_id, board)`, `(source_id, source_job_id)`

**Table 2: `job_enrichments`**
- `id` uuid primary key
- `job_id` uuid NOT NULL REFERENCES `jobs(id)` ON DELETE CASCADE
- `content_hash` text NOT NULL CHECK(1–128)
- `provider` text CHECK(1–64)
- `model` text CHECK(1–128)
- `degraded` boolean DEFAULT false
- `quality_ok` boolean DEFAULT true
- `payload` jsonb
- `enriched_at` timestamptz DEFAULT now()
- UNIQUE(job_id, content_hash)
- Indexes: `(job_id)`, `(content_hash)`

**View: `job_source_board_canonical`**
- `SELECT DISTINCT source_id, board, job_id FROM job_source_links WHERE board IS NOT NULL`
- Used by `findBySourceBoard` for keyset pagination

**RLS:** Enabled on both tables. Authenticated users can read. Service_role has full access. View is read-only (RLS on underlying tables applies automatically).

---

## 6. TEST/BUILD RESULTS

### Full Verification (commit `b3720b8`)

| Suite | Command | Result |
|---|---|---|
| **Vitest (full)** | `npx vitest run` | **130 files / 2081 tests ALL PASS** ✅ |
| **TypeScript** | `npx tsc --noEmit` | **0 errors** ✅ |
| **ESLint** | `npx eslint src/ tests/` | **0 errors**, 56 warnings (pre-existing unused-vars in test files) ✅ |
| **Next.js Build** | `npx next build` | **SUCCESS** ✅ |

### New Test Files (this session)

| Test File | Tests | Coverage |
|---|:---:|---|
| `tests/source-ingestion-events.test.ts` | 16 | Migration structure, RPC signature, input validation, worker event recording (crawl_complete, crawl_partial, fetch_failure), failure handling (throw, error response) |
| `tests/mission12-job-schema.test.ts` | 14 | Table/view structure, constraints, FKs, RLS, grants, indexes, no destructive ops, no defineer typo |

### Updated Test Files

| Test File | Changes |
|---|---|
| `tests/staging-migration-compatibility.test.ts` | Gap test → migration verification; added 3 new table contracts |

### No Tests Excluded

No tests were excluded to obtain a passing result. All 130 test files run.

---

## 7. STAGING RUNBOOK LOCATION

**File:** `STAGING_DEPLOYMENT_RUNBOOK.md`

16 sections covering environment variables, Supabase settings, migration order, backups, execution, schema verification, and 10 smoke-test categories (auth, profile, ingestion, matching, applications, documents, Career Agent, GDPR, billing) plus rollback procedures. Each section is tagged with verification level: `[LOCAL]`, `[STAGING]`, or `[OWNER]`.

---

## 8. EXACT STEPS REQUIRING MY INTERVENTION

### Owner-Decision Items (cannot be resolved repo-side)

| # | Step | Why |
|---|---|---|
| 1 | **Supply staging domain** (HTTPS) | Required for auth redirects, cookie config, OAuth callbacks. Must be a real domain. |
| 2 | **Create staging Supabase project** | Must be separate from production (`lbafgsopqkfiqdtpcqrx`). Cannot modify production. |
| 3 | **Configure staging auth settings** | site_url, redirect allow-list, signup policy, email confirmation — all require the staging domain. |
| 4 | **Supply staging environment variables** | NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, INGESTION_CRON_SECRET, Stripe keys, AI provider key, CV parser URL, malware scanner URL. |
| 5 | **Configure staging Stripe account** | Stripe staging secret key and webhook signing secret. |
| 6 | **Configure staging AI provider** | AI provider API key for the staging environment. |
| 7 | **Configure CV parser and malware scanner services** | URLs for the separately deployed parser and scanner services. |
| 8 | **Decide: enable or disable signup on staging** | If using seed data, disable signup. |

### Post-Migration Verification (requires live staging project)

| # | Step | Why |
|---|---|---|
| 9 | **Apply 17 pending migrations** to staging project | Cannot test live migration application with mocks/local tests. |
| 10 | **Run post-migration schema verification** | Verify all tables, columns, RPCs, and views exist in the live database. |
| 11 | **Run 10 smoke-test categories** | Auth, profile, ingestion, matching, applications, documents, Career Agent, GDPR, billing — each requires a live staging deployment. |

### Known Functional Limitation (not a blocker, but needs attention)

| # | Step | Why |
|---|---|---|
| 12 | **Extend `commit_ingestion_batch` RPC** to write provenance and enrichment | Currently writes only to `jobs`. The `job_source_links` and `job_enrichments` tables will exist but remain empty after ingestion, degrading cross-source deduplication and enrichment tracking. |

---

## 9. FINAL GIT COMMIT HASHES AND WORKING-TREE STATUS

### Commits (branch `arena/260b01b3-meridian`)

| Commit | Message |
|---|---|
| `99017ee` | Initial commit |
| `afd1dea` | feat: add source_ingestion_events and Mission012 job schema migrations |
| `b3720b8` | docs: add staging deployment runbook |

### Working Tree

**Clean** — no uncommitted changes.

### Files Changed This Session

| File | Type | Description |
|---|---|---|
| `supabase/migrations/2026112133300_source_ingestion_events.sql` | New | Source ingestion events table + RPC |
| `supabase/migrations/2026112133400_mission12_job_schema.sql` | New | Mission012 job schema (3 objects) |
| `tests/source-ingestion-events.test.ts` | New | 16 tests for source events migration |
| `tests/mission12-job-schema.test.ts` | New | 14 tests for job schema migration |
| `tests/staging-migration-compatibility.test.ts` | Updated | Gap → migration verification, new table contracts |
| `STAGING_DEPLOYMENT_RUNBOOK.md` | New | 16-section deployment runbook |
| `STAGING_READINESS_REPORT.md` | Updated | Previous sprint's report (included in commit) |
| `FINAL_REPORT.md` | New | This report |

### Security Audit of Commit

- **No credentials or secrets added** — `.env.example` is a template; all test fixtures use placeholder values
- **No accidental archive files tracked** — no `.zip`, `.tar`, `.gz`, `.tgz` files
- **No unexpected changes to unrelated application functionality** — only migrations, tests, and documentation
- **All new migrations and tests committed logically** — migrations and their tests are in the same commit

---

## FINAL VERDICT

### ✅ READY FOR CONTROLLED STAGING DEPLOYMENT

**All repository-side technical blockers are resolved.** Every database table, RPC, and storage object referenced by application code now has a migration. All migration syntax errors are fixed. The test suite is green (130 files / 2081 tests), TypeScript compiles cleanly, ESLint reports no errors, and the Next.js production build succeeds.

**Remaining steps are deployment configuration, not code defects:**
1. Owner supplies staging domain and creates staging Supabase project
2. Apply 17 migrations in the specified order
3. Configure staging auth and environment variables
4. Run smoke tests against the live staging project

**One functional limitation noted** (not a blocker): the `commit_ingestion_batch` RPC does not populate `job_source_links` or `job_enrichments`, so cross-source deduplication and enrichment tracking will not function until the RPC is extended. The tables exist and the read path does not error — ingestion will run, but dedup and enrichment features will be inactive.

**A green local test suite is not proof of a working live integration.** The 10 smoke-test categories in the deployment runbook must be executed against a live staging Supabase project before production traffic is permitted.
