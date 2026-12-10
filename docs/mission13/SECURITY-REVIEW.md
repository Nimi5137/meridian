# Mission013 — Security Review

## Current follow-up — 2026-12-10

- Live staging now has 64 canonical migrations, 48 public tables with RLS enabled, and a private `career-documents` bucket. Rollback-only live SQL tests confirmed authenticated direct CV Storage inserts are denied and cross-user metadata access is denied. The app writes through the server-only service-role client only after a clean scanner verdict.
- The original main-branch CV clients used local Unix sockets. The merged change `038fcefcc7ec9914c26a8e414f38f092c1d6b00b` replaces these with ClamAV `INSTREAM` over private TCP and an authenticated private TCP parser protocol. The parser token is checked with `timingSafeEqual`; the parser remains a separate unprivileged process with no in-process fallback.
- `CV_SECURITY.md` now documents the intended Railway topology. The parser and scanner are **not deployed**; container resource limits and the hosted upload → scan → store → extract journey remain unverified. CV uploads must stay fail-closed until these are tested.
- The private TCP implementation is merged, but the scanner and parser services are not deployed. The remaining sections are historical findings from the earlier Mission013 review and should be read in light of this update.

Focused on CV upload/storage/parser boundaries, OAuth/token handling, and
secret handling/logging. Severities: **CRITICAL / HIGH / MEDIUM / LOW /
INFORMATIONAL**. The original Mission013 snapshot below predates the later live
staging database verification. See the current follow-up below for the updated
hosted-storage results and the private TCP transport refactor.

## 1. CV upload / storage / parser boundary

**What is implemented (verified by code inspection and local tests):**

- **File validation** (`src/app/actions.ts` → `uploadOriginal`): 4 MiB size
  cap; extension + **magic-byte** match required (`%PDF-` for PDF, `PK\x03\x04`
  for DOCX); MIME set explicitly; filename sanitized (control chars, path
  separators stripped, 200-char cap).
- **Malware scanning** (`src/lib/cv/malware-scan.ts`): ClamAV `INSTREAM` over a
  private TCP connection; **fail-closed** — unknown responses, timeouts, connection
  errors, absent config, or out-of-range size all resolve to `unavailable`,
  which disables upload/extraction. No clean verdict is inferred on errors and
  no CV contents or signatures are logged. Verified against a **real local
  TCP test server** (`tests/malware-scan.test.ts`).
- **Parser isolation** (`src/lib/cv/isolated-parser.ts`,
  `scripts/cv-parser-service.ts`, `services/cv-parser/Dockerfile`,
  `CV_SECURITY.md`): extraction is delegated to a **separate parser process**
  over authenticated private TCP with **no in-process fallback**, and fails closed on
  invalid documents and an unavailable service. The **separate-process
  architecture** is verified by spawning the **real parser process**
  (`tests/isolated-parser.test.ts`) — but that is a local TCP/process test,
  **not a sandbox**. The intended **deployment restrictions** (unprivileged
  `node` user, no application credentials or app-data mounts, private-only
  networking, parser shared-token authentication, read-only rootfs, dropped
  capabilities, no-new-privileges, seccomp/AppArmor where supported, bounded
  PID/memory/CPU limits, external watchdog) are documented in the root **`CV_SECURITY.md`**, which the Dockerfile
  explicitly points operators to. The **actual deployed container isolation and
  resource limits were not verified** — the image was not built or run in a
  container in this environment (see `SOURCE-EVIDENCE-INDEX.md` §4). The local
  test therefore verifies the separate-process boundary only, **not** operational
  resource isolation.
- **Storage authorization** (`supabase/migrations/…142803_original_cvs.sql`):
  bucket `career-documents` is **private** (`public=false`), with per-user
  folder RLS for select/insert/delete; `original_cvs` check constraint binds
  `storage_path` folder to `auth.uid()`.
- **Download** (`src/app/cv/[id]/route.ts`): ownership-checked, 60-second
  signed URL, `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`.
- **Account-deletion guard** (`…172412_account_deletion_guards.sql`): a
  `BEFORE INSERT` trigger guards career-storage writes during staged deletion.

**Assessment of the Mission008 "direct storage API bypass" concern — split
between what is verified by inspection and what is not:**

**Verified by inspection (static, no live database involved):**

- The migration SQL (`supabase/migrations/…142803_original_cvs.sql`) defines a
  **private** bucket `career-documents` (`public=false`).
- The same migration defines **per-user folder RLS policies** on
  `storage.objects` for select/insert/delete, scoped to
  `(storage.foldername(name))[1]=auth.uid()`, plus a `original_cvs` check
  constraint binding `storage_path` to `auth.uid()`.
- The application contains **ownership checks** (queries filtered by
  `user_id`/`auth.uid()`) and the service-role client (`src/lib/supabase/admin.ts`)
  is confined to **`server-only`** server modules.

**Not verified (no configured hosted Supabase; RLS fixtures were NOT executed
against a live database):**

- Whether the **deployed** hosted project actually has exactly these bucket and
  RLS policies (the deployed schema/policies could differ from the migration
  files).
- Whether the deployed **Storage API actually rejects cross-user reads and
  writes** for authenticated users.
- Whether the deployed schema and policies match the current migration files
  (the migration-discrepancy governance issue is separately open).

**Therefore this review does NOT claim that cross-user access is prevented in
the deployed environment.** The RLS-based mitigation is established only by
**static inspection of the migration SQL**, not by a live test. The
application-level **malware and magic-byte validation** defense-in-depth
finding below remains and is unaffected: the app enforces content validation
before upload, and the CV scanner/parser fail-closed behavior is verified by
real local tests. The residual gap is that this content gate lives in the
**application**, not the storage layer, so it is not independently enforced by
storage — and the storage-layer enforcement itself is unverified live.

### Findings

| ID | Finding | Severity | Status | Remediation |
| --- | --- | --- | --- | --- |
| CV-1 | **CV scanner and parser services are not deployed** in this environment (`CV_SCANNER_HOST` / `CV_PARSER_HOST` / `CV_PARSER_TOKEN` unset). Uploads and extraction **fail closed** (disabled), so this is a readiness gap, not an active exploit. | MEDIUM | Open (environmental) | Deploy the private ClamAV TCP service + authenticated parser container in staging and re-run the upload→scan→store→extract path. |
| CV-2 | **Content scanning is enforced in the app, not at the storage layer.** Static inspection of the migration SQL indicates authenticated Storage API access is folder-confined by RLS, but **this RLS enforcement is not live-verified** (no hosted DB), and storage does not independently validate magic bytes or scan for malware. A future/alternate upload path would not be scanned. | MEDIUM | Open (defense-in-depth + unverified live) | Add storage-side validation or ensure all writes funnel through `uploadOriginal`; consider a storage webhook/trigger to re-scan. Requires hosted-config change — out of scope here. |
| CV-3 | **Bucket `allowed_mime_types` relies on the client-supplied `contentType`,** which can be spoofed; the real defense is the app's magic-byte check. Storage RLS does not independently validate content. **Whether the deployed bucket enforces the declared MIME list is not verified.** | LOW | Acknowledged | Keep magic-byte validation as the authoritative gate; do not rely on MIME alone. |
| CV-4 | **Parser resource limits are enforced in code** (4 MiB input, 200 KB response, 15s scanner / 30s parser client timeout, `maxConnections=10`, single-flight) and the separate-process architecture is verified locally. **However, the parser's intended deployment isolation (read-only rootfs, dropped capabilities, private-only network, PID/memory/CPU limits, watchdog) is documented in `CV_SECURITY.md` but NOT verified** — the container was not built or run here, so deployed container isolation and hard resource limits remain unverified. No in-process parsing of untrusted bytes in the app. | INFORMATIONAL | Positive (code); isolation unverified (deployment) | Verify the container profile and resource limits in a staging deployment before treating the parser as resource-isolated. |

## 2. OAuth / token handling

**What is implemented (verified by code inspection and unit tests):**

- **PKCE (S256)** on both Google and Microsoft authorization URLs; state
  compared with `timingSafeEqual`; OAuth state cookie cleared on callback.
- **Token storage is sealed** with **AES-256-GCM**, **context-bound**
  (`google-token:<user>:<kind>` / `microsoft-token:<user>:<hash>`), with an
  authentication tag and AAD. Encryption key validated (32 bytes, base64).
- **Refresh is lease-fenced** via `claim_integration_refresh` /
  `finish_integration_refresh` RPCs (single-flight), preventing concurrent
  refresh races.
- **Scopes are narrow and read-only** (`gmail.metadata`,
  `calendar.events.readonly`; `Mail.ReadBasic`, `Calendars.ReadBasic`);
  offline access required and asserted; **scopes are not broadened**.
- **Responses are bounded** (1 MB cap) and zod-validated.

### Findings

| ID | Finding | Severity | Status | Remediation |
| --- | --- | --- | --- | --- |
| OAuth-1 | **OAuth is not configured** (`GOOGLE_OAUTH_*`, `MICROSOFT_OAUTH_*`, `INTEGRATION_ENCRYPTION_KEY` absent), so no live OAuth test was possible. Code and unit tests are correct. | MEDIUM (readiness) | Open (environmental) | Configure OAuth clients in staging with restricted scopes and run a live connect test. |
| OAuth-2 | Token lifecycle and refresh handling are well designed (sealed, context-bound, lease-fenced). | INFORMATIONAL | Positive | None. |

## 3. Secret handling and logging

**What is implemented (verified by code inspection):**

- **No secrets in source.** All credentials come from environment variables;
  `.env.example` documents required names without values. **No `.env` is
  present** in this environment.
- **Server-only boundaries:** `adminClient`, AI service, billing, integration
  crypto, and token stores import `'server-only'`, preventing client exposure.
- **AI keys/models never reach the client**; the AI gateway is server-only.
- **No secret values are logged.** The malware scanner explicitly does not log
  CV contents or signatures; AI error messages do not echo provider response
  bodies (provider-controlled, may contain user data).
- **Bounded logging:** only `console.error` for non-sensitive operational
  notices (e.g., usage-recording failures, lease-recovery notes).
- **Readiness page** is gated by `INTEGRATION_ADMIN_USER_IDS`.

### Findings

| ID | Finding | Severity | Status | Remediation |
| --- | --- | --- | --- | --- |
| Secrets-1 | No secrets are hard-coded and server-only boundaries are enforced; secret-bearing modules cannot be imported into client bundles. | INFORMATIONAL | Positive | None. |
| Secrets-2 | **Operational monitoring/alerting and structured (PII-aware) logging are not present** — only `console.error`. Detection of integration failures depends on manual checks. | MEDIUM | Open (readiness, from Mission008) | Add structured logging + alerting as part of M014 (out of scope for Mission013). |

## 4. Cross-cutting

- **Migration discrepancy** (40 vs 50) remains **open** and is a separate
  database-governance gate. Mission013 did **not** modify, reconcile, or apply
  any migration, and did **not** touch the hosted database. See
  `BLOCKERS-AND-REQUIREMENTS.md`.
- **No CRITICAL or HIGH finding was introduced or left unaddressed by
  Mission013.** The highest residual severities are MEDIUM and are
  environment/readiness or defense-in-depth items requiring hosted configuration
  or separate authorization.

**Mission013 made no code changes, so it introduced no new security findings.**
