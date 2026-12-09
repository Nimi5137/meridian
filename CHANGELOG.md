# Changelog

## 2026-11-21 — Security, migration reliability, and operational reliability (Priorities 8–10)

### Priority 8 — Security, privacy, and GDPR
- **GDPR export completeness** (`2026112133000_gdpr_export_completeness.sql`): the original `gdpr_export_user` predates the agent-conversation, career-entry, original-CV, application-question, reusable-answer, interview, integration-connection, billing, and AI-rate-window tables. The migration redefines `gdpr_export_user` to include every user-owned table (explicit column lists, no `select *`), and extends the `gdpr_delete_user` removal signal. `src/app/account/export/route.ts` now also exports `agent_conversations` and `agent_messages`.
- **Prompt-injection guard wiring**: `src/lib/security/prompt-injection.ts` existed and was tested but was never wired into a prompt. `generateDocument` and `askCareerAgent` now wrap untrusted candidate/job context with `wrapAsData` and sanitize the user question with `sanitizeForPrompt`, neutralizing injection markers and marking blocks as data.
- Verified existing defenses: RLS on all user-owned tables, SSRF-safe connectors (HTTPS-only, no credentials, `redirect:'error'`, fixed allowlist URLs), malware-scanned storage uploads (size limits, magic-byte validation, random UUID paths), sanitized structured logging, and owner-scoped approval/status RPCs.

### Priority 9 — Database and migration reliability
- **`finish_ai_task` column bug** (`2026112133100_fix_ai_task_finish_column.sql`): the `ai_tasks` table PK is `task_id`, but `finish_ai_task` referenced `where id = p_id` — a column that does not exist. Fixed to `where task_id = p_id`, preserving the ownership and `running`-state guards.
- **`ai_tasks` lifecycle wired into the task runner**: `runAiTask`/`runAiStructuredTask` now record `begin_ai_task` before the call and `finish_ai_task` on success/failure (best-effort, never breaks the task). The previously-unused `ai_tasks` table and RPCs are now used consistently.
- Migration ordering verified sequential; `CREATE OR REPLACE` redefinitions are intentional refinements; RLS/policies/grants checked on all new tables.

### Priority 10 — Notifications, billing, and operational reliability
- **Email recipient bug fix**: `notifyUser` passed `input.userId` (a UUID) as the email `to` address. Added an optional `email` field to `NotificationInput`; `sendEmail` now uses it and skips email when absent. `match-actions.ts` passes `user.email`.
- **Notification deduplication** (`2026112133200_notification_dedup.sql`): added a nullable `dedup_key` column with a partial unique index; `notify_user` now accepts an optional `p_dedup_key` and uses `ON CONFLICT DO NOTHING` so repeated events do not create duplicate notifications. Existing 4-arg callers are unaffected.

**Tests:** `tests/notifier-email.test.ts` (6), `tests/ai-task-runner.test.ts` (+3 lifecycle), `tests/agent-conversation-persistence.test.ts` (+1 injection wiring), `tests/account-export.test.ts` (+1 agent conversations), `tests/backend-migrations-sql.test.ts` (+3 content assertions).

**Verification:** `tsc --noEmit` EXIT 0; `eslint` clean; full `vitest` 1977 passed / 42 failed (42 pre-existing mission06r/mission06z, zero regressions). Emulator (pg-mem) limitations documented: `ALTER TABLE ADD COLUMN` on gen_random_uuid tables and partial indexes are skipped in the DDL-execution test; content-assertion tests verify the SQL. Real PostgreSQL/Supabase validation still pending.

## 2026-11-21 — End-to-end quality and integration (Priority 11)

### End-to-end workflow integration
- **Full workflow-chain integration test** (`tests/e2e-workflow-integration.test.ts`, 10 tests): chains the real workflow end-to-end — `buildCandidateEvidence` → `assessEligibility` → feed-consistency (`primaryCategory`/`applicationFeedRole`/`eligibilityCategory`) → `parseDocumentClaims`/`validateClaimsAgainstEvidence`. Covers QUALIFIED→best, NOT_QUALIFIED→not_qualified (deterministic language-level disqualifier), saved/applied overrides, claims validated against profile evidence (including propagation when evidence changes), empty-claim validation, and the feed-category closed-set invariant. This is the first test to exercise the entire pipeline as a chain rather than isolated units.

### Document claim validation wired into approval
- **`approveDocumentVersion` was defined but never called**: the claim-evidence validation function existed with tests but had no caller in the app, so documents could be approved without verifying their claims against the candidate profile. `approvePreparation` now loads profile evidence and validates each submitted document (CV and cover letter) via `approveDocumentVersion` *before* calling `approve_application` — a document asserting unverifiable claims is rejected with a clear error, and a stale version id is rejected before the approval RPC. `approveDocumentVersion`'s `expectedVersion` parameter is now optional (defaults to the version read from the DB) so the RPC guard still catches concurrent changes.

**Tests:** `tests/e2e-workflow-integration.test.ts` (10), `tests/approval-claims-validation.test.ts` (4).

**Verification:** `tsc --noEmit` EXIT 0; `eslint` clean; full `vitest` 1991 passed / 42 failed (42 pre-existing mission06r/mission06z, zero regressions); `next build` SUCCEEDED. Real PostgreSQL/Supabase validation still pending.

## 2026-11-21 — Application document quality/control (Priority 6)

Generated and manually-saved application documents now persist through the versioned document store (`createDocumentVersion`) instead of raw inserts into `application_documents`. Every document now carries:

- **Versioning** — `version_number` computed as max+1 per application+kind, so approval state is always scoped to a specific revision.
- **Claim-to-evidence traceability** — `claims_json` populated from the candidate's profile evidence (`loadProfileEvidence`): skills, licenses, languages, work authorizations, plus experience/education entries parsed from `career_entries`.
- **Approval gate** — `approved_flag = false` on every new version. A document must pass `approveDocumentVersion` (claims validated against evidence) before any external submission can occur.

**Files changed:**
- `src/app/actions.ts` — `generateDocument` now builds structured claims from profile evidence and persists via `createDocumentVersion` (provider/model/usage preserved); `saveDocumentVersion` persists via `createDocumentVersion` with `EMPTY_CLAIMS` and `provider:'manual'`. Redirects now include `?saved=1&v=<version>&doc=<id>`.
- `src/lib/applications/documents.ts` — existing versioned store + claim validation (already implemented, now wired).

**Tests:** `tests/document-versioning-actions.test.ts` (3 PASS) — verifies `generateDocument` persists via `createDocumentVersion` with claims from profile evidence, loads evidence before persisting, and `saveDocumentVersion` persists with empty claims and manual provider.

**Verification:** `tsc --noEmit` EXIT 0; `eslint` clean; full `vitest` 1960 passed / 42 failed (42 pre-existing mission06r/mission06z, zero regressions).

## 2026-11-21 — Career Agent durable history (Priority 5)

The Career Agent (`askCareerAgent`) was context-aware (grounded in the real profile + deterministic
eligibility results) and its system prompt already forbids inventing qualifications, but the
conversation history was passed client-side only — a page refresh or navigation permanently discarded
the entire conversation. This change adds durable conversation persistence.

- **Durable conversation history** (new additive migration
  `supabase/migrations/2026112131200_career_agent_conversations.sql`): creates
  `agent_conversations` and `agent_messages` tables (RLS-enabled, user-scoped via
  `user_id = auth.uid()`). Three SECURITY DEFINER RPCs are added:
  `append_agent_message` (creates the user's conversation on first use, validates the message role
  and text length, persists the turn with sanitized grounding JSON), `list_agent_conversation`
  (returns the ordered conversation as a JSON array), and `clear_agent_conversation` (user-initiated
  clear). All RPCs are revoked from `public` and granted to `authenticated`.
- **Wired into the agent action** (`src/app/agent/agent-actions.ts`): `askCareerAgent` now loads the
  persisted conversation via `list_agent_conversation` (best-effort — a DB read failure falls back to
  the client-passed `previous` turns) and appends each new user/agent turn via `append_agent_message`
  (best-effort — a write failure never blocks the reply). All three return paths (success, AI
  failure, empty response) persist their turns.
- **Wired into the agent page** (`src/app/agent/page.tsx`): the page now loads persisted history via
  `list_agent_conversation` and uses it as the initial conversation state, so a reload resumes the
  conversation instead of always starting fresh.
- **Test coverage**: `tests/agent-conversation-persistence.test.ts` (5 tests — durable load,
  append persistence, client fallback, best-effort append failure, degraded-turn persistence, plus
  the no-invented-qualifications prompt contract). Migration DDL/content assertions added to
  `tests/backend-migrations-sql.test.ts`.

### Verification

- `tsc --noEmit` — 0 errors.
- `vitest run` — 1957 passed / 42 failed. The 42 failures remain the pre-existing historical
  `mission06r`/`mission06z` engine cases (unchanged). Zero regressions.

## 2026-11-21 — Personalized feed / eligibility consistency (Priority 4)

The `/opportunities` feed existed but had two real consistency gaps with the deterministic
eligibility engine. This change fixes both and centralizes the categorization logic in a testable
module.

- **NOT_QUALIFIED no longer shown as a strong match**: the feed's local `primaryCategory` mapped
  `NOT_QUALIFIED` to the `'strong'` ("Strong opportunities") bucket. A job the engine rejected was
  being presented as a strong opportunity. The new `src/lib/jobs/feed-consistency.ts` module maps
  `NOT_QUALIFIED` → `'not_qualified'` ("Not qualified / NOT A MATCH"), a distinct category that
  never presents a rejected job as a match.
- **Saved ≠ applied**: the feed previously conflated the two — any job with an application record
  was treated as "applied" (`appliedIds.has(job.id)` was used for both the `saved` flag and the
  `applied` category). A saved-but-not-applied job appeared as "applied". The feed now selects the
  application `status` and uses `applicationFeedRole()` to distinguish bookmark statuses
  (`saved`, `preparing`, `review_required`, `action_required`, `applying`) from submission statuses
  (`applied`, `screening`, `assessment`, `interview`, `offer`). Saved-but-not-applied jobs are
  categorized as `'saved'`, never `'applied'`.
- **Wired into the feed**: `src/app/opportunities/page.tsx` now imports
  `primaryCategory`, `applicationFeedRole`, `FEED_CATEGORY_META`, and `FeedCategory` from the shared
  module (removing the local duplicates). The `not_qualified` category is added to the navigation,
  counts, and rendering.
- **Test coverage**: `tests/feed-consistency.test.ts` — 17 tests covering eligibility-to-category
  mapping (including the NOT_QUALIFIED → not_qualified invariant), saved/applied precedence, and
  application status role classification.

### Verification

- `tsc --noEmit` — 0 errors.
- `vitest run` — 1950 passed / 42 failed. The 42 failures remain the pre-existing historical
  `mission06r`/`mission06z` engine cases (unchanged). Zero regressions.

## 2026-11-21 — Reliable job discovery / ingestion (Priority 3)

The Mission012 ingestion pipeline (worker, ATS connectors, dedupe, lifecycle, lease-fenced commits)
was already built but had two gaps: no scheduled route handler ran the worker, and rejected records
were only counted — never persisted to a dead-letter queue. This change closes both gaps and fixes
a runtime bug in the commit path.

- **Scheduled cron route** (`src/app/api/cron/ingestion/route.ts`): a new `POST /api/cron/ingestion`
  endpoint that a cron service invokes on a schedule. It authenticates the caller with a shared cron
  secret (`INGESTION_CRON_SECRET`, checked via `x-cron-secret` or `Bearer` header — never
  unauthenticated), loads enabled `job_boards` rows, builds a `SourceRegistry`, wires the real ATS
  connectors (`fetchBoard`) as the fetch adapter (no mock fallback), and runs
  `runMission12Ingestion`. The route is additive and uses the service-role client exclusively.
- **Commit RPC bug fix** (`src/lib/jobs/worker.ts`): `runMission12Ingestion` was calling a
  **non-existent `commit_ingestion_records` RPC** — the actual lease-fenced RPC is
  `commit_ingestion_batch`, which accepts a flat listing shape (`source, source_id, title, company,
  location, description, listing_url, published_at, last_verified_at, active`). Added a `toCommitJob`
  mapper that converts the pipeline's full `JobRecord` objects to the flat shape the RPC validates
  and upserts. The legacy `runIngestion` path already used the correct RPC.
- **Dead-letter queue** (`supabase/migrations/2026112131100_ingestion_dead_letter.sql` +
  `src/lib/jobs/worker.ts` + `src/lib/jobs/pipeline.ts`): a new additive migration creates the
  `ingestion_dead_letters` table (RLS-enabled, authenticated + service_role) and a SECURITY DEFINER
  `record_ingestion_dead_letter` RPC that sanitizes payloads — only `source_job_id`,
  `canonical_url`, and `title` are stored, never description text. The pipeline now captures
  identifying fields on rejected `PipelineOutcome`s, and the worker records each rejection to the
  DLQ as a best-effort observability step (a DLQ write failure never blocks ingestion or task
  completion).
- **Test coverage**: `tests/ingestion-dlq.test.ts` (2 tests — DLQ persistence + best-effort failure
  handling), `tests/ingestion-cron-route.test.ts` (6 tests — auth, board loading, registry wiring,
  worker invocation, error paths), migration DDL/content assertions in `tests/backend-migrations-sql.test.ts`.
  Existing `mission12-worker.test.ts` and `mission12-global-adapters.test.ts` updated to mock the
  correct `commit_ingestion_batch` RPC.

### Verification

- `tsc --noEmit` — 0 errors.
- `vitest run` — 1933 passed / 42 failed. The 42 failures remain the pre-existing historical
  `mission06r`/`mission06z` engine cases (unchanged). Zero regressions.

## 2026-11-21 — Profile evidence integrity (Priority 2)

The canonical profile model (normalized tables + `profileFromRaw` normalization) was already in
place. This change fixes a real evidence-integrity bug in the skills sync and adds migration
coverage.

- **Skills dedup bug fix** (new additive migration `supabase/migrations/2026112131000_profile_skills_dedup.sql`):
  the skills sync in both `save_profile_sections` and `sync_profile_sections` derived rows from the
  comma-separated skills text field with a **plain `INSERT` and no deduplication**. A profile whose
  skills text contained a duplicate (e.g. `"Python, Python"`) produced two rows with the same
  `(user_id, skill)`, violating the `profile_skills` primary key and **failing the entire save
  transaction**. The migration re-creates both functions with the skills insert deduplicated
  (`GROUP BY uid, trim(s)`) and `ON CONFLICT (user_id, skill) DO UPDATE`, so duplicate skills are
  collapsed into one canonical row. Function signatures and all other behavior are unchanged;
  existing rows are unaffected.
- **Migration test coverage**: added the new migration to the DDL/balance test suite and a focused
  test asserting both skills inserts use the deduplicated `GROUP BY` subquery and `ON CONFLICT`
  pattern (guarding against reintroducing the plain-insert bug).

### Verification

- `tsc --noEmit` — 0 errors.
- `vitest run` — 1923 passed / 42 failed. The 42 failures remain the pre-existing historical
  `mission06r`/`mission06z` engine cases (unchanged). Zero regressions.

## 2026-11-21 — Eligibility explicit-state correctness (Priority 1)

The deterministic eligibility engine already implements the five explicit requirement states
(SATISFIED / NOT_SATISFIED / UNKNOWN / CONFLICTED / UNASSESSED) and aggregates them into
QUALIFIED / NOT_QUALIFIED / NEEDS_REVIEW. This change locks in the aggregation invariants that
drive feed consistency and fixes a vacuous-qualification bug.

- **Vacuous-qualification fix** (`src/lib/jobs/eligibility.ts`): a description from which **zero**
  requirements are extracted previously returned `QUALIFIED` with a fit score of 100 — a vacuous
  qualification with no evidence, contradicting the engine's own design rule that incomplete
  requirement extraction must prevent a definitive qualified status. When no mandatory AND no
  preferred requirements are extracted, the verdict is now `NEEDS_REVIEW`. This is a surgical
  addition to the aggregation block only; the per-requirement state logic and all existing
  state transitions are unchanged.
- **17 new adversarial invariant tests** (`tests/eligibility-state-invariants.test.ts`) verify:
  NOT_SATISFIED never qualifies (from deterministic years/license/authorization checks),
  CONFLICTED overrides and disqualifies even when another mandatory is SATISFIED, UNKNOWN blocks
  definitive QUALIFIED (→ NEEDS_REVIEW), UNASSESSED blocks definitive QUALIFIED, preferred
  requirements never disqualify on their own, and per-requirement states stay consistent with the
  aggregate evidence lists.

### Verification

- `tsc --noEmit` — 0 errors.
- `eslint` — 0 errors on changed files.
- `vitest run` — 1921 passed / 42 failed. The 42 failures remain the pre-existing historical
  `mission06r`/`mission06z` engine cases (unchanged). The vacuous-qualification fix introduced zero
  regressions; all 27 existing eligibility-engine tests still pass alongside the 17 new invariants.

## 2026-11-21 — AI failover integration into real workflows (Priority 7)

The previously-tested-but-unwired AI failover gateway is now integrated into every real AI workflow.
Previously `generateWithFailover` / `generateStructuredWithFailover` were authored and unit-tested but
no production action used them — each workflow called `aiForTask` + `trackedAdapter` + a single
provider directly, with no provider failover and no spend-cap pre-check.

- **New `src/lib/ai/task-runner.ts`** — a single server-only integration layer (`runAiTask`,
  `runAiStructuredTask`) that every AI workflow now calls. Uniformly enforces, in order:
  1. Monthly spend-cap check (`checkAndAlertQuota`) — throws `AiSpendCapError` before any provider
     call so over-cap users get a clear error instead of accruing cost.
  2. Billing AI-access check (`hasAiAccess`) — failure-tolerant so a broken billing check never
     blocks a deterministic fallback.
  3. Provider failover via `generateWithFailover` / `generateStructuredWithFailover` — ordered
     high → mid → budget chain with bounded retries and exponential backoff; each attempt reserves
     AI quota and records its own usage/cost via the existing `trackedAdapter`.
  4. Cost accounting — the estimated USD cost and full attempt trace are returned for observability.
  There is no mock provider fallback in production; if no provider is configured or all fail, the
  runner throws and the caller degrades (matching → deterministic result; document generation → error).
- **Wired into all 5 real AI workflows**: `analyzeMatch` (matching), `generateDocument` (cv/cover
  letter), `extractProfile` (extraction), `askCareerAgent` (career), `generateInterviewCoach`
  (interview). Each preserves its existing degradation behavior while gaining failover + spend-cap.
- **`UsageTask` extended with `email`** in `failover.ts` / `usage.ts` to match the DB task CHECK.
- **10 new tests** (`tests/ai-task-runner.test.ts`) covering spend-cap enforcement, access-check
  failure tolerance, provider-failure wrapping, and the structured/unstructured happy paths.
- Updated `tests/mission07-integration.test.ts` and `tests/interview-coach.test.ts` to mock the new
  task-runner integration point (same behavioral assertions, no weakened coverage).

### Verification

- `tsc --noEmit` — 0 errors.
- `eslint .` — 0 errors (52 pre-existing warnings).
- `vitest run` — 1904 passed / 42 failed. The 42 failures are the pre-existing historical
  `mission06r`/`mission06z` engine cases (the deterministic engine was not modified). Zero regressions
  from the failover wiring.

## 2026-11-21 — Complete backend implementation sprint

Additive, production-oriented backend work on top of the existing Next.js 15 / React 19 /
TypeScript / Supabase codebase. No existing functionality was replaced; all changes extend the
current architecture and reuse the existing AI gateway, eligibility engine, matching engine,
billing/entitlements and ingestion worker.

### Data model (new migrations under `supabase/migrations/`)

- **Normalized profile tables** — `profile_languages` (CEFR A1–C2), `profile_skills`,
  `profile_work_authorizations`, `profile_certifications`, `profile_licenses` (issue/expiry),
  `profile_preferences`. `save_profile_sections` now syncs them transactionally (signature
  unchanged); `sync_profile_sections` backfill and `save_profile_skills` RPCs added. RLS
  owner policies on each.
- **Job requirements** — global, shared `job_requirements` table (category, mandatory flag,
  min_years, proficiency, confidence, source snippet) with `replace_job_requirements`. Requirements
  are extracted once per job and reused across all candidates.
- **Application documents + state machine** — `application_documents` gains `version_number`,
  `claims_json`, `approved_flag`. The application status CHECK is extended additively with the
  submission lifecycle (DISCOVERED → READY_FOR_REVIEW → APPROVED → SUBMISSION_* → INTERVIEW /
  OFFER / REJECTED). Guarded `transition_application_status` and `approve_document_version`
  SECURITY DEFINER RPCs enforce the transition table.
- **Notifications, AI tasks, cron registry** — `notifications`, `notification_preferences`,
  `ai_tasks`, `cron_jobs` (seeded: job_discovery, weekly_digest, stale_listing_check) with
  `notify_user`, `mark_notifications_read`, `begin_ai_task`, `finish_ai_task`, `record_cron_run`.
- **AI provider config + cost tracking** — configurable `ai_model_configs` pricing table
  (high/mid/budget tiers, fallback flag), `estimated_cost_usd` recorded on every
  `ai_usage_observations` row at finish time, `active_ai_models` view, `seed_model_config` and
  `user_ai_spend_usd` RPCs.
- **Logging + GDPR** — PII-sanitized `app_logs` with `log_event`; `gdpr_export_user` and
  `gdpr_delete_user` SECURITY DEFINER helpers for data-subject export/erasure.

### Application layer (new modules under `src/lib/`)

- **AI failover gateway** (`ai/failover.ts`) — high → mid → budget provider chain with bounded
  retry and exponential backoff. Each attempt reserves AI quota and records its own usage/cost.
  `generateWithFailover` / `generateStructuredWithFailover` plus config-stored cost estimation.
- **AI quotas & alerts** (`ai/quota.ts`) — configurable monthly spend cap (default $15), warn at
  80% and alert at/over cap via structured log + notification.
- **Job requirements** (`jobs/requirements.ts`) — Zod-validated requirement mapping, persistence,
  idempotent `ensureJobRequirements`.
- **Document claims & state machine** (`applications/documents.ts`) — document claims schema,
  claim-vs-profile-evidence validation, versioned document creation, guarded status transitions.
- **Notifications** (`notifications/notifier.ts`) — in-app delivery plus opt-in email via SMTP,
  per-type preferences, message templates.
- **Security** — `security/rate-limit.ts` (AI quota + per-user action cooldown),
  `security/prompt-injection.ts` (untrusted-content sanitization for LLM prompts),
  `security/gdpr.ts` (export/delete wrappers), `logging.ts` (structured, PII-safe logging).

### Wiring

- `analyzeMatch` now persists job requirements once per job (best-effort) and emits a match-alert
  notification after a successful analysis — both wrapped so they never block the deterministic
  match path.
- Application workflow actions (`approvePreparation`, `confirmManualSubmission`) now enforce a
  per-user action cooldown (429-style redirect on excessive attempts).

### Verification

- `npm run typecheck` — 0 errors.
- `npm run lint` — 0 errors (55 pre-existing warnings; 0 in new files).
- `npm test` — 1894 passed / 42 failed. The 42 failures are the pre-existing historical
  `mission06r`/`mission06z` engine cases (the deterministic `match.ts`/`match-result.ts` engine was
  not modified). 50 new tests were added and all pass.
- `npm run build` — SUCCEEDED; all routes compile.
- Migration DDL validated by executing the `CREATE TABLE` / `CREATE INDEX` / `CREATE VIEW` /
  `ALTER TABLE` statements against an isolated in-memory PostgreSQL engine (`pg-mem`).

### Not yet verified against live infrastructure

- The new migrations must be applied to a live Supabase project and exercised against real data.
- Provider failover and cost tracking need live provider credentials to confirm end-to-end behavior.
