# Meridian engineering audit — 14 December 2026

## Scope and method

Independently reviewed repository `Nimi5137/meridian` at staging branch `ui/magicpath-dashboard-integration`, base commit `adb96a032762b3098a6375018ecc3c528f027d4a`. Traced Next.js pages/server actions, the AI task runner/provider adapters, profile and document evidence services, matching/ingestion, Supabase migrations and CI workflows. Compared every principal claim with the Grok report, which inspected the same commit using static analysis and did not execute tests or access live infrastructure.

This is a repository/code audit—not a penetration test, database certification or production-readiness assessment. No production service or database was accessed. Fixes are isolated on branch `audit/meridian-full-audit-fixes-2026-12-14`; the migration is not applied to any database.

## Executive assessment

The codebase has a meaningful foundation: authenticated ownership checks and RLS, a durable ingestion queue with lease-fenced processing, deterministic eligibility states that preserve uncertainty, fail-closed CV scanning, versioned application materials and a manual user-controlled submission flow.

Meridian is not yet a complete proactive career agent. Its features are connected, but the career loop is not continuous: the Career Agent cannot build most structured profile facts from conversation; CV import extracts only five top-level strings; matching is mostly computed during page requests; no durable per-user re-ranking and opportunity digest loop is demonstrated; and source coverage depends on credentials, legal approval and configured boards. A narrow, supervised beta is more defensible than a broad public launch.

Grok's maturity score of 36/100 is a subjective estimate, not a measured engineering metric. Its central conclusion—that Meridian still behaves more like several connected tools than a coherent career agent—is supported by this review. Some findings need qualification and several important implementation defects were independently identified.

## Grok comparison

| Grok finding | Independent result | Conclusion |
|---|---|---|
| Career Agent only proposes language updates | Confirmed | Deterministic CEFR detector and language review card only; no general structured profile proposal. |
| Prompt sanitizer damages genuine text | Confirmed | Common phrases and whitespace are rewritten, risking real CV/profile facts. |
| Conversation loses long turns | Confirmed | Last 10 messages are each truncated to 1,200 characters. |
| CV import is shallow | Confirmed | Extraction schema covers name, headline, location, summary and skills only. |
| Application document claim checks incomplete | Confirmed | Experience/education are not checked; manual versions store empty claims. |
| Opportunity feed memory-heavy | Confirmed | Loads all active jobs in batches, then filters, scores and paginates in process memory. |
| Feed triggers job extraction | Confirmed | One or two shared job-extraction calls could run during ordinary page rendering. |
| Job source coverage is narrow | Partially confirmed | Adapter infrastructure is broader; actual coverage relies on keys, commercial/legal flags and board registrations. |
| Profile data has overlapping representations | Confirmed | Scalar fields, JSON sections, normalized tables and career entries coexist; provenance is incomplete. |
| AI spend can fail open / unknown model can cost zero | Confirmed | User quota RPC was only granted to service_role; errors became zero spend; unknown model price defaulted to zero. |
| Mission 15 is a parallel implementation | Partially confirmed | Not the active worker path; Mission 12/legacy paths are used. Keep Mission 15 frozen until a separate review. |
| Application status can bypass state machine | Confirmed | One action directly updated the row instead of invoking a guarded transition. |
| Application Q&A is not AI-drafted | Confirmed | User answers are stored/reused; grounded claim-checked drafting is absent. |
| Submission remains manual | Confirmed, appropriate | Good safety boundary for beta; no autonomous employer submission. |
| Homepage/nav presents separate tools | Partially confirmed | Product framing is fragmented; full UX research still needed. |
| Conversation creation can race | Confirmed | No unique per-user conversation constraint; append used read-then-insert. |
| Prompt-injection handling unsafe | Confirmed | Phrase rewriting is not a robust boundary; closing delimiters need escaping. |
| Shared job extraction runs from request paths | Confirmed | Feed page called admin-backed extraction; explicit matching also needs platform-cost policy. |
| CV scanner readiness env mismatch | Not reproduced | Scanner and example use host/port variables consistently; deployed scanner still needs a live health test. |
| Career-entry verification overstated | Confirmed with nuance | Matching maps career entries to `verified: true`, but current entries are user-entered, not independently verified. |
| Notifications/digests incomplete | Partially confirmed | In-app notifications exist; scheduled email delivery/digests not demonstrated. |
| Billing has no real tier entitlements | Confirmed | When enabled, AI access is essentially a single active-subscription gate; example env leaves enforcement disabled. |
| Docs have drifted | Confirmed | README was only a title; stale operational notes exist. |
| Tests focus more on domains than live workflows | Partially confirmed | Broad unit/integration suite and CI exist, but no real provider + deployed staging end-to-end flow was verified. |
| GDPR deletion/export not runtime proven | Not verifiable statically | Code exists; operational behaviour and provider-side retention/deletion were not tested. |

## Additional findings from the independent audit

1. **Normalized evidence schema mismatch.** Application evidence asked for `profile_licenses.license_name` and `profile_languages.code`; migration columns are `name` and `language`. This could quietly empty evidence and undermine claim review.
2. **Quota bypass was incomplete.** `skipSpendCapCheck` still performed the RPC, only skipping the final exceeded check.
3. **CV import bypassed the unified task runner.** It used the low-level tracked adapter and did not perform the same monthly spend check as Career Agent/document generation.
4. **Status and notes were not changed atomically via the state machine.** Direct UPDATE could skip guarded transition edges.
5. **Malformed document claims could be treated as empty claims.** Approval must reject invalid claim metadata rather than defaulting to no assertions.
6. **AI pricing had two sources of truth.** App estimates used a hard-coded list while DB records use `ai_model_configs`; unrecognised models were treated as free.
7. **Request-time job extraction mixed platform work with browsing latency/cost.** A scheduled worker already exists; page rendering should remain read-only.

9. **Usage finalization could fail open after a provider response.** The tracked adapter logged a failed `finish_ai_usage` write but still returned the AI result. The application could then use an output whose cost had not entered the ledger.

8. **Spend cap is still a preflight check, not an atomic budget reservation.** Concurrent AI requests can all pass just below a cap and collectively overshoot. This remains a required follow-up for a strict hard cap.

## Fixes prepared on the audit branch

- **Fail closed on quota errors.** An unreadable or malformed spend ledger now blocks generation instead of returning zero. The additive SQL migration grants the authenticated user access to their own spend total and denies cross-user reads.
- **Require explicit AI model pricing.** Failover loads the active database pricing row for the exact provider/model before making each call, validates provider/model identity, and no longer silently prices unknown models at zero.
- **Fail closed on usage finalization.** The tracked adapter now withholds a provider result if the successful usage record cannot be finalized; the regression test asserts this boundary.
- **Fix quota bypass semantics.** `skipSpendCapCheck` now skips the preflight query itself.
- **Preserve user text in prompts.** Replaced destructive phrase/whitespace sanitization with source-preserving untrusted-data framing and escaped delimiter characters. This is defence in depth, not a guarantee against prompt injection.
- **Retain more conversation context.** Career Agent history is bounded to six turns and 4,000 characters per turn, retaining both the start and end of longer messages.
- **Unify CV extraction AI controls.** CV import now uses the shared task runner and wraps parser text as untrusted data.
- **Repair document evidence.** Correct licence/language column reads; add experience/education comparisons; reject malformed claim JSON; require a factual-accuracy attestation for manually edited versions.
- **Protect application status transitions.** Add a row-locked transactional RPC that checks the existing transition predicate and updates notes/status together.
- **Make conversation append race-safe.** Migration deduplicates legacy conversation rows, moves their messages to the canonical conversation, adds a per-user unique index and changes append to an upsert.
- **Remove AI from normal feed rendering.** Page browse no longer starts shared job extraction; the scheduled ingestion worker owns the shared evaluation.
- **Update regression coverage.** Tests cover prompt preservation and escaping, quota fail-closed behaviour, CV gateway routing, evidence claims and migration presence.

### Migration handling

New additive migration: `20261214180000_meridian_integrity_hardening.sql`. It is in the audit branch and **has not been applied** to staging or production. It needs review and staging-only application through the approved migration workflow, followed by checks of RPC grants, RLS behaviour, active pricing rows and conversation deduplication. Do not apply it to production as part of this audit.

## Remaining high-priority work (not included in this patch)

### Product and profile foundation
- Replace the language-only proposal detector with structured profile proposals for summary, skills, roles, employment, education, experience, languages, licences, certifications and work authorization. Show confidence, source, conflicts and review before any save.
- Expand CV import from five scalar fields to structured career history and qualification extraction. Preserve the existing review-before-apply model; never silently overwrite profile facts.
- Choose one canonical profile domain model. Distinguish user-entered, CV-imported, inferred and independently verified facts. Remove hard-coded verification assumptions from matching.
- Add grounded application-question drafting, using the same evidence/claim checks as documents.

### Matching and opportunity discovery
- Replace full-catalogue in-memory loading with indexed server-side filtering and pagination; avoid fetching full descriptions for every card.
- Persist user-job matches and re-score when candidate profile or job facts change. The feed should reflect an agent process rather than re-scanning the whole catalogue on each request.
- Add opt-in new-opportunity notifications/digests with retry and delivery monitoring.
- Backfill older listings with missing central intelligence. After this patch the feed is read-only, so old unevaluated jobs may remain unscored until the worker backfills them.

### AI cost, billing and operational safety
- Add atomic spend reservations/database-side budget ledger so concurrent tasks cannot overshoot. Track worker/platform AI spend separately from customer usage.
- Audit every call site: explicit match analysis and worker-side central extraction still need a clear platform-cost and usage-accounting policy.
- Replace the single AI access boolean with real plan entitlements, request caps and feature-level permissions. Review `BILLING_ENFORCE_AI` and provider credentials before beta.
- Verify every configured provider/model has an active price row; test provider failover with real staging credentials and monitor cost variance.
- Test malware scanner readiness and parser isolation against deployed containers.

### Productisation and launch
- Unify navigation and messaging around the career-agent outcome; the knowledge base should support the agent, not appear to be the main product.
- Complete onboarding, empty states and explanations for missing/uncertain evidence.
- Run end-to-end account export/deletion and retention checks, including connected providers and storage.
- Establish support, incident, logging, privacy/consent and beta-feedback procedures.
- Run an invited staging beta with real profiles and manually inspect false-positive/false-negative matches before public launch.

## Validation status

Code and regression tests have been updated on the audit branch, but this report does not claim that CI has passed until GitHub Actions reports success. The migration is unapplied; no staging deployment, live provider test, live database test or production change has been performed. A green CI run is necessary but does not replace post-migration staging smoke tests.

## Recommendation

Do not treat Meridian as a public-ready autonomous career agent yet. Keep the first beta constrained to reviewed profile facts, currently available job inventory, deterministic fit with explicit unknowns, reviewed/attested application drafts, and manual external submission. Prioritise the canonical profile/evidence model and persistent agent-driven opportunity loop before broadening source coverage or adding automated submission.
