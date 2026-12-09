# Mission008 — System Inventory

**Repository root:** `/home/user/meridian`
**Branch:** `arena/260b01b3-meridian` @ `99017ee9ac2119e3680400809bf65040892c68ff`
**Git tracking:** only `README.md` is tracked; **1,066 untracked files** exist
(the repository has historically contained substantial untracked work — filesystem
inventory is the source of truth, not `git status`/`git diff`).

## 1. Stack and runtime

- **Framework:** Next.js 15.2.4 (App Router), React 19, TypeScript 5.8 (strict).
- **Runtime:** Node.js 22 (`.nvmrc` = `22`; `engines` = `^22.13.0 || ^24 || >=26`).
- **Package manager:** npm (`package-lock.json`, `npm ci`).
- **Database/Auth/Storage:** Supabase (`@supabase/supabase-js` 2.49,
  `@supabase/ssr` 0.6).
- **AI:** custom HTTP gateway over Groq / OpenAI / Anthropic / Google Gemini.
- **Billing:** Stripe 23 (checkout, webhooks, billing portal).
- **Documents:** `pdf-lib`, `pdfjs-dist`, `docx`, `yauzl` (DOCX), `saxes` (XML).
- **Validation:** zod 4.
- **Tests:** vitest 5.1 (no browser E2E / Playwright / Cypress / Testing Library
  user-interaction infrastructure present).
- **Scripts:** `npm run dev|build|start|typecheck|test|lint`, plus
  `import-jobs`, `worker:once`, `add-board`, `reconcile-deletion` (tsx).

## 2. Repository layout

```
/home/user/meridian
├── src/
│   ├── app/            # Next.js App Router pages, routes, server actions
│   ├── components/     # Shell, AuthForm, Logo, OnboardingSteps
│   ├── lib/            # domain + infra logic (auth, ai, billing, cv, jobs, ...)
│   ├── assets/fonts/   # Noto Sans (Latin/Greek/Cyrillic) for PDF export
│   └── middleware.ts   # Supabase SSR cookie refresh middleware
├── scripts/            # ingestion worker, board add, import, deletion reconcile
├── services/cv-parser/ # Dockerfile for the isolated CV parser service
├── supabase/migrations/# 40 SQL migrations (see §6)
├── tests/              # 53 vitest files (incl. SQL rollback checks)
├── docs/               # mission06/07 docs + this audit
├── checkpoints/        # mission06/07 evidence + recovery archive
├── review-package/, recovery-06zc/, mission06-review-archive.zip
└── .github/workflows/  # checks.yml, job-ingestion.yml
```

## 3. Routes (from `next build` — real output)

Static (`○`) and dynamic (`ƒ`) pages/routes built successfully:

| Route | Type | Purpose |
| --- | --- | --- |
| `/` | ○ | Landing page |
| `/_not-found` | ○ | 404 |
| `/login`, `/signup`, `/forgot`, `/auth/callback` | ƒ | Authentication |
| `/dashboard` | ƒ | Workspace overview + onboarding steps |
| `/profile`, `/profile/entries/[id]`, `/profile/import/[id]` | ƒ | Profile, career entries, CV import review |
| `/jobs`, `/jobs/[id]` | ƒ | Job discovery + match analysis (Mission007) |
| `/applications`, `/applications/[id]`, `/applications/[id]/interview-prep` | ƒ | Application studio + interview prep |
| `/documents/[id]`, `/documents/[id]/docx`, `/documents/[id]/pdf`, `/documents/[id]/print` | ƒ | Document download/export |
| `/cv/[id]` | ƒ | Original CV signed download |
| `/billing` | ƒ | Subscription/plans/portal |
| `/settings`, `/settings/integrations`, `/settings/integrations/[kind]` | ƒ | Settings + Google/Microsoft connections |
| `/account/export` | ƒ | JSON data export |
| `/account/ai-usage` | ƒ | AI usage observations |
| `/account/delete` | ƒ | Account deletion (disabled by default) |
| `/admin/readiness` | ƒ | Admin config/health page (allowlisted) |
| `/api/stripe/webhook` | ƒ | Stripe webhook |
| `/api/integrations/google/callback`, `/api/integrations/microsoft/callback` | ƒ | OAuth callbacks |

**Middleware:** `src/middleware.ts` refreshes Supabase auth cookies on all
non-static routes.

## 4. Server actions and API routes

**Server actions** (`'use server'`): `analyzeMatch` (jobs), `extractProfile`,
`reviewProfileImport`, `uploadOriginal`, `generateDocument`,
`saveDocumentVersion`, `updateApplication`, `approvePreparation`,
`confirmManualSubmission`, `startCheckout`, `openPortal`,
`connectGoogle`, `connectMicrosoft`, `disconnectIntegration`,
`deleteAccount`, interview/question actions.

**API routes:** Stripe webhook, Google/Microsoft OAuth callbacks, account JSON
export, original CV / document download routes (`/cv/[id]`,
`/documents/[id]/{docx,pdf}`).

## 5. Core libraries (`src/lib`)

| Area | Files | Notes |
| --- | --- | --- |
| Auth | `auth.ts`, `auth-credentials.ts`, `supabase/server.ts`, `supabase/admin.ts` | `requireUser()` gate; service-role admin client |
| AI | `ai/config.ts`, `ai/service.ts`, `ai/usage.ts` | HTTP gateway, 4 providers, structured output, hourly quota RPC |
| Billing | `billing/config.ts`, `access.ts`, `entitlements.ts`, `webhook-body.ts` | Stripe config, `hasAiAccess`, entitlement check |
| Jobs | `jobs/match.ts` (engine, protected), `match-result.ts`, `connectors.ts`, `search.ts`, `worker.ts`, `monitoring.ts` | Matching + ingestion |
| CV | `cv/extract-text.ts`, `isolated-parser.ts`, `malware-scan.ts`, `schemas.ts`, `profile-form.ts` | Upload/extraction/scan |
| Documents | `documents/pdf.ts`, `documents/docx.ts` | Export generation |
| Applications | `applications/questions.ts` | Question schema |
| Interviews | `interviews/preparation.ts`, `validation.ts` | Interview planning |
| Integrations | `integrations/google.ts`, `microsoft.ts`, `*-store.ts`, `crypto.ts` | OAuth read-only |
| Account | `account/delete-storage.ts` | Storage cleanup on deletion |
| Misc | `onboarding.ts`, `readiness.ts`, `validation.ts` | Derived onboarding, config status, status schema |

## 6. Database

- **Migrations:** `supabase/migrations/` — **40 files**.
- **Inventory digest (current workspace):**
  `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`
- **Tables:** **29** public tables — `profiles`, `profile_field_sources`,
  `profile_imports`, `career_entries`, `original_cvs`, `jobs`, `job_boards`,
  `job_matches`, `ingestion_tasks`, `applications`, `application_events`,
  `application_documents`, `application_questions`, `application_approvals`,
  `manual_submissions`, `reusable_answers`, `interviews`, `ai_rate_windows`,
  `ai_usage_observations`, `billing_customers`, `billing_subscriptions`,
  `billing_events`, `billing_checkout_reservations`, `integration_connections`,
  `integration_oauth_pending`, `integration_secrets`, `integration_checks`,
  `account_deletion_jobs`, `account_deletion_guards`.
- **RLS:** enabled on all tables (47 `policy` occurrences across migrations).
- **Storage:** private `career-documents` bucket.
- **Discrepancy (reported, not reconciled/modified):** historical approved
  baseline = 50 migrations / digest `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d28177777c01c8d75d5`;
  current workspace = 40 migrations / digest `f7395af0…`.

## 7. Environment variables

Declared in `.env.example` (names only; no values inspected or exposed):
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`NEXT_PUBLIC_APP_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_DEFAULT_PROVIDER`,
`AI_DEFAULT_MODEL`, `GROQ_API_KEY`/`GROQ_MODEL`, `OPENAI_API_KEY`/`OPENAI_MODEL`,
`ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL`, `GOOGLE_API_KEY`/`GOOGLE_MODEL`,
`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_{PRO,PREMIUM,ULTIMATE}_{MONTHLY,ANNUAL}_PRICE_ID`,
`GOOGLE_OAUTH_CLIENT_ID/SECRET`, `MICROSOFT_OAUTH_CLIENT_ID/SECRET`,
`INTEGRATION_ENCRYPTION_KEY`, `INTEGRATION_ADMIN_USER_IDS`,
`CV_PARSER_SOCKET`, `CV_SCANNER_SOCKET`, `ACCOUNT_DELETION_ENABLED`,
`BILLING_ENFORCE_AI`.

**Consumed in source** (`process.env.*`): `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_APP_URL`,
`SUPABASE_SERVICE_ROLE_KEY`, `AI_DEFAULT_PROVIDER`, `AI_DEFAULT_MODEL`,
`BILLING_ENFORCE_AI`, `GOOGLE_OAUTH_CLIENT_ID/SECRET`,
`MICROSOFT_OAUTH_CLIENT_ID/SECRET`, `INTEGRATION_ENCRYPTION_KEY`,
`CV_PARSER_SOCKET`, `CV_SCANNER_SOCKET`, `ACCOUNT_DELETION_ENABLED`,
`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. (Provider keys/models are read via
`resolveConfig()` in `ai/service.ts`.)

## 8. External integrations (actual vs placeholder)

| Integration | Status |
| --- | --- |
| Supabase (DB/Auth/Storage) | Implemented; live use unverified |
| AI providers (Groq/OpenAI/Anthropic/Google) | Implemented; mock-tested only, never called live |
| Job boards (Greenhouse/Lever/Lever EU/Ashby/SmartRecruiters) | Implemented; never imported live |
| Email | Only Supabase Auth email (verification/recovery); SMTP unverified; **no app email/notification sending** |
| Stripe | Implemented; never tested against a real account |
| Document processing | Local (pdf-lib/pdfjs/docx); parser isolation not deployed |
| Storage | Supabase `career-documents` (private) |
| Scheduling | External scheduler required (`worker:once`); GitHub Actions workflow present but **disabled/not run** |
| Browser automation | **None** |
| Analytics | **None** |
| Monitoring | Admin readiness page (read-only); no alerting |

## 9. Background jobs / crawlers / scripts

- `scripts/ingestion-worker.ts` — runs ≤10 lease-fenced ingestion tasks per
  invocation; requires an **external scheduler**; no in-process scheduling.
- `scripts/add-board.ts`, `scripts/import-jobs.ts` — manual administrative
  direct-write board registration/import.
- `scripts/reconcile-deletion.ts` — operator reconciliation of interrupted
  account deletions.
- `services/cv-parser/Dockerfile` — isolated CV parser service (not deployed).
- **No in-app cron, queue worker loop, notification job, or agent scheduler.**

## 10. Checkpoints and evidence

`checkpoints/` contains Mission006 rounds (R1–R5), Mission006 review archives,
`mission06-complete-independent-acceptance-evidence.zip`,
`pre-mission007-integration.zip`, `mission07.zip`, `mission07-review.zip`,
and the `mission07/` evidence directory. All preserved; none modified by this
audit.

## 11. Protected baselines verified during this audit

- **Mission006 engine** `src/lib/jobs/match.ts` SHA256 =
  `f2c038d0067b6ef233fe7b6efcbd97343b43c93687e58fab72dc9131570e85a5`
  (82,743 bytes) — **unchanged**.
- **Migrations** digest = `f7395af0…` (40 files) — **unchanged** (not modified).
- **Recovery archive** `checkpoints/pre-mission007-integration.zip` =
  3,353,892 bytes, SHA256 `51a3247c…` — **preserved**.
