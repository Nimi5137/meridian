# Meridian — Public Launch Readiness Programme

**Owner:** Meridian product/engineering  
**Created:** 14 December 2026  
**Target environment:** staging first; production isolated  
**Product promise:** Find better opportunities and move with less friction.

This roadmap is the delivery contract for turning the current codebase into a reliable public SaaS. It is intentionally outcome- and acceptance-criteria-driven. Dates are planning estimates, not promises; phases advance only when their exit criteria pass.

---

## 1. Product definition and launch boundaries

Meridian is an AI career agent for working people. It learns a candidate's professional context, discovers relevant opportunities, explains evidence-based fit, prepares tailored application materials and helps the candidate move forward with less friction.

It is **not** positioned primarily as a CV builder, job board, application tracker, profile manager or AI writing tool. The profile/knowledge base is the agent's trusted context layer.

### Public v1 promise

A user can:
1. Create an account and understand the product, privacy model and subscription.
2. Build or import a professional profile, review every extracted fact and correct it.
3. Tell Meridian what they want next and refine those preferences conversationally.
4. See available jobs that are genuinely sourced and recently checked.
5. Understand why a job is recommended, what evidence supports the match and what remains unknown or missing.
6. Ask Meridian about a role and receive grounded, useful guidance.
7. Generate a role-specific CV/cover letter/application answer from profile evidence.
8. Edit, review and explicitly approve material before using it.
9. Record the outcome of an externally submitted application and receive useful follow-up.
10. Export or delete their account and understand how their data is used.

### Deliberate v1 exclusions

- No autonomous submission to employer websites or email.
- No claims that Meridian monitors the entire global job market unless source coverage actually supports that claim.
- No automatic rewriting of profile facts without user review.
- No treating AI inference or user confirmation as independent verification.
- No fabricated job details, salary ranges, requirements, application deadlines or match scores.
- No billing or quota behaviour that silently fails open.

---

## 2. Current baseline

The audit and Phase 1 integrity work is on PR #37, branch `audit/meridian-full-audit-fixes-2026-12-14`, targeting `ui/magicpath-dashboard-integration`. Latest validation is GitHub Actions run **49388087416**: lint passed, **148 test files / 2,238 tests passed**, production build passed, TypeScript passed, high-severity dependency audit passed and the isolated CV parser container build passed.

The PR remains a draft and has not been merged or deployed. The additive migrations `20261214180000_meridian_integrity_hardening.sql`, `20261214190000_career_entry_provenance.sql`, `20261214200000_profile_field_provenance.sql`, `20261214210000_confirm_core_profile_fields.sql`, `20261214220000_confirm_structured_profile_sections.sql`, `20261214230000_accept_language_profile_proposal.sql` and `20261215000000_job_match_content_freshness.sql` have **not** been applied to any database. Staging application and end-to-end verification are still release gates.

Current product gaps:
- Career Agent profile proposals are still language-only; a general structured fact proposal/review pipeline is not built.
- CV extraction and review still cover only five scalar fields, not structured experience, education, qualifications and language facts.
- Profile provenance foundations are implemented in code and migrations but are not yet deployed or verified against staging.
- The opportunity feed still loads the full active inventory into application memory; database pagination and scalable ranking remain unfinished.
- Per-user matching is still mostly request-time work; there is no complete persistent proactive matching/notification loop.
- Actual source coverage depends on enabled adapters, board configuration, credentials and data-use approvals.
- Billing still needs complete plan-level entitlements and atomic spend reservations.
- No verified end-to-end public-user journey has been demonstrated on staging after these migrations.

---

## 3. Delivery principles

1. **Staging first.** All migrations, test data, provider calls and deployments must target staging. Production credentials and project remain untouched until an explicit release decision.
2. **One coherent product.** Features are judged by whether they improve the career-agent loop, not by whether another tool/page exists.
3. **Evidence before assertion.** Every profile fact and application claim has a source and confidence/provenance. Unknown is a valid state.
4. **Review before mutation.** AI can propose; the user confirms. Preserve current values and show conflicts.
5. **Fail closed on safety and money.** Missing permissions, unknown pricing, quota failures, scanner failures and invalid evidence must not silently proceed.
6. **Background work for shared computation.** Job ingestion/enrichment and matching updates belong in durable workers, not normal page rendering.
7. **Observable operations.** Every queue, provider, billing, notification and submission-adjacent workflow has logs, metrics, retries and alertable failures.
8. **Small vertical slices.** Each phase ends with a complete user-visible flow, tests and a staging smoke test.
9. **No invented coverage.** Only enabled, terms-compliant sources count as live inventory.
10. **Accessibility and internationalisation.** Public v1 must be keyboard-usable, mobile-usable and ready for the first supported language/market. Do not claim global localisation before currency, date, location and language behaviour is tested.

---

## 4. Phase roadmap

### Phase 0 — Stabilise the audit patch and establish release controls

**Goal:** make the hardening patch a safe, repeatable staging baseline.

Work:
- Review PR #37 and its migration line-by-line.
- Merge only after all checks pass and migration review is complete.
- Apply migration to staging only using the approved migration path.
- Verify RPC signatures, RLS/grants, quota reads, usage finalization, model pricing and conversation uniqueness.
- Run a smoke test for sign-in, profile load/save, AI task, CV import, document save/approval and application status transition.
- Verify Railway staging deploy points to the expected staging branch/commit and uses staging Supabase only.
- Record rollback procedure for app release and forward-fix procedure for additive database migrations.
- Add a release checklist and environment ownership matrix.

Acceptance:
- All CI checks green on the merge commit.
- Migration recorded as applied on staging and absent from production.
- Two test accounts cannot read or modify each other's profile, CV, documents, conversations or usage.
- Missing pricing, quota RPC errors and usage-finalization failures block AI output.
- Staging health checks and rollback instructions are documented.

### Phase 1 — Canonical candidate profile and provenance

**Goal:** one dependable source of candidate truth for matching and generation.

Work:
- Define a canonical typed profile domain model with sections: identity/contact, headline/summary, skills, roles, employment history, education, projects, volunteering, awards/publications, certifications, licences, languages, work authorisation, location/relocation, workplace/employment preferences, salary expectations and career goals.
- Define fact provenance: `manual`, `cv_import`, `conversation_proposal`, `external_source`, `inferred`; distinguish user-confirmed from independently verified.
- Store source metadata per fact/entry: source document/message, created/updated timestamps, extractor/model version, confidence, review state and optional evidence excerpt.
- Define deterministic conflict handling: never overwrite a reviewed fact silently; show old/new/source and let the user keep, replace or merge.
- Remove hard-coded `verified: true` mappings in matching. A candidate's confirmation means confirmed-by-user, not independently verified.
- Build one shared profile read/write service used by profile UI, CV import, Career Agent and matching. Preserve existing database APIs through a compatibility adapter while migrating.
- Add validation, normalisation and duplicate detection for skills, languages, employers, dates and qualifications.

Acceptance:
- Every profile fact used in eligibility/matching can be traced to its source and review state.
- Unreviewed AI extraction cannot satisfy a hard requirement as verified evidence.
- Concurrent edits cannot overwrite each other.
- Existing profiles migrate without data loss.
- Unit and migration tests cover all profile sections, provenance states, duplicates and conflicts.

### Phase 2 — Full CV import and structured Career Agent profile building

**Goal:** a candidate can build a high-quality profile without manually completing a long series of forms.

Work:
- Expand CV extraction to structured entries: multiple jobs, education, projects, certifications, licences, languages, skills, dates, locations and explicit achievements.
- Extract only explicit facts. Separate verbatim evidence excerpt from normalised field value.
- Use strict Zod schemas, per-field length/array limits and parser output limits.
- Add a review workspace grouped by section. Show source excerpt, proposed value, confidence, current value and conflict status.
- Allow selective acceptance, rejection, correction and merge. Do not replace whole sections when only one item is selected.
- Replace language-only Career Agent detector with structured profile proposals for all supported sections.
- Use structured output for proposed facts; keep conversational advice separate from proposals.
- Add confirmation actions that re-read current profile, validate the proposal and use versioned/transactional writes.
- Preserve rejected proposals as rejected, so they are not repeatedly suggested.
- Add import idempotency and document re-processing controls.

Acceptance:
- Representative CV test corpus: common text PDFs and DOCX files; malformed, scanned, oversized and malicious files fail safely.
- Every accepted fact is linked to its source document/excerpt and review state.
- User can correct a date or employer before acceptance.
- Re-import does not create duplicates or overwrite newer manual edits.
- Career Agent can propose multiple types of facts but never save without approval.
- Test precision/recall on a labelled synthetic/consented CV corpus; define acceptable error thresholds before beta.

### Phase 3 — Opportunity discovery, inventory quality and matching engine

**Goal:** deliver a trustworthy, current, explainable opportunity feed.

Work:
- Inventory all adapters and source registrations. Record source owner, terms/permission, refresh cadence, fields, coverage and failure mode.
- Enable only sources whose API/terms/commercial permissions are explicitly approved.
- Add source freshness and provenance to every job; deduplicate cross-source listings and preserve canonical employer/apply URL.
- Validate job status, expiry, location, employment type, salary currency/period, work authorisation and application method.
- Backfill central intelligence through workers, not user page views.
- [x] Move opportunity filters, sort, category counts and pagination to a database RPC; the application now fetches only the requested 12-card page and shared job intelligence for those IDs.
- [ ] Apply the pagination/match-integrity migration on isolated staging, validate RPC performance with realistic inventory volumes, RLS behaviour and the manual/proactive match write paths. This migration has not been applied.
- Persist user-job matches and explainability snapshots; version scoring rules and profile revision.
- Trigger incremental re-scoring when profile facts or job facts change.
- Separate hard eligibility gates from weighted preferences. Show satisfied, missing, uncertain and contradicted evidence.
- Calibrate score labels; avoid false precision. Add "not enough information" states.
- Add user controls for desired roles, location/radius, remote, seniority, salary, contract type, sponsorship and exclusions.
- Add monitoring for ingestion lag, duplicates, dead apply links, expired listings and provider errors.

Acceptance:
- A feed page only fetches the requested page and required card fields.
- Every recommended job has a source, last-checked timestamp, apply URL and explanation.
- A missing hard requirement cannot be presented as satisfied.
- Re-score job/profile changes in a bounded worker SLA.
- Source coverage dashboard reports active sources and inventory by country/role/date.
- Seeded tests cover duplicate listings, stale listings, missing salary, unknown work authorisation and contradictory profile evidence.

### Phase 4 — Agent loop, proactive discovery and notifications

**Goal:** Meridian works between user sessions and brings worthwhile opportunities to the candidate.

Work:
- Define durable per-user agent state: goals, preferences, last scan, profile version, notification settings and current shortlist.
- Schedule incremental matching after profile changes and job ingestion.
- Create a "new since last visit" shortlist with reasons and deduplication.
- Add daily/weekly digest preferences, quiet hours, timezone, channel consent and frequency caps.
- Build in-app notifications first; add email only after deliverability, unsubscribe and bounce handling are ready.
- Add retries, idempotency keys, dead-letter queue and delivery audit.
- Let users provide feedback ("interesting", "not relevant", "already applied", "wrong location") and use it to tune preferences without silently changing profile facts.
- Add "why am I seeing this?" and "why not this job?" explanations.
- Ensure notification actions lead to the relevant job and preserve user state.

Acceptance:
- A newly ingested matching job appears in a user's shortlist without requiring full catalogue rescans.
- Notifications are sent only with explicit consent and respect frequency/quiet-hour controls.
- Duplicate alerts are prevented.
- Users can unsubscribe and change cadence.
- Worker failures are observable and recoverable.

### Phase 5 — Application preparation and evidence integrity

**Goal:** generate genuinely useful role-specific applications without inventing candidate claims.

Work:
- Define a claim ledger for every factual assertion in generated CVs, cover letters and application answers.
- Map each claim to one or more accepted profile facts and their source.
- Validate experience, education, skills, dates, certifications, licences, languages, work authorisation, achievements and metrics.
- Reject unsupported or contradictory claims; never treat empty claim metadata as proof of safety.
- Add grounded application-question drafting, including "not known" and ask-user states.
- Generate role-specific CV variants and cover letters using selected job requirements and accepted candidate evidence.
- Add a side-by-side review/editor, change tracking and version history.
- Revalidate claims after every manual edit. If the user adds a factual statement, ask for evidence or an explicit attestation and clearly label what is not verified.
- Preserve original documents and export accessible PDF/DOCX.
- Add application package checklist and user approval record.
- Keep external submission manual in v1; record user-reported submission time/status and optional confirmation evidence.

Acceptance:
- No generated factual claim can be approved without evidence or a clear user-attested state.
- Manual edits are revalidated, not automatically assigned empty claims.
- The same job/profile inputs produce traceable document versions.
- User can compare and restore previous versions.
- No direct external application is sent in public v1.

### Phase 6 — Billing, quotas, privacy and security

**Goal:** safely accept paying customers and protect personal career data.

Work:
- Define pricing plans and explicit feature entitlements, usage limits and fair-use policy.
- Implement atomic spend reservation/finalization to prevent concurrent requests overshooting monthly caps.
- Separate customer-attributable usage from platform/worker/shared enrichment cost.
- Track per-user, per-task, provider, model, input/output tokens, estimated/actual cost and reservation state.
- Add budget alerts and kill switches by provider/task/tenant.
- Verify model pricing against provider price changes and alert on missing/stale records.
- Add Stripe checkout, portal, webhook signature verification, idempotency, subscription lifecycle and grace-period rules (if Stripe is the selected provider).
- Test RLS and storage object policies using multiple users and unauthorised sessions.
- Review CSRF, XSS, SSRF, upload parsing, prompt injection, secrets, rate limits, auth/session handling and abuse cases.
- Complete data export, deletion, retention, backups and restoration drills.
- Document subprocessors, AI provider data flows, consent and privacy policy; get qualified legal review before public sale.
- Add account deletion handling for storage, imported documents, generated docs, conversation history, analytics and connected services.

Acceptance:
- No quota/billing path fails open.
- Concurrent test load cannot exceed configured spend reservation limits.
- Subscription webhooks are idempotent and recoverable.
- Cross-tenant security tests pass.
- Export/deletion is verified end-to-end in staging and provider retention is documented.
- Public legal pages match actual behaviour and have been reviewed.

### Phase 7 — Product UX, onboarding, accessibility and support

**Goal:** make the product understandable and usable by people who are not involved in development.

Work:
- Rework navigation and dashboard around a clear Career Agent home: progress, next best actions, new matches and profile gaps.
- Onboard with a short conversation/import path; defer non-essential questions.
- Explain what Meridian knows, what it does not know and how to correct it.
- Create meaningful empty/loading/error/retry states for every critical journey.
- Ensure responsive mobile layouts, keyboard navigation, focus states, semantic labels, contrast and screen-reader status announcements.
- Add first-run sample data only when clearly labelled as demo.
- Add product analytics with consent and privacy-safe event design.
- Add help centre, contact/support path, feedback reporting and incident communication.
- Add account, billing, notification and privacy settings.
- Verify all user-facing copy avoids unsupported claims about job coverage, success rates or automation.

Acceptance:
- New user can complete onboarding and reach first relevant opportunity without help.
- Critical flows work on supported mobile and desktop sizes.
- Accessibility review finds no critical blockers.
- Users can contact support and report a bad match or inaccurate fact.
- Analytics can measure activation and value without collecting unnecessary sensitive text.

### Phase 8 — Operational readiness, beta and public launch

**Goal:** prove the product works for real users under controlled conditions.

Work:
- Establish separate staging/production Supabase, storage, provider keys, billing, email and monitoring.
- Verify backup schedule, restore drill, migration policy and incident rollback.
- Set SLOs for uptime, page latency, job freshness, matching lag, AI success, cost per active user and notification delivery.
- Add alerting for ingestion stopped, queue backlog, AI provider outage, quota errors, billing webhook failures, scanner unavailable and elevated 5xx.
- Run load tests for feed pagination, matching workers, CV extraction and AI generation.
- Run abuse/security tests and a privacy review.
- Recruit a small invited beta cohort across a defined set of roles/markets.
- Manually inspect match quality and application claims with consent.
- Collect feedback and prioritise reliability/quality issues before adding features.
- Conduct a go/no-go review with all release gates below.
- Gradually roll out production with feature flags, monitored cohorts and a rollback plan.

Acceptance:
- No open critical/high security issue.
- All release gates in section 6 are green.
- Beta users can complete the end-to-end journey and support can handle failures.
- Production monitoring, backups and incident ownership are active.
- Rollback has been rehearsed.
- Public claims and enabled job sources match verified coverage.

---

## 5. Suggested sequencing and time budget

Assuming one developer working around 2 focused hours per day, use this as a planning range, not a deadline promise:

| Workstream | Estimate |
|---|---:|
| Phase 0: staging baseline | 2–4 focused days |
| Phase 1: canonical profile/provenance | 5–8 days |
| Phase 2: CV + conversational profile agent | 7–12 days |
| Phase 3: discovery/matching/pagination | 8–14 days |
| Phase 4: proactive loop/notifications | 6–10 days |
| Phase 5: application integrity | 6–10 days |
| Phase 6: billing/privacy/security | 8–14 days |
| Phase 7: UX/accessibility/support | 6–10 days |
| Phase 8: beta, hardening, launch | 10–20 days |

Some tasks can overlap after their dependencies are stable. At two hours/day, public launch is more likely a multi-month programme than a few-week sprint. Do not trade safety or match quality for a calendar date.

Recommended order: Phase 0 → Phase 1 → Phase 2 → Phase 3 → Phase 5 → Phase 4 → Phase 6 → Phase 7 → Phase 8. Start a limited private beta only when the core profile, matching and application flows are trustworthy; expand scope only after measured feedback.

---

## 6. Public launch go/no-go checklist

A public launch is **NO-GO** if any critical item is unknown or failing.

### Product quality
- [ ] New user can create a profile from conversation or CV and review every proposed fact.
- [ ] Profile facts retain provenance and are not falsely labelled independently verified.
- [ ] Relevant opportunities appear with source, freshness, apply URL and evidence explanation.
- [ ] Feed uses database pagination and remains responsive at production-like inventory size.
- [ ] User can generate, edit, review and export a truthful application package.
- [ ] Application claims are validated after AI generation and manual edits.
- [ ] Manual external submission is clear and user-controlled.

### Security and privacy
- [ ] RLS/storage isolation tests pass for multiple users.
- [ ] Upload scanning/parser isolation works in deployed environment.
- [ ] Account export and deletion are verified end-to-end.
- [ ] Privacy policy, terms, consent and data-retention details match actual data flows.
- [ ] No critical/high security issue remains open.

### Billing and reliability
- [ ] Plan entitlements, subscription lifecycle and webhook idempotency are tested.
- [ ] Spend reservations are atomic and fail closed.
- [ ] Every enabled model has a current explicit price.
- [ ] Provider outage, scanner outage and worker failure degrade safely.
- [ ] Backups and restore drill are verified.
- [ ] Monitoring, alerting, support and incident response are operational.

### Operations and launch
- [ ] Production environment is isolated from staging.
- [ ] Source permissions and actual geographic/role coverage are documented.
- [ ] Load and mobile/accessibility testing are complete.
- [ ] Beta feedback has been triaged and critical issues fixed.
- [ ] Rollback and feature-flag procedures are rehearsed.
- [ ] Go/no-go owner explicitly signs off.

---

## 7. Metrics to prove value

Track these before public launch:
- Activation: percentage of signups who complete a useful profile.
- Time to first value: time from signup to first relevant, explainable job.
- Match quality: user-rated relevance, hide/not-relevant rate, and manual review sample.
- Profile quality: accepted/rejected extraction rate and correction rate by field.
- Application quality: unsupported-claim rate in audited document samples.
- Workflow conversion: job viewed → saved → application package prepared → user reports submitted.
- Freshness: source last-success time and age of active listings.
- Reliability: AI task success, quota errors, worker backlog, feed p95 latency, 5xx rate.
- Unit economics: AI cost per active user, cost per useful match, cost per application package, gross margin by plan.
- Trust: deletion/export completion, privacy requests, user-reported inaccuracies and support resolution time.

Do not optimise only for number of jobs or generated documents. Optimise for relevant opportunities and successful, user-approved progress.

---

## 8. Immediate execution queue

1. Review PR #37 and its full migration chain; then apply the migrations to **staging only** through the approved workflow and run the profile → matching → Career Agent → document-preparation smoke test.
2. Upgrade CV extraction/review from five scalar fields to structured career entries, education, languages, licences and certifications, with evidence snippets and per-item accept/reject/edit controls.
3. Extend the same proposal/review pipeline to Career Agent conversations so it can build a profile progressively, not only propose language levels.
4. Replace full-inventory in-memory feed loading with database pagination and scalable match ranking.
5. Build persistent, proactive per-user matching and notification preferences/delivery.
6. Finish claim-level document validation and grounded application Q&A.
7. Complete plan-level billing entitlements, atomic spend reservations, privacy/security and operational readiness.
8. Run an invited beta and public go/no-go only after staging evidence and release gates are green.

### Working agreement for future implementation

- Every change goes to a feature branch based on the latest staging branch.
- Do not edit production or production data.
- Before implementation, inspect the current code and tests; do not assume paths or schemas from old notes.
- Prefer small end-to-end slices over broad untested refactors.
- Add tests with each behavioural change.
- Run lint, tests, typecheck, build and relevant security/migration checks.
- Review CI output, not just the local diff.
- For database changes, inspect SQL, test it, apply to staging only and verify RLS/RPC behaviour.
- Update this roadmap with completed work, decisions and newly discovered blockers.
- Never mark a phase complete based only on code existing; require the acceptance criteria and staging evidence.


---

## 9. Execution log

### 14 December 2026
- [x] Created this public-launch readiness programme and acceptance gates.
- [x] Confirmed PR #37 CI run 49349568819 passed lint, tests, production build, type-check, high-severity dependency audit and CV parser container build.
- [ ] PR #37 review/merge decision remains open.
- [ ] Apply its additive migration to staging only and run the Phase 0 staging smoke test.
- [x] Began Phase 1 by adding `src/lib/profile/provenance.ts`, a shared vocabulary that separates source, review state and verification level.
- [x] Added regression tests proving AI-derived facts start pending/unverified and user acceptance does not imply independent verification.
- [x] Added additive career-entry provenance migration: source, review state, verification level, confidence and evidence are separate fields; legacy manual entries are explicitly user-confirmed, never independently verified.
- [x] Added a database guard so authenticated users cannot self-assign an external source or independent verification; user edits remain user-confirmed assertions.
- [x] Updated matching to exclude pending/rejected/unverified career entries and removed unconditional verified flags for experience, education and certification entries.
- [x] Added visible confirmation status to career entries in the profile UI.
- [x] Validate the latest provenance and match-freshness code through CI (see the latest validation checkpoint below).
- [x] Extend field-level provenance to all structured JSONB profile sections; expand the database field whitelist so languages, licences, certifications, work authorisation, preferences, salary expectations and career goals can be recorded.
- [x] Add version-guarded explicit confirmation for core and structured profile fields; preserve the original source while recording user acceptance.
- [x] Connect the current Career Agent language proposal to a dedicated `conversation_proposal` acceptance RPC; existing non-empty unreviewed language sections cannot be silently promoted.
- [ ] Apply the migration chain to staging only and test authenticated writes, provenance tampering, profile rendering and matching end-to-end.
- [x] Implement structured CV career-entry proposals for experience, education, projects, certifications, volunteering, awards and publications; quoted evidence must be present in isolated-parser text, and each entry is separately approved before storage. Legacy scalar-only imports remain reviewable.
- [ ] Extend CV extraction/review to structured languages and licences, beyond scalar skills and career-entry categories.
- [ ] Apply the new structured-import migration on isolated staging and run the profile-import/RLS/provenance smoke test; the migration has not been applied.


### Additional Phase 1 work — 14 December 2026
- [x] Added shared profile-field provenance filtering. Legacy/unknown or pending profile values are withheld from matching, Career Agent context and document evidence until accepted.
- [x] Matching now requires confirmed profile fields and candidate-confirmed career entries; it fails closed if provenance cannot be loaded.
- [x] Career Agent context and its profile-strength assessment use only candidate-confirmed career entries and profile sections.
- [x] Generated application documents receive only candidate-confirmed profile facts and career entries; document-approval evidence loading applies the same provenance checks.
- [x] Clarified eligibility wording so candidate-confirmed work history is not described as independently verified.
- [x] Added an explicit, version-guarded confirmation action for legacy core profile fields after the candidate reviews the displayed values.
- [x] Route Career Agent language proposals through a dedicated `conversation_proposal` provenance record; acceptance is user-confirmed but not independently verified.
- [x] Add regression coverage for profile confirmation, source-trigger behaviour, candidate-confirmed application-document evidence, and provenance-aware opportunity-feed scoring.
- [x] Make saved match snapshots freshness-aware against both profile version and current job listing version; stale scores/evidence are withheld in Career Agent and job detail views.
- [x] Add a generated listing snapshot hash fallback for sources without `last_verified_at`; even when timestamps exist, listing content hash equality is required.
- [ ] Apply the migrations to staging only and verify the complete profile → matching → Career Agent → document-preparation path.


### Structured profile completion — 14 December 2026
- [x] Integrated the existing structured profile editor into the main profile workspace so users can manage languages, licenses, certifications, work authorization, preferences, salary expectations and career goals.
- [x] Added provenance status labels for each structured profile section.
- [x] Added a version-guarded confirmation action for populated structured sections, separate from ordinary edits.
- [x] Prevented confirmation actions from running while the corresponding form has unsaved edits.
- [x] Invalid repeated language/license/certification data now returns an error instead of silently clearing the saved section.
- [x] Application-document generation now receives only candidate-confirmed profile fields and career entries; the document claim-evidence loader applies the same checks.


### Validation checkpoint — 14 December 2026
- [x] Latest CI run **49388087416**: lint passed.
- [x] Latest CI run **49388087416**: **148 test files / 2,238 tests passed**.
- [x] Latest CI run **49388087416**: production build passed.
- [x] Latest CI run **49388087416**: TypeScript check passed.
- [x] Latest CI run **49388087416**: high-severity dependency audit passed.
- [x] Latest CI run **49388087416**: isolated CV parser container build passed.
- [x] Static review caught and corrected a scalar-only `profile_field_sources.field` constraint that would have rejected structured-section provenance writes.
- [x] Explicit confirmation RPCs now preserve original `unknown`, `cv_import` or `conversation_proposal` source metadata while recording candidate acceptance; they no longer rewrite source to `manual`.
- [x] Saved match snapshots require profile version and generated listing snapshot equality; timestamp equality is additionally required when the source provides `last_verified_at`.
- [ ] PR #37 review/merge decision remains open; PR remains draft.
- [ ] Apply all additive migrations to staging only and run the RLS/RPC/profile/matching/application smoke suite. No database has been changed by this work.

## Atomic AI spend reservation work (15 Dec 2026)

A focused follow-up branch, `feature/atomic-ai-spend-reservations-2026-12-15`, adds a database-enforced spend reservation before each provider attempt. It uses the same `active_ai_models` pricing registry as the failover gateway, serializes per-user cap checks with an advisory transaction lock, counts active reservations in the monthly cap, bounds input/output token estimates, and retains failed-provider reservations for a short expiry window. The new server-only RPCs require the service role; the legacy authenticated completion path charges the full maximum reservation so caller-supplied zero-token values cannot release budget for free. Quota status reads the database-managed policy rather than an environment-only cap.

The migration passed a rollback-only staging SQL transaction covering reservation, successful settlement, failed-attempt retention, legacy zero-token forgery, and over-cap rejection. No migration or test data from that transaction was retained. CI and review are still required; this branch is not deployed.

## Proactive matching and launch gates (15 Dec 2026)

A focused follow-up branch adds a durable per-user matching cursor with lease-token fencing, bounded keyset pagination over active verified jobs, and a scheduled worker path. It reuses shared job-level intelligence and the deterministic eligibility engine against candidate-confirmed profile evidence; candidate profile data is not sent to an AI provider. Only complete, high-confidence qualified matches above the configured fit threshold produce an idempotent in-app match alert, and alerts respect the user's `match_alerts` preference. Partial preference updates now preserve the other saved choices.

The worker is disabled by default. Enabling requires `PROACTIVE_MATCHING_ENABLED=1`; live writes and notifications additionally require `PROACTIVE_MATCHING_DRY_RUN=0`. The default dry-run computes and reports potential matches without writing matches, notifying users or advancing cursors. Each scheduled pass is capped at 10 users and 100 jobs per user. The new migration passed a rollback-only staging SQL test for cursor claiming, keyset retrieval, lease fencing, opt-out enforcement and authenticated privilege denial. No migration or worker change has been deployed.

## Billing and public launch controls (15 Dec 2026)

A follow-up branch adds a two-key public launch gate. New account creation is closed unless both `PUBLIC_LAUNCH_ENABLED=1` and `PUBLIC_SIGNUPS_ENABLED=1` are explicitly set. The admin readiness page reports the launch switches without revealing secrets and blocks the go/no-go state if billing enforcement or Stripe configuration is missing, or if AI autopilot / unapproved external submission is enabled. Stripe becomes a required readiness dependency when the public launch master switch is on.

Paid AI access now requires a configured Stripe price, an active/trialing subscription, and a future `current_period_end`; missing or expired billing periods fail closed. Existing Stripe webhook idempotency, customer ownership checks, checkout reservations and user-scoped billing reads remain in place. Plan-specific feature quotas still require the final product pricing/entitlement matrix; no plan limits or prices were invented in this change.


## Signup boundary and operational release gates — 18 December 2026

### Signup enforcement

The Meridian signup server action checks the public launch switches, but that is not an authentication boundary: clients can call Supabase Auth directly, including OAuth account-creation flows. Public v1 therefore requires the Supabase **Before User Created** Auth Hook.

The application endpoint is:

`POST https://<staging-or-production-host>/api/auth/before-user-created`

Configure it in the Supabase Dashboard under **Authentication → Hooks → Before User Created** as an HTTP hook. Generate the hook signing secret in Supabase and store the exact same secret in the application secret store as `SUPABASE_BEFORE_USER_CREATED_HOOK_SECRET`. Never commit or paste the secret into issues or chat. The route verifies the Standard Webhooks signature, rejects stale or invalid signatures, streams and caps request bodies at Supabase's documented 20 KiB HTTP-hook limit, validates the required `metadata` and `user` event objects, and returns a Supabase-compatible error object when signup must be denied. It checks both public launch switches and all launch blockers. The same Auth hook covers direct email/password creation and OAuth-created accounts.

After configuring the hook, make a direct Supabase Auth signup attempt while public signups are closed and confirm that no user is created. Only after that negative test passes, set `SUPABASE_AUTH_SIGNUP_HOOK_VERIFIED=true` in the application environment. The flag is an operator attestation; it does not remotely inspect the Supabase Dashboard configuration.

### Public launch gate

The public signup gate now checks:
- Both public launch switches, with signups remaining closed by default.
- Presence of the required Supabase, Stripe, job-ingestion, CV-scanner and CV-parser configuration.
- At least one configured AI provider with a valid model name.
- AI billing enforcement and complete Stripe checkout/webhook configuration.
- The Supabase Before User Created hook secret and its explicit verification attestation.
- An explicit operational verification attestation covering staging end-to-end checks for Supabase Auth, AI provider usage, Stripe checkout/portal/webhooks, an approved job-source ingestion run, and clean/infected/unavailable CV scanning plus parser success/failure paths.
- Human approval boundaries: autopilot and unapproved external application submission must remain off; live proactive matching remains blocked until plan-level entitlements are enforced.

Set `PUBLIC_LAUNCH_OPERATIONAL_CHECKS_VERIFIED=true` only after each operational check above has passed on isolated staging and the evidence has been recorded. This is intentionally a manual release attestation, not a claim that checking environment-variable presence proves service health. Keep it false until that work is complete.

The admin readiness page displays the hook and operational attestation state. Missing required configuration or missing attestation keeps the public signup gate closed. Turning on the environment switches alone is not sufficient.

### Required manual staging setup

These steps require an authorized Supabase/Vercel operator and are not performed by code changes:
1. Deploy the application route to the isolated staging application.
2. Configure Supabase Auth → Hooks → Before User Created with the staging route URL and a newly generated signing secret.
3. Store the same hook secret in the staging application environment.
4. Test that direct Supabase Auth signup is rejected while public signups are closed; verify that no auth user was created.
5. Verify the complete staging integration checklist above before setting either verification attestation.
6. Keep production hook configuration and production launch switches untouched until a separately approved release.

References: [Supabase Before User Created Hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) and [Supabase Auth Hooks](https://supabase.com/docs/guides/auth/auth-hooks).


## Structured CV career-entry review — 18 December 2026

A focused implementation branch, `feature/structured-cv-entry-review-2026-12-18`, extends CV extraction from five scalar fields to bounded structured career-entry proposals for work experience, education, projects, certifications, volunteering, awards and publications. Each proposed entry carries a verbatim evidence excerpt. The server checks that excerpt against the text produced by the isolated parser and excludes entries whose quotation is absent. The review page shows the current profile context, extracted entry details and supporting quotation; the candidate can select individual scalar fields and individual career entries.

The new version-guarded `apply_profile_import_with_entries` RPC uses indices into the server-stored import payload rather than accepting candidate-submitted career-entry values. It inserts only owner-scoped entries, preserves existing duplicate facts, records `cv_import` provenance and the source excerpt, and labels acceptance as user-confirmed rather than independently verified. Scalar selections and structured entries use one transaction. Regression coverage includes evidence filtering, date/length bounds, legacy scalar-only import compatibility, selection validation and an isolated rollback-only SQL staging test for ownership, version conflicts and provenance.

This is code-level implementation only. The migration is not applied to staging or production, and no live CVs or provider calls were used. The remaining Phase 2 work includes structured language and licence extraction/review, broader corpus precision/recall evaluation, and staging validation.


## Database-paginated opportunity feed — 18 December 2026

A dedicated code branch, `feature/db-paginated-opportunity-feed-2026-12-18`, replaces the opportunities page's full-inventory application-memory load and per-job in-request scoring with an authenticated PostgreSQL RPC. PostgreSQL applies the existing filters, fit/date sort, saved/applied/eligibility category precedence and all seven category counts in one call, then returns only the requested page. The application hydrates the selected job cards and shared central job intelligence for those IDs only.

The same additive migration closes a match-integrity gap: authenticated users can no longer insert/update their own `job_matches` rows or manufacture fit assessments. Existing rows default to `legacy_unverified`; only server-side matching paths tag new rows as `server`. A fit score is exposed only when the assessment still matches the candidate profile revision, listing snapshot hash, source verification timestamp and current central job-analysis content hash. Runtime Zod validation rejects malformed or stale score payloads. The same strict freshness helper is used by both the Career Agent workspace and its conversation context, so those surfaces cannot present a legacy or unverified score that the opportunity feed would hide. Manual matching writes through the server-only client; the scheduled worker uses its service-role client. Saved and applied states remain distinct, and the feed explicitly labels source verification status.

Regression coverage checks SQL permissions and freshness invariants, pagination, category counts/precedence, malformed assessment rejection, the page's bounded data access and opportunity lifecycle labels. This remains code-level work: the new SQL migration is **not applied to staging or production**, the full RPC has not yet been exercised against a live Supabase project, and realistic-volume query plans/performance remain to be verified.


## Central requirement coverage gate — 18 December 2026

A follow-up hardening branch, `fix/central-fit-coverage-gate-2026-12-18`, closes a consistency gap across the personalized opportunity feed, Job Detail and Career Agent surfaces. A personal score is now considered valid only when the shared central analysis contains at least one extracted requirement, its extraction confidence is at least 0.85, and the stored assessment metadata matches the current central analysis hash, requirement count and confidence. The runtime validator rejects an empty requirement result, insufficient central coverage, missing metadata and result sets containing fewer requirement assessments than the shared extraction. Extra deterministic candidate constraints (for example work authorisation) remain permitted.

The database feed uses explicit `CASE` guards before JSON array lengths and numeric conversions, and checks that the current job-enrichment requirement count and confidence exactly match the server-stored personal assessment metadata. The shared runtime validator applies the same threshold to the Career Agent, Job Detail and feed application code. Regression tests cover empty requirements, inadequate confidence, mismatched source metadata and incomplete requirement evidence.

Code only. No hosted database changes or migrations have been applied. The original opportunity-feed migration remains pending isolated-staging execution and live RPC/RLS/performance verification.


## Notification preference controls — 19 December 2026

A code-only implementation on `feature/notification-preferences-controls-2026-12-19` adds a per-user notification-preference section to Settings. It saves the complete preference set through the authenticated session client, so unchecked checkboxes are persisted as disabled. Accounts without a preference row now default to no email categories enabled; this prevents an implicit email opt-in. The proactive in-app match alert continues to respect the explicit match-alert choice, while other in-app notices retain their existing event policy. Optional SMTP configuration is documented in `.env.example`, and the Mission013 blocker document now reflects that a Nodemailer sender already exists.

This does **not** close M011 or the C3 launch gate. No staging email delivery has been verified, no scheduling/digest cadence or quiet hours/timezone controls are implemented, and delivery/bounce/complaint handling is not operationally verified. Email remains disabled unless an individual user explicitly enables a category, and no real email has been sent as part of this code change. The staging runbook now requires preference persistence, opt-out, missing-preference suppression, deduplication and controlled-inbox delivery checks.


## SMTP launch readiness gate — 19 December 2026

The admin readiness centre now reports SMTP email configuration without displaying credentials. A configured host and sender are required when the public-launch master switch is enabled; an explicitly supplied port must be a valid TCP port, and optional SMTP username/password credentials must be paired. Sender values containing CR/LF are rejected. The readiness result deliberately remains `configured; unverified`: no network connection or email is attempted by the readiness page. The sender also rejects malformed host/from/port settings and partial credentials at runtime, applies finite connection/greeting/socket timeouts, requires TLS 1.2 or newer, and closes its per-message transport after both successful and failed sends. These settings are covered by mocked-transport tests only. Public launch remains blocked until SMTP is configured and the controlled-inbox, consent and delivery checks in the M013 runbook are completed and attested.


## Proactive notification delivery hardening — 19 December 2026

The proactive matcher resolves delivery addresses only from Supabase Auth and only when `email_confirmed_at` is present; candidate-entered profile email is never used. A missing notification-preference row does not qualify as consent for proactive match alerts. The service-role worker persists notification rows through its server-side persistence path, preserving the existing unique `(user_id, dedup_key)` idempotency boundary. The notifier attempts email only after a new notification row is confirmed, so repeated event delivery cannot send a second email. Tests cover confirmed/unconfirmed/malformed email lookup, explicit consent, duplicate-key suppression, service-role persistence and failed persistence.

This is code-only verification. No staging inbox was used and no email was sent. SMTP delivery remains best-effort: because there is no durable email outbox/delivery-state schema, a transient SMTP failure is not automatically retried. That retry/observability gap remains a launch blocker and requires a separately approved database change before treating email as production-grade.


## In-app Activity center — 19 December 2026

A signed-in Activity page now lists the latest 50 notification records, identifies each event category, displays read/unread state, and allows one or all of the signed-in user's unread items to be marked as read. The page explicitly filters reads by the authenticated user ID; individual and bulk mutations also include that owner ID in their update filters, in addition to the database's RLS policy. The desktop and mobile workspace navigation both include Activity. Unit tests cover the mutation filters, malformed IDs and database failures.

This remains code-only evidence. The two-user browser acceptance check in the M013 runbook has not been performed on staging. It does not resolve missing scheduler activation, durable email outbox/retry, live SMTP delivery, quiet hours/timezone or bounce/complaint handling.


## Application document claim integrity — 19 December 2026

Document claim validation now fails closed: malformed or over-limit claim payloads raise a validation error rather than being silently replaced by an empty claim set. Generation redirects with a retryable error and does not persist the document if structured profile evidence cannot be validated. The claim normalizer preserves punctuation (so C++ and C# remain distinct) while normalizing Unicode accents and whitespace. Confirmed career entries now load start/end dates; claimed experience years are checked against the computed date-backed duration, with a small rounding tolerance. Only exact ISO calendar dates returned by the database are accepted; impossible dates such as February 31, leap-day errors, timestamps and locale-formatted values cannot substantiate a duration assertion.

Regression tests cover malformed claims, punctuation collisions, accent normalization, overclaimed or undated experience, date calculations and the generation action's fail-closed behavior.

This check validates structured claims against profile evidence; it does not semantically extract and verify every factual sentence in the generated CV or cover letter. Candidate review remains mandatory, and real document-generation/browser acceptance is still required in staging.
