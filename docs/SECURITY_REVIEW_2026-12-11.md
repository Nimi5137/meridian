# Meridian staging security review — 2026-12-11

## Scope and evidence

This is a read-only review of the linked Meridian Staging Supabase project (`wtvjlrjjwpzfcttkrizu`) and the current GitHub main branch at `cfbda2a10f042cb7829587372b11aabbe490f2d5`.

Reviewed:
- Supabase security advisor output and function catalog.
- Definitions of `append_agent_message`, `list_agent_conversation`, `log_event`, `begin_ai_task`, `finish_ai_task`, `finish_ai_usage`, `save_profile_sections`, and `save_profile_skills`.
- Applied migration inventory.
- Existing follow-up issue #14.
- Existing CV security architecture in `CV_SECURITY.md`.

No SQL was applied to the live database. PR #18 proposes a canonical migration and regression tests for SEC-03; its migration-equivalent logic was exercised inside a transaction and rolled back. No production project was accessed or changed.

## Executive summary

- A fresh catalog query found **22 public SECURITY DEFINER functions executable by `authenticated` and zero executable by `anon`**. Supabase's advisor reports 22 affected entries. This is a warning requiring function-by-function intent review, not proof that all 22 are exploitable.
- All catalogued public SECURITY DEFINER functions set an empty `search_path`. User-facing functions reviewed here check `auth.uid()`; service-role-only functions use separate trusted callers. A full function-by-function ownership review is still required.
- No cross-user data access exploit was demonstrated in this review.
- The most concrete issues are forged agent-role messages, unbounded conversation aggregation, incorrect/non-recursive PII filtering in `log_event`, and incomplete size/type bounds in AI/profile RPCs.
- Staging has no user or application data to use for realistic end-to-end testing. The health advisor returned no health issues; this does not establish application readiness.

## Confirmed findings

### SEC-01 — Authenticated callers can forge assistant-labelled conversation messages
**Function:** `public.append_agent_message(text,text,jsonb,text,text)`

The function accepts both `user` and `agent` roles from an authenticated caller. It checks text length (1–20,000) but only checks that grounding is an array; it does not validate item types, item count, per-item size, or total serialized size.

**Impact:** a signed-in user can insert fabricated assistant-labelled messages into their own conversation and create oversized grounding payloads. This is a conversation-integrity and resource-abuse issue; no cross-user access is implied.

**Recommended fix:** separate user-message writes from trusted agent-message writes. The authenticated RPC should accept only `role='user'`; trusted server code should write assistant messages through a service-role-only path after validating ownership and payload bounds. Verify every application call site before changing grants or signatures.

**Required tests:** authenticated user role accepted; authenticated agent role rejected; service-role agent write succeeds; grounding non-array, non-string elements, too many entries, oversized entries and oversized serialized payload rejected; cross-user conversation write denied.

### SEC-02 — Legacy conversation RPC aggregates unlimited history
**Function:** `public.list_agent_conversation()`

It aggregates every message in a user's conversation into one JSON value with no row or byte limit. PR #12 moved the application prompt path to a bounded RLS-protected query of the latest 10 messages, but the RPC remains callable.

**Impact:** unnecessarily large responses and avoidable resource consumption for long-lived conversations.

**Recommended fix:** confirm there are no remaining callers, then revoke authenticated execution or retain a strictly bounded, paginated API. Do not remove it until compatibility is verified.

**Required tests:** application code has no dependency on the RPC; authenticated access is denied if revoked; the replacement query returns a deterministic latest-10 window in chronological prompt order.

### SEC-03 — Event log sanitizer stops at the first sensitive key and is not recursive
**Function:** `public.log_event(text,text,text,jsonb)`

The current loop uses `EXIT WHEN key = ANY(sensitive)`, which stops the entire object iteration on the first sensitive key instead of skipping only that key. Filtering only examines top-level keys, so nested objects/arrays can retain sensitive fields. There is no explicit maximum input depth or serialized size.

**Impact:** event details may retain nested PII or omit unrelated safe keys depending on key order. This is a privacy/logging hygiene issue.

**Proposed patch in PR #18:** replace the sanitizer with a recursive depth-, item-, string- and serialized-size-bounded sanitizer. Drop sensitive keys at every object depth; truncate or omit oversized values; never log free-form CV, cover-letter, address, email, phone, credentials or token content. Keep the helper inaccessible to client roles. The migration-equivalent SQL and assertions passed in a staging transaction that was rolled back; the canonical migration remains unapplied pending complete CI and review.

**Required tests:** sensitive key first/middle/last; nested object; object inside array; case variants; oversized string/object; excessive nesting; safe keys retained independent of key order.

### SEC-04 — AI task payload lengths are not bounded in the RPC definitions reviewed
**Functions:** `begin_ai_task`, `finish_ai_task`

`begin_ai_task` validates task type but writes `p_input` without a length limit. `finish_ai_task` checks ownership and running status but does not bound `p_output` or `p_error`.

**Impact:** oversized task records and unnecessary storage/response costs.

**Recommended fix:** add conservative, documented input/output/error limits that exceed legitimate product payloads, and ensure the application handles explicit rejection. Avoid logging sensitive raw prompts or CV text.

**Required tests:** normal payloads accepted; values at the boundary accepted; values above the boundary rejected; cross-user task update rejected; completed task cannot be overwritten.

### SEC-05 — Profile JSON RPCs need stricter shape and cast validation
**Functions:** `save_profile_sections`, `save_profile_skills`

The reviewed definitions bound some array counts and text fields, but do not consistently bound nested JSON bytes/depth or per-field string lengths. Several JSON values are cast directly to dates/booleans; malformed values can raise database exceptions. `save_profile_skills` does not bound proficiency length and casts `verified` directly to boolean.

**Impact:** malformed profile input can cause failed saves; oversized nested values can inflate records; error handling may be inconsistent.

**Recommended fix:** validate the full input shape before any delete/insert; cap serialized payload, item count and individual strings; validate dates/booleans before casts; reject invalid input atomically rather than partially accepting it.

**Required tests:** invalid date, invalid boolean, null/missing optional values, wrong JSON types, long nested strings, maximum valid arrays, over-limit arrays and rollback/no-partial-write behavior.

## Function-by-function permission review required

The advisor flagged 22 authenticated-callable SECURITY DEFINER functions. Do not blanket-revoke them: several may intentionally implement user-scoped atomic operations that cannot safely be replaced with direct table writes under RLS.

For each function, record:
1. exact application call sites and whether the caller is browser, authenticated server action, or service role;
2. whether it uses `auth.uid()` and checks row ownership on every read/update/delete;
3. whether it accepts caller-controlled user IDs or role/status values;
4. input size, shape, type and enum bounds;
5. whether the operation is intentionally SECURITY DEFINER;
6. exact EXECUTE grants for `anon`, `authenticated`, `service_role` and `public`;
7. cross-user and negative test results.

Flagged functions include:
- `append_agent_message`
- `apply_profile_import`
- `approve_application`
- `approve_document_version`
- `begin_ai_task`
- `begin_ai_usage`
- `clear_agent_conversation`
- `consume_ai_request`
- `delete_career_entry_if_unchanged`
- `finish_ai_task`
- `finish_ai_usage`
- `list_agent_conversation`
- `log_event`
- `mark_notifications_read`
- `my_account_deletion_in_progress`
- `record_manual_application`
- `save_profile_if_unchanged`
- `save_profile_sections`
- `save_profile_skills`
- `sync_profile_sections`
- `transition_application_status`
- `update_career_entry_if_unchanged`

The independent catalog query confirmed 22 unique public SECURITY DEFINER functions executable by `authenticated`, with none executable by `anon`.

## Existing controls observed

- The prior catalog review found RLS enabled across the public tables.
- The inspected SECURITY DEFINER functions set an empty search path.
- The prior catalog review found no public SECURITY DEFINER function executable by `anon`.
- Migration `20261210204920_staging_security_hardening` already revokes direct execution of trigger/internal and ingestion-only functions and changes a pure predicate helper to SECURITY INVOKER.
- Migration `20261210240000_enforce_cv_upload_scan_boundary` removes direct authenticated Storage insert access to the CV bucket.
- CV upload is designed to fail closed until the private scanner/parser services are deployed and verified; see `CV_SECURITY.md`.

## Release gates

Do not mark security review complete until:
- every flagged function has a documented intended caller and exact grants;
- SEC-01 through SEC-05 are fixed or explicitly accepted with rationale;
- SQL regression tests cover ownership, forged roles, PII sanitization, size/type bounds and atomic rollback;
- migrations are applied to Meridian Staging only and the advisor is re-run;
- CV scanner/parser hosted verification passes before uploads are enabled;
- no secrets, CV bytes or extracted CV text appear in logs.

## Follow-up tracking

Primary tracking issue: https://github.com/Nimi5137/meridian/issues/14

This report is an evidence-based review, not a penetration test or a claim that the product is secure for public launch.
