# Mission008 — Feature Matrix

Statuses: **COMPLETE** (implemented + verified end to end) · **PARTIAL**
(implemented, incomplete/unreliable) · **MOCKED** (mock/demo behavior) ·
**MISSING** (not implemented) · **BLOCKED** (external dependency/credential) ·
**REGRESSION** (broken).

> Verification note: "verified end to end" requires a live, authenticated run
> against real services. **No live end-to-end run was possible in this audit
> environment** (the sandbox cannot reach Supabase/AI/ATS/Stripe over HTTPS), so
> no capability is marked COMPLETE on live evidence. Code existence is verified
> by reading; behavior is verified only where the test suite exercises it.

## A. Account and onboarding

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Registration | PARTIAL | `src/app/signup/page.tsx`, Supabase Auth | Email/password flow present; never live-tested; SMTP unverified |
| Login / logout | PARTIAL | `src/app/login/page.tsx`, `src/lib/auth.ts` | Present; live unverified |
| Email verification | BLOCKED | Supabase Auth email confirm | Requires production SMTP + redirect allowlist; unverified |
| Password reset | BLOCKED | `src/app/forgot/page.tsx` | Supabase recovery; email delivery unverified |
| Session management | PARTIAL | `src/lib/supabase/server.ts`, `src/middleware.ts` | SSR cookie refresh present; not live-tested |
| Account security | PARTIAL | `auth-credentials.ts`, delete guards | Password length rules; MFA detected in deletion; no visible auth rate-limit in app |
| User onboarding | PARTIAL | `src/components/OnboardingSteps.tsx`, `src/lib/onboarding.ts` | Derived suggestions from saved records; not a guided flow |
| Profile completion | PARTIAL | `src/app/profile/ProfileForm.tsx` | Form present; no completeness scoring |
| First-use experience | PARTIAL | `src/app/dashboard/page.tsx` | Empty/hero states present |
| Error & empty states | PARTIAL | all pages | Present per-page; not comprehensively tested |

## B. Professional profile and knowledge base

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| CV/PDF/DOCX import | PARTIAL | `src/app/actions.ts` (`uploadOriginal`), `original_cvs` | 4 MiB limit; requires ClamAV socket (not deployed) → upload disabled without it |
| Text extraction | PARTIAL | `src/lib/cv/extract-text.ts`, `isolated-parser.ts` | Text-based PDF/DOCX only; scanned/OCR unsupported; parser service not deployed |
| AI profile extraction | PARTIAL | `src/app/profile/import-actions.ts` | AI-based; stores reviewable suggestion; unverified live |
| Profile review & correction | PARTIAL | `reviewProfileImport`, `/profile/import/[id]` | Version-guarded apply; present |
| Work experience | COMPLETE* | `career_entries` (kind) | Present + tests; *code-level only |
| Education | COMPLETE* | `career_entries` (kind) | Present |
| Skills | COMPLETE* | `profiles.skills` | Free-text comma list; present |
| Languages & proficiency | MISSING | — | No structured language/proficiency field |
| Licenses & certifications | PARTIAL | `career_entries` (kind=certification) | Exists as free entries; no structured credential/proficiency model |
| Preferences & desired roles | PARTIAL | `profiles.desired_roles`, `work_preferences` | Free text; present |
| Location & remote-work preferences | PARTIAL | `profiles.location`, `work_preferences` | Present; not structured/enriched |
| Career goals | PARTIAL | `profiles.desired_roles` | Limited; no dedicated goals model |
| Profile completeness | MISSING | — | No completeness score/guidance engine |
| Conversational editing | MISSING | — | No chat/conversational profile editing |
| Persistence & retrieval | COMPLETE* | `profiles`, `profile_field_sources` | Version-guarded saves + source labels |
| Data ownership & privacy | PARTIAL | RLS, user-scoped queries | Owner-scoped; export/deletion partial |

## C. Job discovery infrastructure

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Global job-source coverage | PARTIAL | `src/lib/jobs/connectors.ts` | Only 5 ATS boards; no Indeed/LinkedIn/career pages/geo coverage |
| Company career pages | MISSING | — | No crawler for company career pages |
| Crawlers & scheduled crawling | PARTIAL | `scripts/ingestion-worker.ts` | Worker exists; **no scheduler deployed**; GitHub Actions workflow disabled |
| Job ingestion | PARTIAL | `runIngestion`, `commit_ingestion_batch` | Bounded, lease-fenced; never run live |
| Deduplication | PARTIAL | `${board}:${id}` namespace | Within-board only; **no cross-source dedup** |
| Data normalization | PARTIAL | `connectors.ts` | Normalized fields present |
| Posting dates & freshness | PARTIAL | `published_at`, `last_verified_at` | Present; no freshness enforcement |
| Expired jobs | MISSING | — | No automatic expiration |
| Salary extraction | MISSING | — | Not implemented |
| Location & workplace type | PARTIAL | `jobs.location` | Location only; no workplace-type taxonomy |
| Employment type | MISSING | — | Not extracted |
| Language requirements | MISSING | — | Not extracted |
| Qualifications & skills | PARTIAL | From `description` text | Not structured |
| Job description completeness | PARTIAL | `connectors.ts` | **SmartRecruiters descriptions empty** (no per-job detail fetch) |
| Source attribution | COMPLETE* | `jobs.source`, `source_id` | Present |
| Error handling & retry | PARTIAL | worker lease/finish RPCs | Bounded retries; no live test |
| Rate limits & crawling restrictions | PARTIAL | connector limits | **No distributed rate limiting** |
| Scalability & operating cost | BLOCKED | — | No load testing; cost model unmeasured |

**Verdict:** the system **cannot** currently discover opportunities worldwide; it
displays a limited imported dataset from five boards with no continuous
scheduler deployed.

## D. Job evaluation and matching

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Deterministic qualification engine | COMPLETE* | `src/lib/jobs/match.ts` (SHA256 `f2c038d0…`, unchanged) | Accepted; heavily tested (330 regression tests) |
| Mission007 integration | COMPLETE* | `match-result.ts`, `match-actions.ts`, `[id]/page.tsx` | 47 integration tests pass |
| Candidate evidence mapping | COMPLETE* | `buildCandidateEvidence` | Real profile/entries → evidence |
| Requirement extraction & coverage | COMPLETE* | `extractRequirements`, `detectCoverage` | Coverage audit for unassessed statements |
| Qualification status accuracy | COMPLETE* | `assessRequirement` | 4 statuses; adversarial tests |
| Matching score & meaning | COMPLETE* | `applyEvidenceSufficiencyGuard` | 0–100 fit estimate, capped; not a probability |
| Preference matching | PARTIAL | AI prompt fields | Preferences sent to AI; **no deterministic preference scoring** |
| Location & language compatibility | PARTIAL | candidate evidence | Location in evidence; language not modeled |
| Seniority & experience compatibility | PARTIAL | engine years handling | Engine handles years; no seniority model |
| AI commentary | COMPLETE* | `aiCommentary` (non-authoritative) | Separated from deterministic |
| AI failure fallback | COMPLETE* | `DETERMINISTIC_ONLY_ANALYSIS` | Failure-tolerant |
| Explanation quality | PARTIAL | `deterministicSummary` + AI | Deterministic summary authoritative; AI unverified |
| Ranking & prioritization | MISSING | — | **No ranked feed**; jobs sorted by date |
| False positives / negatives | PARTIAL | engine tests | Engine-tested; live unverified |
| Performance at scale | BLOCKED | — | No load testing |

**Explicit verification:** `match.ts` SHA256 =
`f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5` — **unchanged**.
AI cannot override deterministic status: the engine is the sole authority; AI
output is stored separately (`aiCommentary`, `nonAuthoritative`) and the score is
capped by the deterministic guard. **No regression found.**

## E. Career Agent experience

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Continuous opportunity discovery | MISSING | — | Worker needs external scheduler; no continuous agent |
| Personalized opportunity feed | PARTIAL | `/jobs` recent-matches | Recent analyses only; **no ranked personalized feed** |
| Opportunity ranking | MISSING | — | Not implemented |
| New-opportunity notifications | MISSING | — | No notification system |
| Agent status & activity | MISSING | — | No agent activity model/UI |
| Background processing | PARTIAL | ingestion worker only | No agent background loop |
| Scheduling | MISSING | — | No in-app scheduler; external required |
| Progress updates | MISSING | — | None |
| Conversational interaction | MISSING | — | None |
| User feedback & preference learning | MISSING | — | None |
| Recovery after failures | PARTIAL | ingestion leases, deletion leases | Lease-fenced; no agent-level recovery |
| Manual initiation required | PARTIAL | entire UX | **Every useful action is user-initiated** |

**Verdict:** Meridian is **not** currently a proactive agent. It is a manual
career workspace. The delta to the intended product is the entire agent layer.

## F. Application preparation

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| CV tailoring | COMPLETE* | `generateDocument` (kind=cv) | Present; AI, unverified live |
| Cover-letter generation | COMPLETE* | `generateDocument` (kind=cover_letter) | Present |
| Application-question answers | COMPLETE* | `QuestionManager`, `reusable_answers` | Present + confirmation flow |
| Supporting documents | COMPLETE* | `application_documents` | Text/DOCX/PDF |
| Role-specific customization | PARTIAL | profile + listing → AI | Uses profile+listing; not deterministic |
| Document quality | PARTIAL | AI output | Unverified; disclaimer-heavy |
| Truthfulness & evidence grounding | PARTIAL | disclaimers only | No grounding enforcement |
| ATS compatibility | PARTIAL | text/docx/pdf | No ATS-specific validation |
| Document previews | COMPLETE* | `/documents/[id]`, print page | Present |
| Manual editing | COMPLETE* | `saveDocumentVersion` | Version history present |
| Version management | COMPLETE* | `application_documents` history | Present |
| Missing-information handling | PARTIAL | profile guards | Present but limited |
| AI failure handling | COMPLETE* | error redirects | Present |

## G. Application submission

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Employer application forms | MISSING | — | **Not implemented** |
| Email applications | MISSING | — | No email sending |
| Browser-based application workflows | MISSING | — | No automation |
| User approval | COMPLETE* | `approvePreparation` | Approval tied to doc IDs + question version |
| Submission verification | MISSING | — | Only **self-reported** evidence note |
| Duplicate prevention | PARTIAL | manual_submissions guard | `already_recorded` guard; no cross-system dedup |
| Error recovery | PARTIAL | workflow redirects | Present |
| Application records | COMPLETE* | `manual_submissions` | Present |
| Submission status | PARTIAL | `applications.status` | User-maintained; `applied` self-reported |
| Audit trails | COMPLETE* | `application_events` | Present |
| Restrictions & permissions | COMPLETE* | owner-scoped RPCs | Present |

**Verdict:** there is **no submission**. Preparation and a manual hand-off to the
employer listing are the only steps. Nothing is submitted automatically or
verified independently.

## H. Application tracking and communication

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Application history | COMPLETE* | `/applications` | Present + pagination |
| Status changes | COMPLETE* | `updateApplication` | User-maintained |
| Interview stages | COMPLETE* | `interviews`, `/applications/[id]/Interviews.tsx` | Present |
| Email integration | PARTIAL | Google/Microsoft read-only | Metadata only; never live-tested |
| Notifications | MISSING | — | None |
| Reminders | MISSING | — | None |
| Follow-ups | MISSING | — | None |
| User-facing activity history | COMPLETE* | `application_events` | Present |
| Accurate reporting of agent actions | PARTIAL | self-reported statuses | No agent actions to report |

## I. Subscriptions and monetization

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Subscription plans | PARTIAL | `billing/config.ts` (3 tiers via env) | Configured via env; unverified |
| Stripe integration | PARTIAL | `billing/actions.ts`, webhook | Implemented; **never tested against real Stripe** |
| Checkout | PARTIAL | `startCheckout` + reservation | Present; unverified |
| Webhooks | PARTIAL | `/api/stripe/webhook` | Signature-verified; unverified |
| Entitlements | PARTIAL | `hasPaidAiEntitlement` | Active/trialing only |
| Subscription state | PARTIAL | `billing_subscriptions` | Present |
| Trial handling | PARTIAL | entitlement includes `trialing` | Partial |
| Cancellations | PARTIAL | billing portal | Portal-driven; unverified |
| Failed payments | PARTIAL | webhook `subscription.deleted` | Partial |
| Refund handling | MISSING | — | Not implemented |
| Billing portal | PARTIAL | `openPortal` | Present; unverified |
| Usage limits | PARTIAL | hourly AI counter RPC | Present; not billing-grade |
| Server-side enforcement | PARTIAL | `BILLING_ENFORCE_AI` | Fail-closed when enabled; unverified |

**No real payment was made or tested.** All Stripe code is unverified and not
approved for live charging.

## J. Settings and user control

| Capability | Status | Location | Evidence / gaps |
| --- | --- | --- | --- |
| Profile settings | COMPLETE* | `/profile` | Present |
| Career preferences | PARTIAL | `/profile` fields | Present |
| Notification preferences | MISSING | — | No notification system |
| Privacy controls | PARTIAL | export/delete | Partial; no granular privacy controls |
| Data export | PARTIAL | `/account/export` | Bounded JSON; not a transactional snapshot; files separate |
| Data deletion | PARTIAL | `/account/delete` | **Disabled by default**, staging-only, unverified |
| Account management | PARTIAL | `/account/*` | Partial |
| Agent permissions | MISSING | — | No agent exists |
| Application approval settings | MISSING | — | Fixed approval flow |
| Future autopilot controls | MISSING | — | None |

## Cross-cutting summary

- **Strongest areas:** deterministic matching engine (D) and application
  preparation (F) — well-tested, coherent, deterministic.
- **Weakest areas:** the proactive agent layer (E), submission (G),
  communication (H), and global discovery (C) — largely missing.
- **Everything external is unverified live**, which blocks any honest
  "COMPLETE" end-to-end claim regardless of code presence.
