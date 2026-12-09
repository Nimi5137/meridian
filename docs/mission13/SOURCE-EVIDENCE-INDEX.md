# Mission013 — Source Evidence Index

For each security/integration claim, this index lists the exact source files,
the exact test files, what the test actually proves, and what remains
unverified. **Review snapshots** of all listed files are in
`checkpoints/mission13/source-review/` (unmodified copies of the current
workspace files; original repo path == relative path; each file's SHA-256 is in
`checkpoints/mission13/source-review/SOURCE-EVIDENCE.sha256`).

**Test-method categories used below:**
- **MOCKED-NETWORK** — a unit test that exercises real production logic with an
  injected/mocked network boundary (fetch/transport/DB). Proves the code logic;
  **does not** prove a live external service is operational.
- **LOCAL-SOCKET/PROCESS** — a test that runs the real production code path
  against a real local Unix socket or a real local spawned process.
- **LIVE-EXTERNAL** — a test against a real external/hosted service. **None
  were executed** in Mission013 (no credentials, no hosted DB, blocked egress).

## 1. CV upload file validation (magic bytes, size, MIME, filename)

- **Claim:** Uploads enforce a 4 MiB cap, require a real PDF/DOCX by magic
  bytes, set an explicit MIME type, and sanitize the filename.
- **Source:** `src/app/actions.ts` (`uploadOriginal`), `src/lib/cv/schemas.ts`
- **Test:** `tests/cv.test.ts`, `tests/cv-scan-actions.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** The validation logic rejects wrong extensions, mismatched
  magic bytes, and oversized files, and builds a sanitized storage path.
- **Unverified:** Behavior against the **hosted** storage upload (no Supabase);
  that the deployed bucket enforces the declared `allowed_mime_types`.

## 2. CV malware scanning (ClamAV INSTREAM, fail-closed)

- **Claim:** The scanner streams bytes to a local ClamAV socket and **fails
  closed** (no clean verdict on error/timeout/unknown response/unconfigured).
- **Source:** `src/lib/cv/malware-scan.ts`
- **Test:** `tests/malware-scan.test.ts`
- **Method:** **LOCAL-SOCKET** (real Unix-socket server)
- **Proves:** `clean` is accepted only on a real `stream: OK`; `FOUND` →
  infected; unknown/timeout/absent/oversized → `unavailable`. No contents or
  signatures are logged.
- **Unverified:** That a **deployed** ClamAV service returns correct verdicts
  for real malware (no `CV_SCANNER_SOCKET`; service not deployed here).

## 3. CV isolated parser (no in-process fallback, fail-closed)

- **Claim:** Extraction is delegated to a **separate parser process** over a
  Unix socket with **no in-process fallback**. The **intended
  resource-isolation restrictions are documented in `CV_SECURITY.md`**, but
  **deployed container isolation and hard resource limits were not verified**.
- **Source:** `src/lib/cv/isolated-parser.ts`, `scripts/cv-parser-service.ts`,
  `src/lib/cv/extract-text.ts`, `services/cv-parser/Dockerfile`,
  `CV_SECURITY.md`
- **Test:** `tests/isolated-parser.test.ts`, `tests/docx.test.ts`,
  `tests/pdf.test.ts`
- **Method:** **LOCAL-SOCKET/PROCESS** (real parser process spawned)
- **Proves:** **Locally tested** — a synthetic DOCX is extracted through the
  real **separate-process** boundary and the **Unix-socket protocol**; invalid
  documents and an unavailable service fail closed. DOCX/PDF parsing bounds
  (page count, XML/text limits, DTD rejection) are enforced in code.
- **Documented (by inspection):** the **intended deployment restrictions** for
  resource isolation are set out in `CV_SECURITY.md` (unprivileged user,
  no secrets/network/data mounts, restrictive socket ownership/mode, read-only
  rootfs, dropped capabilities, `--network none`, bounded resource limits,
  external watchdog).
- **Unverified:** the **actual deployed container isolation** and **hard
  resource limits** — container/network/filesystem restrictions and
  PID/memory/CPU limits in a **deployed** environment were **not** tested (no
  `CV_PARSER_SOCKET`; the service was not deployed here, and the image was not
  built or run in a container in this environment). The local
  socket/process test is a **separate local process, not a sandbox**.

## 4. CV parser deployment-security requirements (`CV_SECURITY.md`)

- **Claim:** The parser deployment-security requirements are documented in the
  root `CV_SECURITY.md`, which the parser Dockerfile explicitly instructs
  operators to follow.
- **Source:** `CV_SECURITY.md`, `services/cv-parser/Dockerfile`,
  `scripts/cv-parser-service.ts`, `src/lib/cv/isolated-parser.ts`
- **Test:** none (design/policy document — reviewed by inspection only)
- **Method:** **INSPECT ONLY** (documentation read)
- **What the document specifies:** `CV_SECURITY.md` ("CV processing security —
  staging only, not a release approval") sets out deployment restrictions for
  the parser and scanner. For the parser it requires building
  `services/cv-parser/Dockerfile` from the repo root after reviewing and pinning
  the base image and dependency supply chain; running as the image's unprivileged
  `node` user with **no secrets, no network, no application data mounts**; a
  dedicated socket directory accessible only to the app and parser's trusted
  UID/group (socket mode `0660`, restrictive directory/volume ownership and
  mode); and a hardened container profile: read-only root filesystem, all
  capabilities dropped, `no-new-privileges`, default/tighter seccomp/AppArmor,
  `--network none`, bounded writable temporary storage, PID/memory/CPU limits,
  and an external watchdog with a hard per-job wall-clock limit. It also requires
  that `node --import tsx scripts/cv-parser-service.ts` be run only inside that
  isolated deployment with `CV_PARSER_SOCKET` pointing at its socket, that the
  web app must not share application secrets with the parser, and that
  container/file/network isolation be validated with adversarial tests plus
  restart-recovery verification. The document additionally records the parser's
  own bounds (4 MiB input, 30 PDF pages, bounded DOCX XML, 40,000 characters of
  extracted text) while stating these limits **are not a sandbox**.
- **Relation to the Dockerfile and parser service:** the Dockerfile's header
  line — "Run with the restrictions in CV_SECURITY.md; never pass application
  credentials" — is a pointer to this policy; the policy supplies the concrete
  container profile and socket ownership/mode rules the Dockerfile image is
  meant to satisfy. `scripts/cv-parser-service.ts` implements the socket
  protocol and the one-document-at-a-time / size limits that the policy relies
  on; the policy states the service's JavaScript timer is **not** a hard CPU
  limit and must be backed by the external watchdog.
- **Supported by source inspection:** the **separate-process architecture**
  (extraction never falls back to parsing in the web process; the socket
  protocol and bounds are implemented in `scripts/cv-parser-service.ts`,
  `src/lib/cv/isolated-parser.ts`, `src/lib/cv/extract-text.ts`); the existence
  and wording of the deployment-restriction policy (`CV_SECURITY.md`); and the
  Dockerfile's directive to run under those restrictions.
- **Not verified (not deployed here):** the actual **deployed container
  isolation and resource limits** — read-only rootfs, dropped capabilities,
  no-new-privileges, seccomp/AppArmor, `--network none`, and PID/memory/CPU
  limits — were **not** exercised. `CV_SECURITY.md` explicitly states the
  supplied image was **not built or run in a container** in this environment and
  that actual isolation depends on deployment, kernel, runtime, filesystem
  permissions, image review and resource limits, none of which were
  independently audited or validated. The local socket/process tests are a
  **separate local process, not a sandbox**.
- **Cross-reference:** this section supports item 3. It clarifies that
  "resource isolation" is **intended/documented**, and that **separate-process
  architecture** is verified locally, but **actual deployed isolation is not**.

## 5. CV download route (ownership + signed URL)

- **Claim:** Download requires ownership and returns a short-lived signed URL.
- **Source:** `src/app/cv/[id]/route.ts`
- **Test:** `tests/cv.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** The route checks `original_cvs` ownership by `user_id` before
  issuing a signed URL.
- **Unverified:** Live signed-URL issuance/authorization against hosted
  storage; that a signed URL cannot be used to reach another user's object.

## 6. CV storage RLS / bucket policy (static only)

- **Claim:** The `career-documents` bucket is private with per-user folder RLS.
- **Source:** `supabase/migrations/20261121142803_original_cvs.sql`,
  `supabase/migrations/20261121142916_api_grants.sql`,
  `supabase/migrations/20261121174535_revoke_dangerous_table_privileges.sql`,
  `supabase/migrations/20261121172412_account_deletion_guards.sql`
- **Test fixtures:** `tests/storage-policy-rls.sql`, `tests/database-rls.sql`
- **Method:** **INSPECT ONLY** (SQL read; fixtures **not executed** — no DB)
- **Proves:** The migration SQL *declares* a private bucket, per-user folder
  policies, and an account-deletion storage guard.
- **Unverified:** Whether the **deployed** project has exactly these policies;
  whether its Storage API actually rejects cross-user reads/writes; whether the
  deployed schema matches the current migrations. **Not claimed as prevented in
  the deployed environment.**

## 7. Supabase server/client + auth

- **Claim:** Server client fails closed when unconfigured; auth flows validate
  input and restrict the callback `next` target.
- **Source:** `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts`,
  `src/app/auth/callback/route.ts`, `src/app/actions.ts`,
  `src/lib/auth.ts`, `src/lib/auth-credentials.ts`
- **Test:** `tests/auth-actions.test.ts`, `tests/auth-callback.test.ts`,
  `tests/auth-credentials.test.ts`, `tests/billing.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** Config fail-closed, password handling, and `next` restriction
  (`/settings` or `/dashboard` only) logic.
- **Unverified:** Live authentication against a hosted Supabase.

## 8. Supabase database workflows

- **Claim:** Profile/application/career workflows are bounded and ownership-scoped.
- **Source:** `src/app/actions.ts`, `src/app/profile/import-actions.ts`,
  `src/lib/onboarding.ts`, `src/lib/cv/career-entry.ts`, `src/lib/cv/profile-form.ts`
- **Test:** `tests/profile-form.test.ts`, `tests/career-entry.test.ts`,
  `tests/onboarding.test.ts`, `tests/cv-extraction-gate.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** Bounded inserts/updates and ownership-scoped queries.
- **Unverified:** Live RLS enforcement and data workflows against hosted Supabase.

## 9. AI provider registry, config, request handling

- **Claim:** Provider/model config is validated and fails closed; the HTTP
  adapter enforces timeout, size caps, response validation, and rejects
  incomplete completions; no silent fallback.
- **Source:** `src/lib/ai/config.ts`, `src/lib/ai/service.ts`, `src/lib/ai/usage.ts`
- **Test:** `tests/ai.test.ts`, `tests/ai-usage.test.ts`, `tests/readiness.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** Config resolution, error/timeout/malformed-response handling, and
  quota reservation logic.
- **Unverified:** Any **live** provider call (no API keys; egress blocked).

## 10. Job-board connectors + ingestion worker

- **Claim:** Connectors are HTTPS-only, bounded, deduplicate, and fail on
  partial data; the worker is lease-fenced and idempotent.
- **Source:** `src/lib/jobs/connectors.ts`, `src/lib/jobs/worker.ts`,
  `src/lib/jobs/monitoring.ts`
- **Test:** `tests/ingestion-worker.test.ts`, `tests/ingestion-monitoring.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** Parsing/normalization/dedup/limits and lease-fenced commit logic.
- **Unverified:** Live read-only requests against real board endpoints (egress
  blocked; no board config).

## 11. Google OAuth

- **Claim:** PKCE (S256), scope/offline assertion, sealed context-bound tokens,
  lease-fenced refresh, timing-safe callback state.
- **Source:** `src/lib/integrations/google.ts`,
  `src/lib/integrations/google-store.ts`, `src/lib/integrations/crypto.ts`,
  `src/app/api/integrations/google/callback/route.ts`
- **Test:** `tests/google-integration.test.ts`, `tests/google-store.test.ts`,
  `tests/google-callback.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** Authorization URL construction, code exchange, token sealing,
  refresh fencing, and callback state handling.
- **Unverified:** A **live** Google authorization/exchange/connect.

## 12. Microsoft OAuth

- **Claim:** PKCE, scope/offline assertion, sealed tokens, lease-fenced refresh.
- **Source:** `src/lib/integrations/microsoft.ts`,
  `src/lib/integrations/microsoft-store.ts`, `src/lib/integrations/crypto.ts`,
  `src/app/api/integrations/microsoft/callback/route.ts`
- **Test:** `tests/microsoft-integration.test.ts`, `tests/microsoft-store.test.ts`,
  `tests/microsoft-callback.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** Authorization URL, code exchange, token sealing, refresh fencing,
  and callback handling.
- **Unverified:** A **live** Microsoft authorization/exchange/connect.

## 13. Stripe (config, entitlements, webhook)

- **Claim:** HTTPS origin enforcement, price/entitlement resolution, webhook
  signature verification, bounded body, checkout ownership match.
- **Source:** `src/lib/billing/config.ts`, `src/lib/billing/access.ts`,
  `src/lib/billing/entitlements.ts`, `src/lib/billing/webhook-body.ts`,
  `src/app/api/stripe/webhook/route.ts`
- **Test:** `tests/billing.test.ts`, `tests/webhook.test.ts`
- **Method:** MOCKED-NETWORK
- **Proves:** Config/entitlement logic and webhook signature/event handling.
- **Unverified:** Any **live** Stripe test-mode call (no keys; egress blocked).
  No charges/subscriptions/refunds were created.

## 14. Readiness / configuration detection

- **Claim:** `readiness()` reports each integration's configured/unconfigured
  state from the environment without exposing secret values.
- **Source:** `src/lib/readiness.ts`
- **Test:** `tests/readiness.test.ts`
- **Method:** MOCKED-NETWORK (and run live against `process.env` in
  `TEST-RESULTS.md`)
- **Proves:** Detection logic; the live run reported all integrations
  `not configured` in this environment.
- **Unverified:** Nothing further — this is a local computation over the
  environment, not an external call.

## Cross-cutting

- **No LIVE-EXTERNAL test was executed for any integration** (no credentials,
  no hosted Supabase, blocked egress). All "BLOCKED" statuses reflect that.
- **LOCAL-SOCKET/PROCESS** evidence exists only for the CV scanner and parser
  boundary (items 2–3).
- **MOCKED-NETWORK** tests prove code logic only; they are **not** evidence that
  the corresponding external service is operational.
- Source snapshots are **review copies only**; no source, test, configuration,
  dependency, or migration file was modified.
