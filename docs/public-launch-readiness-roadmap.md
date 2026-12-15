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

The Phase 1 integrity hardening and profile-provenance work is on [PR #37](https://github.com/Nimi5137/meridian/pull/37), branch `audit/meridian-full-audit-fixes-2026-12-14`, targeting `ui/magicpath-dashboard-integration`. Its recorded CI validation passed lint, 149 test files / 2,242 tests, production build, TypeScript, high-severity dependency audit and the isolated CV parser container build. PR #37 remains draft and unmerged.

### Database status — staging only

All seven additive PR #37 migrations were applied to the Meridian Staging Supabase project on 15 December 2026 using [guarded workflow run #24](https://github.com/Nimi5137/meridian/actions/runs/49640636802). The workflow validated the staging project reference, applied the seven pending migrations and checked migration history; a direct staging migration-history query confirmed all seven versions. The target was staging project `wtvjlrjjwpzfcttkrizu`.

No production database was touched. This database migration does **not** mean the PR #37 application code has been deployed: the Railway `meridian-web` and `meridian-ai-worker` services are still running the existing `ui/magicpath-dashboard-integration` branch. Both latest deployments remain successful, and no Railway deployment was triggered by the migration or subsequent model-configuration work.

The next Phase 0 gate is a reviewed staging application deployment of the PR #37 code, followed by authenticated end-to-end checks for RLS/RPCs, profile edits and provenance, matching freshness, Career Agent context and document preparation. That application release has not yet been performed.

### AI provider and evaluation status

[PR #38](https://github.com/Nimi5137/meridian/pull/38) remains draft and unmerged. It adds the OpenAI-compatible inference boundary, Qwen4/Qwen3 adapters, model-specific request controls and configurable task-level failover. Groq remains the first tier for current staging tests. Both Railway staging services now have the model-routing and Qwen retrieval configuration prepared, while `AI_QWEN_ENABLED=false` prevents Qwen text, embedding and reranker calls until DeepInfra is funded and explicitly enabled.

A live synthetic staging attempt confirmed that DeepInfra returned HTTP 402 for the Qwen text, embedding and reranker requests because the account had no positive inference balance. Groq completed most CV/job extraction cases but hit provider rate limits on two cases. The benchmark was therefore not a valid Qwen-versus-Groq comparison. The PR #38 evaluation runner has been updated to default to Groq, require Meridian's strict extraction schemas, retry bounded transient/rate-limit failures, and fail the run when schema/factual acceptance checks do not pass. Its latest CI run is still in progress at the time of this update.

### Current product gaps

- Career Agent profile proposals are still language-only; a general structured fact proposal/review pipeline is not built.
- CV extraction and review still cover only five scalar fields, not structured experience, education, qualifications and language facts.
- Profile provenance foundations are in the PR #37 branch and the additive schema changes are applied to staging, but the corresponding application code is not yet deployed and end-to-end verified there.
- The opportunity feed still loads the full active inventory into application memory; database pagination and scalable ranking remain unfinished.
- Per-user matching is still mostly request-time work; there is no complete persistent proactive matching/notification loop.
- Actual source coverage depends on enabled adapters, board configuration, credentials and data-use approvals.
- Billing still needs complete plan-level entitlements and atomic spend reservations.
- No verified end-to-end public-user journey has been demonstrated on staging using the PR #37 application code after the migrations.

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
- Move opportunity filters, sort and pagination to indexed database queries; never load the whole active catalogue to render a page.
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
- [ ] Expand CV import from five scalar fields to structured career facts and per-item review.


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
- [x] Applied all seven PR #37 additive migrations to Meridian Staging only via guarded workflow run [#24](https://github.com/Nimi5137/meridian/actions/runs/49640636802); direct migration-history verification confirms versions `20261214180000` through `20261215000000` are recorded. Production was not touched.
- [ ] Deploy the reviewed PR #37 application code to Railway staging; the web and worker services still run `ui/magicpath-dashboard-integration`. Then run authenticated two-user RLS/RPC, profile provenance, matching freshness, Career Agent and document-preparation smoke tests.
- [ ] Apply PR #38's Qwen pricing seed through the guarded staging migration workflow. Staging currently has no Qwen rows in `ai_model_configs`; Qwen stays disabled. DeepInfra returned HTTP 402 in the earlier synthetic test because the account had no positive inference balance.
- [x] Prepared Groq-first / Qwen-secondary model-routing variables on both Railway staging services with deploys skipped; `AI_QWEN_ENABLED=false` remains set.
- [x] PR #38 evaluation runner now defaults to Groq, uses strict production extraction schemas, bounded transient/rate-limit retries, factual/schema scoring and fails the run on provider or quality failures.
- [ ] PR #38 CI must be green on its current head. Run `49647246149` passed lint, all tests and production build but failed typecheck due the test env parameter type; corrected with commit `0a3c5f79ae7c1e71b035c622b3546ff747807a33`, whose CI result is not yet verified.
- [x] Statically reviewed all seven PR #37 migration files. The conversation deduplication re-parents messages to the oldest conversation before deleting duplicate conversation rows; the remaining changes are additive columns, constraints, indexes, guards and versioned RPCs. This is code review, not a substitute for the authenticated staging smoke suite.
- [x] Verified production migration history does not contain any of the seven PR #37 versions.
- [x] Supabase staging issue scan reports no critical findings. Warning-level findings remain: leaked-password protection is disabled, and 27 public-schema `SECURITY DEFINER` functions are executable by `authenticated`. These need function-by-function review; one checked worker-only function (`resolve_ingestion_dead_letter`) is already not executable by `authenticated`. Do not blanket-revoke or treat the warning count as 27 confirmed vulnerabilities.
- [ ] Enable leaked-password protection after an owner-reviewed Auth configuration change. Complete the remaining `SECURITY DEFINER` function-by-function review and record intended callers/authorization predicates.
- [ ] PR #37 review/merge decision remains open; both PRs remain draft.
