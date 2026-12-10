# Mission008 — Security & Privacy Audit

Scope: static inspection of source, configuration and migrations. **No hosted
database, secret, or external service was accessed or modified. No secret values
are reproduced here.** Severity: CRITICAL / HIGH / MEDIUM / LOW.

## Positive findings (verified strengths)

1. **Server-side credential boundary.** AI keys, Stripe keys and the Supabase
   service-role key are read server-side only; `server-only` imports guard AI,
   admin and integration modules. `adminClient()` is the only service-role path.
2. **RLS enabled on all 29 public tables**; user-owned records scoped by
   `user_id`; direct user mutations revoked on profile/application/import/match
   tables; dangerous privileges revoked.
3. **Fail-closed AI and upload gates.** AI failure yields a deterministic
   result; an unavailable malware scanner disables upload/extraction; malformed
   board imports fail the whole import.
4. **Data minimization (Mission007).** The matching AI prompt excludes full
   name, email, timestamps and identifiers (verified by test).
5. **Bounded inputs** everywhere: 4 MiB file cap, 2 MiB provider response cap,
   token caps, row caps, grapheme/page caps in PDF generation.
6. **OAuth hardening.** PKCE (S256), one-use hashed state bound to user +
   browser, encrypted tokens, refresh leases.
7. **Stripe webhook signature verification** and event deduplication.
8. **No obvious secret exposure** in the routes/actions inspected; the admin
   readiness page reports missing variable *names* without values.

## Findings

### S1 — CV upload gate is bypassable via direct Storage API — HIGH
**Evidence:** `CV_SECURITY.md`, README ("direct Storage API access bypasses the
upload gate"). The upload action (`uploadOriginal`) enforces size/type and the
ClamAV scan, but the underlying Supabase Storage bucket accepts writes through
its API independently of the app gate.
**Impact:** A user (or anyone with storage write access) can store arbitrary
files without the malware scan, defeating the upload security boundary.
**Remediation:** Enforce the scan and type/size checks server-side at the storage
layer (e.g. a database trigger / RLS-enforced insert path or a storage
webhook), not only in the app action. Independently review the quarantine
boundary before accepting public uploads.

### S2 — CV parser/scanner services not deployed or security-validated — HIGH
**Evidence:** `src/lib/cv/malware-scan.ts`, `src/lib/cv/isolated-parser.ts`,
`services/cv-parser/Dockerfile`; README ("Neither service has been deployed or
security-validated").
**Impact:** Upload/extraction are disabled without these services, so the CV
feature cannot ship; if deployed without validation, the parser isolation and
scanner trust are unproven.
**Remediation:** Deploy and adversarially validate the parser isolation and
scanner; confirm the daemon/signatures/isolation are operator-managed and
reviewed.

### S3 — Existing CV downloads are not scanned — MEDIUM
**Evidence:** README ("existing downloads are not scanned").
**Impact:** Files already stored (or re-downloaded) bypass the scan.
**Remediation:** Scan on a trusted boundary for all downloads/extractions, or
document and accept the residual risk with compensating controls.

### S4 — Migration baseline discrepancy — HIGH (governance)
**Evidence:** Current workspace = 40 migrations (digest `f7395af0…`); historical
approved baseline = 50 migrations (digest `666b7a52…`).
**Impact:** The hosted database's applied history may not match the approved
baseline; unknown/lost migrations could indicate unreviewed schema changes or a
partial history.
**Remediation:** Reconcile the applied migration list against the approved
baseline with the database owner; do not modify migrations in this audit.

### S5 — AI usage observations are not billing-grade and are directly callable — MEDIUM
**Evidence:** `src/lib/ai/usage.ts`, `ai_usage_observations`; README. A
signed-in user can call the observation RPCs directly; token data can be missing;
recordings can fail/stay pending.
**Impact:** Usage cannot be trusted as a billing meter; potential for spoofed or
incomplete usage records.
**Remediation:** Treat as observational only; do not bill from it; add
server-enforced integrity and reconciliation if it must back billing.

### S6 — No application-level rate limiting — MEDIUM
**Evidence:** Only the AI hourly counter (`begin_ai_usage`) exists; no auth,
checkout, upload, or general API rate limiting in the app.
**Impact:** Brute-force, enumeration, checkout-abuse and upload-abuse are
possible up to Supabase/provider limits.
**Remediation:** Add rate limiting at the edge/app for auth, checkout, upload
and sensitive actions.

### S7 — `npm audit` critical transitive vulnerability — MEDIUM
**Evidence:** `npm audit --audit-level=high` → `cross-spawn` 7.0.0–7.0.6
(Windows command/argument injection).
**Impact:** Transitive dev dependency; Windows-specific injection. Not fixed
(out of audit scope).
**Remediation:** Apply `npm audit fix` in a controlled dependency-update change
and re-audit.

### S8 — Google/Microsoft OAuth never live-tested; disconnect does not revoke provider access — MEDIUM
**Evidence:** `src/lib/integrations/*`, README ("Disconnect removes stored
credentials but does not revoke provider authorization… never exercised with a
real account").
**Impact:** Token/scope handling unverified; revoked-access semantics unclear;
restricted-scope/consent reviews may be required.
**Remediation:** Live staging + privacy/security review; document the manual
provider-side revocation step; confirm scope minimality.

### S9 — No structured logging / monitoring / incident response — MEDIUM
**Evidence:** Only `console.error` on a few failure paths; admin readiness page
is read-only; README ("no security incident response system").
**Impact:** No detection, alerting, or forensic trail for abuse or failures.
**Remediation:** Add structured, PII-aware logging, monitoring/alerting, and an
incident-response runbook before launch.

### S10 — Account deletion is disabled but incomplete — LOW (safe default)
**Evidence:** `ACCOUNT_DELETION_ENABLED=false` default; `deleteAccount`;
README (staging-only, not live-tested; requires support/retention policy).
**Impact:** Deletion not available to users; when enabled, live storage/auth/
backup/retention cleanup unverified.
**Remediation:** Keep disabled until independent security/privacy review and
disposable-user staging tests pass.

### S11 — Privacy controls and data-subject handling are partial — MEDIUM
**Evidence:** `/account/export` (bounded JSON, files separate, not a
transactional snapshot); deletion disabled. No granular privacy controls,
notification preferences, or retention policy.
**Impact:** Privacy obligations (access, erasure, retention) are only partially
addressed.
**Remediation:** Define and implement a privacy/retention policy and a
complete export/erasure workflow; obtain legal/privacy review.

### S12 — AI provider data processing terms unverified — MEDIUM
**Evidence:** AI gateway sends profile data to the configured provider;
README lists provider retention/privacy as an owner checklist item.
**Impact:** Cross-border/retention compliance with each provider is unverified.
**Remediation:** Confirm each provider's data-processing terms and region;
document disclosures; consider data-residency constraints for a global launch.

### S13 — Accessibility is effectively untested — LOW
**Evidence:** One test (`tests/shell-accessibility.test.tsx`).
**Impact:** Accessibility risk for users with disabilities; legal/compliance
exposure in some jurisdictions.
**Remediation:** Add accessibility testing and remediation.

## Secrets handling

- No secret values were read, logged, or reproduced in this audit.
- `.env.example` is a template; `.env*` is git-ignored.
- The service-role key must be treated as a deployment secret (README).

## Summary

| Severity | Count |
| --- | --- |
| CRITICAL | 0 |
| HIGH | 3 (S1, S2, S4) |
| MEDIUM | 7 (S3, S5, S6, S7, S8, S9, S11, S12) |
| LOW | 2 (S10, S13) |

Note: security findings are separate from the functional launch blockers in
`LAUNCH-GAP-REGISTER.md` (which counts functional/operational gaps).

---

## Verified staging update — 2026-12-10

This addendum supersedes historical statements above where they conflict. The original findings remain the audit history; this section records what has since been verified.

- **S1 — Direct Storage API bypass:** **resolved for new uploads**. The authenticated insert policy on `storage.objects` for `career-documents` was removed, and the server action now writes through the server-only service-role client only after a clean malware-scan verdict. A rollback-only live staging test confirmed authenticated direct inserts are denied. The scanner/parser services are still not deployed; uploads therefore fail closed until those services are configured. The staging bucket is empty, so no existing files require rescanning.
- **S2 — Scanner/parser deployment:** still open. Local protocol tests exist, but hosted scanner/parser services and adversarial runtime validation are not complete.
- **S4 — Migration baseline:** resolved for the isolated staging project. 64/64 canonical migrations are recorded on `wtvjlrjjwpzfcttkrizu`; production was not modified.
- **S5 — AI usage observations:** remains observational, not billing-grade. The 22 authenticated-callable SECURITY DEFINER functions reviewed for the current staging database all reference `auth.uid()`, use an explicit empty `search_path`, and are not executable by `anon`. This is not a substitute for ongoing RPC-specific review.
- **S6 — General application rate limiting:** still open beyond the per-user AI request limit. The live staging SQL test confirmed the configured ten-request hourly limit.
- **S7 — npm dependency vulnerability:** resolved. `cross-spawn` and `minimatch` were updated; the latest main CI `npm audit --audit-level=high` passed with zero vulnerabilities.
- **S8 — OAuth:** still not live-tested.
- **S9 — Logging/monitoring:** structured logging schema/RPC exists, but operational monitoring, alerting and incident-response exercise remain open.
- **S10/S11 — Account deletion/privacy:** deletion remains disabled pending live tests, retention policy and legal/privacy review.
- **S12 — Provider data processing:** still requires review for whichever AI/OAuth providers are enabled.
- **S13 — Accessibility:** still needs broader automated and manual review.

### Live staging security verification

- 48/48 public tables have RLS enabled.
- No public SECURITY DEFINER function is executable by `anon`.
- All 22 authenticated-callable SECURITY DEFINER functions have an `auth.uid()` reference and explicit empty `search_path`.
- The other 35 SECURITY DEFINER functions are service-role-only or trigger-only.
- Rollback-only live tests passed for profile and agent-conversation isolation, application event triggers, duplicate application rejection, AI request limits, and Storage owner-prefix policies.
- Supabase reported zero critical security findings. The 22 authenticated SECURITY DEFINER linter warnings remain as generic review items, not confirmed vulnerabilities.

**Current security posture:** no critical Supabase security finding was reported, and the tested staging boundaries passed. CV malware-scan enforcement, hosted scanner/parser deployment, general API rate limiting, legal/privacy work and live third-party verification remain launch blockers.
