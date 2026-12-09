# Mission008 — User Journeys

Each journey traces the actual code path. Broken connections, missing steps,
mock implementations and manual workarounds are called out. No journey was
exercised against live services in this environment.

## Journey 1 — New user

**Expected:** Register → verify email → log in → onboarding → import CV →
review profile → save profile.

**Actual paths:**
- Register: `/signup/page.tsx` → Supabase Auth (email/password).
- Verify email: Supabase email confirmation → `/auth/callback`. **Requires
  production SMTP + redirect allowlist — unverified (BLOCKED).**
- Log in: `/login/page.tsx` → `requireUser()` (`src/lib/auth.ts`).
- Onboarding: `/dashboard` → `OnboardingSteps` derived from saved records
  (`src/lib/onboarding.ts`). **Guided, not conversational.**
- Import CV: `/profile` → `uploadOriginal` (4 MiB, requires ClamAV socket) →
  `extractProfile` (requires parser socket + AI) → `/profile/import/[id]`
  review → `reviewProfileImport` (version-guarded apply).
- Save profile: `ProfileForm` → version-guarded save.

**Breaks / gaps:**
- Email verification and password recovery depend on email delivery that has
  **never been verified** — the journey stalls at "verify email" without SMTP.
- CV upload/extraction are **disabled without the ClamAV + parser services**,
  which are **not deployed** — the "import CV" step fails closed.
- No profile-completeness guidance; the user can "save" an empty profile.
- No live end-to-end test of this journey exists.

## Journey 2 — Discover opportunities

**Expected:** Profile → job discovery → ingestion → enrichment → matching →
ranked personalized feed → job detail.

**Actual paths:**
- Discovery: `/jobs` lists `jobs` (active) with text search, source filter,
  sort, pagination (`src/lib/jobs/search.ts`).
- Ingestion: `scripts/ingestion-worker.ts` → `runIngestion` → board connectors
  → `commit_ingestion_batch`. **Requires an external scheduler; none deployed.**
- Enrichment: **minimal** — no salary, employment type, language, cross-source
  dedup, or freshness enrichment.
- Matching: user opens a job → `/jobs/[id]` → `analyzeMatch` (Mission007).
- Ranked personalized feed: **missing**. `/jobs` shows a "recent matches"
  section (most recent analyses) — **not ranked or personalized**.

**Breaks / gaps:**
- **No data in the database** unless an operator registers boards and runs the
  worker. The feed is empty by default.
- **No scheduler deployed** → discovery is not continuous.
- **No ranking** → the "ranked personalized feed" does not exist.
- SmartRecruiters listings have **empty descriptions**.

## Journey 3 — Evaluate a role

**Expected:** Open role → inspect requirements → deterministic qualification
assessment → understand fit and gaps → decide.

**Actual paths:** `/jobs/[id]` → `analyzeMatch` →
`buildCandidateEvidence` + engine → `buildMatchResult` → deterministic score,
per-requirement status badges, coverage audit, deterministic summary, AI
commentary. `match-actions.ts`, `match-result.ts`, `[id]/page.tsx`.

**Breaks / gaps:**
- This is the **strongest journey** — deterministic, evidence-based,
  well-tested (47 integration tests + 330 engine tests).
- Gaps are analytic, not functional: no preference-weighted ranking, no
  seniority model, no language compatibility, and AI commentary is unverified.
- **No regression found**; engine SHA256 unchanged.

## Journey 4 — Prepare an application

**Expected:** Select opportunity → tailor CV → generate cover letter → answer
questions → edit documents → review final package.

**Actual paths:** `/applications/[id]` (application studio) →
`generateDocument` (cv/cover_letter) → `saveDocumentVersion` (version history)
→ `QuestionManager` (answers + reusable answers + confirmation) →
`/documents/[id]` preview + DOCX/PDF export + print.

**Breaks / gaps:**
- Preparation works at the code level and is reasonably complete (text/DOCX/PDF,
  versioning, approval binding).
- Document quality and ATS compatibility are **unverified**; truthfulness
  depends on user review (disclaimers only, no grounding enforcement).
- No role-specific tailoring beyond profile + listing → AI.

## Journey 5 — Submit an application

**Expected:** Review → approve → submission attempt → verify result → persist
application record → communicate outcome.

**Actual paths:**
- Review/approve: `approvePreparation` (binds CV + cover + question version).
- Submission: **manual hand-off** — the UI links to the employer's original
  listing (`job.listing_url`) and instructs the user to apply there.
- Record: `confirmManualSubmission` → `record_manual_application` (self-reported
  evidence note).
- Verify: **none** — the submission is self-reported, not independently
  verified.
- Communicate outcome: **none** — no email/notification.

**Breaks / gaps:**
- **There is no submission step.** Employer forms, email and browser-based
  application workflows are **not implemented**.
- The "submission attempt → verify result" connection is **broken/absent**.
- Application status (`applied`) is **self-reported**, not verified.
- No real application was submitted (and none should be).

## Journey 6 — Ongoing agent

**Expected:** Agent discovers new roles → evaluates them → prepares relevant
opportunities → notifies user → receives feedback → adapts.

**Actual paths:** **No such loop exists.**

**Breaks / gaps:**
- Continuous discovery requires an external scheduler (not deployed).
- No agent evaluation loop, no preparation automation, **no notifications**,
  **no feedback capture**, **no preference learning**, **no agent activity
  model**.
- The product requires the user to manually initiate every useful action.
- This journey is **entirely missing** — it is the core gap between the current
  implementation and the intended proactive agent.

## Journey 7 — Paying customer

**Expected:** Select plan → checkout → payment confirmation → entitlement
activation → subscription management → cancellation.

**Actual paths:** `/billing` → `startCheckout` (Stripe checkout session +
reservation) → Stripe success/cancel URLs → webhook
(`/api/stripe/webhook`) → `record_billing_subscription` → entitlement
(`hasPaidAiEntitlement`) → portal (`openPortal`) for management/cancellation.

**Breaks / gaps:**
- The code path is complete and reasonably robust (reservation, idempotency
  keys, webhook signature verification, event deduplication).
- **Never tested against a real Stripe account** — checkout, webhook,
  entitlement activation and cancellation are all **unverified**.
- **Refund handling is not implemented.**
- `BILLING_ENFORCE_AI` fail-closed behavior unverified.
- **No payment was made or tested.**

## Journey summary

| Journey | Status |
| --- | --- |
| 1 New user | PARTIAL — blocked on SMTP + CV services |
| 2 Discover opportunities | PARTIAL — no data, no scheduler, no ranking |
| 3 Evaluate a role | COMPLETE* (code-level) — strongest journey |
| 4 Prepare an application | COMPLETE*/PARTIAL — unverified quality |
| 5 Submit an application | MISSING — manual hand-off only |
| 6 Ongoing agent | MISSING — no agent loop |
| 7 Paying customer | PARTIAL — unverified Stripe |

`*` = code-level verified; not verified end to end against live services.
