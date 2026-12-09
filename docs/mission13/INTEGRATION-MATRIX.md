# Mission013 — Integration Matrix

One row per integration and meaningful sub-check. Statuses: **PASS** (the code
path was exercised by a real local/unit test), **FAIL**, **BLOCKED** (a live
test is not possible due to missing configuration/authorization/egress),
**NOT APPLICABLE** (not implemented). Mock-based unit tests exercise real
production logic but **do not** prove a live service is operational.

## Summary

Recounted against every sub-check row below: **25 rows total**.

| Status | Count |
| --- | --- |
| PASS | 13 |
| FAIL | 0 |
| BLOCKED | 11 |
| NOT APPLICABLE | 1 |

**PASS breakdown by test method:** 2 `LOCAL-LIVE` (CV malware scanner, CV
isolated parser — real local Unix socket/process execution) and 11 `UNIT(mock)`
(real production logic exercised with an injected/mocked network boundary).
**BLOCKED** rows are live/hosted tests that could not be executed (missing
configuration/authorization/egress); they are not defect verdicts.

**Legend for "Test method":** `UNIT(mock)` = real production logic tested with
an injected/mocked network boundary; `LOCAL-LIVE` = real local Unix-socket /
local-process execution of the production code path; `INSPECT` = code/config
inspection only (no execution possible).

## 1. Supabase authentication and server/client access

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Server/client client construction (fails when unconfigured) | `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts` | UNIT(mock) | Throws `Supabase is not configured` / `Server database configuration is missing` when env absent | `tests/auth-actions.test.ts`, `tests/billing.test.ts`; readiness probe | BLOCKED (live) |
| Sign-in / sign-up / password flows | `src/app/actions.ts` (`authAction`) | UNIT(mock) | Validation + redirect logic correct; password opaque (no trim) | `tests/auth-actions.test.ts`, `tests/auth-credentials.test.ts` | BLOCKED (live) |
| Auth callback (`exchangeCodeForSession`, restricted `next`) | `src/app/auth/callback/route.ts` | UNIT(mock) | `next` constrained to `/settings` or `/dashboard` (no open redirect); generic failure on invalid code | `tests/auth-callback.test.ts` | BLOCKED (live) |

## 2. Supabase database access and workflows

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| DB read/write workflows (profiles, applications, career entries) | `src/app/actions.ts`, `src/app/profile/import-actions.ts`, `src/lib/onboarding.ts` | UNIT(mock) | Bounded inserts/updates, ownership-scoped queries, conflict handling correct | `tests/profile-form.test.ts`, `tests/career-entry.test.ts`, `tests/onboarding.test.ts` | BLOCKED (live) |
| RLS / storage policies (SQL) | `supabase/migrations/20261121142916_api_grants.sql`, `…142803_original_cvs.sql`, `…174535_revoke_dangerous_table_privileges.sql`; fixtures `tests/storage-policy-rls.sql`, `tests/database-rls.sql` | INSPECT | 29 tables, RLS on all; storage bucket private; per-user folder policies | Migration SQL + RLS fixtures (not executed — no hosted DB) | BLOCKED (live) |

## 3. AI provider registry, configuration, request handling

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Provider/model config resolution + fail-closed | `src/lib/ai/config.ts`, `src/lib/ai/service.ts` (`resolveConfig`) | UNIT(mock) | Throws when key/model missing or invalid; no silent cross-provider fallback | `tests/ai.test.ts`, `tests/readiness.test.ts` | PASS |
| Request handling: timeouts, HTTP errors, malformed/oversized responses, response validation, no-silent-fallback | `src/lib/ai/service.ts` (`HttpAdapter`) | UNIT(mock) | 30s timeout, size cap, zod validation, truncation/tool-use rejection, fail-closed on incomplete | `tests/ai.test.ts` | PASS |
| Live provider call | `src/lib/ai/service.ts` | INSPECT + attempted | `api.groq.com` unreachable (SSL exit 35); no `*_API_KEY` configured | readiness probe; egress test | BLOCKED |

## 4. SMTP / email provider

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Email delivery workflow | — (no `smtp`/`nodemailer`/`resend`/`sendgrid`/`sendEmail` code found) | INSPECT | Email delivery is **not implemented** | `grep` across `src/`, `scripts/`, `services/` | NOT APPLICABLE |

## 5. Job-board connectors and ingestion

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| `fetchBoard` parsing / normalization / dedup / safety limits | `src/lib/jobs/connectors.ts` | UNIT(mock) | HTTPS-only, bounded responses, dedup, fail-on-partial, per-source parsing correct | `tests/ingestion-worker.test.ts` | PASS |
| Ingestion worker lease-fencing / commit / failure handling | `src/lib/jobs/worker.ts`, `src/lib/jobs/monitoring.ts` | UNIT(mock) | Lease-fenced idempotent upserts, batch commit, failure recording correct | `tests/ingestion-worker.test.ts`, `tests/ingestion-monitoring.test.ts` | PASS |
| Live read-only public endpoint | `src/lib/jobs/connectors.ts` | INSPECT + attempted | External egress blocked; no board config | egress test; `scripts/add-board.ts` | BLOCKED |

## 6. Google OAuth and connected accounts

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Authorization URL / PKCE / code exchange / scope checks | `src/lib/integrations/google.ts` | UNIT(mock) | S256 PKCE, offline scope assertion, bounded responses correct | `tests/google-integration.test.ts` | PASS |
| Token sealing / refresh lease (`claim_integration_refresh`) | `src/lib/integrations/google-store.ts`, `src/lib/integrations/crypto.ts` | UNIT(mock) | AES-256-GCM sealed, context-bound, lease-fenced refresh | `tests/google-store.test.ts` | PASS |
| Callback route (state compare, timing-safe, verifier unseal) | `src/app/api/integrations/google/callback/route.ts` | UNIT(mock) | Timing-safe state compare, cookie cleared, generic errors | `tests/google-callback.test.ts` | BLOCKED (live) |

## 7. Microsoft OAuth and connected accounts

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Authorization URL / PKCE / code exchange / scope checks | `src/lib/integrations/microsoft.ts` | UNIT(mock) | S256 PKCE, scope/offline assertion, bounded responses correct | `tests/microsoft-integration.test.ts` | PASS |
| Token sealing / refresh lease | `src/lib/integrations/microsoft-store.ts` | UNIT(mock) | AES-256-GCM sealed, context-bound, lease-fenced refresh | `tests/microsoft-store.test.ts` | PASS |
| Callback route | `src/app/api/integrations/microsoft/callback/route.ts` | UNIT(mock) | State/verifier handling correct | `tests/microsoft-callback.test.ts` | BLOCKED (live) |

## 8. Stripe (safe non-mutating inspection / test-mode only)

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| Config / entitlements / price resolution | `src/lib/billing/config.ts`, `src/lib/billing/access.ts`, `src/lib/billing/entitlements.ts` | UNIT(mock) | HTTPS origin enforcement, price resolution, entitlement logic correct | `tests/billing.test.ts` | PASS |
| Webhook signature verification + bounded body + event handling | `src/app/api/stripe/webhook/route.ts`, `src/lib/billing/webhook-body.ts` | UNIT(mock) | Signature verified, body bounded, checkout ownership match, rpc sync | `tests/webhook.test.ts` | PASS |
| Live test-mode check | `src/lib/billing/config.ts` | INSPECT + attempted | No `STRIPE_SECRET_KEY`; Stripe API unreachable; no charges made | readiness probe; egress test | BLOCKED |

## 9. CV upload, storage, parsing, and security boundaries

| Sub-check | Implementation reference | Test method | Actual result | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| File type / size / MIME / magic-byte validation | `src/app/actions.ts` (`uploadOriginal`), `src/lib/cv/schemas.ts` | UNIT(mock) | 4 MiB cap; PDF/DOCX magic-byte match enforced; filename sanitized | `tests/cv.test.ts`, `tests/cv-scan-actions.test.ts` | PASS |
| Malware scanner (ClamAV INSTREAM) fail-closed + real protocol | `src/lib/cv/malware-scan.ts` | LOCAL-LIVE | Real Unix-socket server: `clean` accepted, `FOUND`→infected, unknown/timeout/absent→unavailable (fail-closed) | `tests/malware-scan.test.ts` | PASS |
| Isolated parser (separate process, no in-process fallback) | `src/lib/cv/isolated-parser.ts`, `scripts/cv-parser-service.ts` | LOCAL-LIVE | Real parser process over Unix socket: extracts synthetic DOCX; invalid/unavailable→fail-closed | `tests/isolated-parser.test.ts` | PASS |
| Hosted storage upload + RLS end-to-end | `src/app/actions.ts` (`uploadOriginal`), `…142803_original_cvs.sql` | INSPECT | Bucket private, per-user folder RLS; upload path correct, but no Supabase to execute | RLS SQL; `tests/cv.test.ts` | BLOCKED (live) |

## Notes

- **Row count.** There are **25 sub-check rows** across the 9 integration
  areas. Summary totals above are recounted from these rows.
- **No FAIL.** No integration test that could be executed failed, and no
  verified defect was found that required a code change (see `FIX-LOG.md`).
- **BLOCKED is environmental, not a defect verdict.** A BLOCKED row means the
  live test could not be run here; the underlying code may still be correct.
- **PASS rows are code-path tests**, not proof of live operational status.
- **CV is one integration area with two distinct test scopes.** Its *local
  boundary protocol* (file validation, ClamAV scanner, isolated parser) is
  **PASS** via real local execution; its *hosted storage end-to-end* scope is
  **BLOCKED** (no configured Supabase). The CV area is **not** counted as two
  independent integrations — the two scopes are reported separately within the
  single CV area.
