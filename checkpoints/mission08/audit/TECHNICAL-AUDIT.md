# Mission008 — Technical Audit

## Frontend

**Routing:** Next.js 15 App Router. Routes inventory in
`SYSTEM-INVENTORY.md` §3. Server components + server actions; a small set of
client components (`Shell`, `ProfileForm`, `QuestionManager`, `Interviews`,
`OnboardingSteps`, `AuthForm`, `Logo`, print button).

**Strengths:**
- Centralized layout (`src/app/layout.tsx`, `Shell.tsx`), responsive grid.
- Per-page error, loading-by-async, and empty states are present.
- `next.config.ts` sets `private, no-store` on `/settings/integrations/*` and
  `/documents/*`, plus `nosniff`/`Referrer-Policy`.
- One accessibility test exists (`tests/shell-accessibility.test.tsx`) — the
  only one.

**Gaps:**
- **Accessibility is essentially untested** (1 test). No contrast, focus,
  keyboard, ARIA or screen-reader coverage across the app.
- No error boundary component (Next handles at the router level only).
- No client-side performance budget/monitoring; bundle sizes are modest
  (shared JS ~103 kB) but unmeasured at scale.
- UI consistency is hand-rolled CSS (`globals.css`); no design system/component
  library.

## Backend

**Server actions + API routes:** documented in `SYSTEM-INVENTORY.md` §4. All
mutations are server actions; credentials stay server-side (`server-only`
imports; `adminClient()` for service-role operations).

**Strengths:**
- Zod validation on inputs throughout (UUIDs, lengths, enums).
- Fail-closed behavior: AI failure → deterministic result; scanner unavailable →
  extraction disabled; malformed board → whole import rejected.
- Idempotency: checkout reservations + idempotency keys; ingestion lease/token
  fencing; `onConflict` upserts.
- Bounded inputs everywhere (file sizes, response sizes, token caps, row caps).

**Gaps:**
- **Rate limiting:** only the AI hourly counter (`begin_ai_usage`). **No
  auth/signup, checkout, upload, or general API rate limiting** in the app.
- **Logging:** only `console.error` for a few failure paths. **No structured
  logging, no request logging, no PII-aware log pipeline.** No audit log of
  agent/admin actions beyond `application_events`.
- **Background jobs:** none in-app. Ingestion requires an external scheduler.
- **Data consistency:** no transactional multi-table writes beyond RPC-encapsulated
  ones; export is explicitly non-transactional.
- **No observability:** no metrics, tracing, health checks (except the readiness
  page), or alerting.

## Database

**Schema:** 29 public tables (list in `SYSTEM-INVENTORY.md` §6). SQL functions
perform event recording, AI rate limiting, atomic profile review, ingestion
queue ops, and billing sync/reservations.

**Strengths:**
- **RLS enabled on all tables**; user-owned records scoped by `user_id`.
- Service-role used only for worker/billing/deletion operations.
- Owner-scoped compare-and-swap RPCs; direct user mutations revoked on key
  tables; dangerous privileges revoked (`revoke_dangerous_table_privileges`).
- Private `career-documents` storage bucket.

**Gaps / risks:**
- **Migration discrepancy (governance):** current workspace = **40** migrations
  (digest `f7395af0…`); historical approved baseline = **50** migrations (digest
  `666b7a52…`). **Unreconciled.** Reported only; not modified.
- **NOT VALID constraints:** the newest size-check constraints are `NOT VALID`
  for existing rows → legacy oversized records need reconciliation before
  update (README).
- **No index/query-pattern review** performed here; text search uses
  `websearch` with `simple` config on title/company/location.
- **No live DB verification** (no hosted DB access in this environment).

## AI architecture

**Providers:** Groq, OpenAI, Anthropic, Google Gemini via one HTTP gateway
(`src/lib/ai/service.ts`). Model/per-task routing via env (`resolveConfig`).

**Strengths:**
- Structured output via zod `generateStructured`; provider responses validated
  and bounded (2 MiB); truncated/filtered/tool completions rejected.
- Timeout (30 s), `redirect:'error'`, no redirect following.
- **Data minimization (Mission007):** minimal candidate payload; full name,
  email, timestamps, identifiers excluded from the matching prompt.
- Quota reservation + observation (`trackedAdapter`, `begin/finish_ai_usage`).
- `matchSchema` output validation; AI cannot override deterministic status.

**Gaps:**
- **No retries, no automatic provider fallback, no provider health monitoring.**
  A single provider failure (or a single misconfigured provider) fails the task.
- **No cost management / budget caps** beyond a per-user hourly counter.
- **No streaming, tools, vision, or embeddings** (capabilities false).
- **Usage observations are not billing-grade** (signed-in users can call the
  RPCs directly; token data can be missing; not backfilled).
- **No hallucination safeguard beyond schema validation and disclaimers** for
  CV/cover-letter drafting (no evidence grounding enforcement).
- **Never called live** — all AI behavior is mock-tested only.

## External integrations

(See `SYSTEM-INVENTORY.md` §8.) Supabase, AI providers, Stripe, job boards,
Google/Microsoft OAuth, and local document processing are **implemented**.
**None has been verified live.** Email sending (beyond Supabase Auth), browser
automation, analytics, and monitoring are **not implemented**. Scheduling is
external and not deployed.

## Security and reliability

See `SECURITY-PRIVACY-AUDIT.md` for the full finding list. Reliability summary:

- **No load/concurrency testing.** The README states concurrency is untested.
- **No uptime/health-check system** beyond a read-only admin page.
- **No incident response** or backup/restore rehearsal documented.
- **Single environment:** the connected Supabase project is used directly; no
  isolated staging project was created here.
- **Dependency risk:** `npm audit` reports **1 critical** transitive
  vulnerability (`cross-spawn` 7.0.0–7.0.6, Windows command/argument injection).

## Performance

- No performance tests, no profiling, no capacity model.
- Bounded query limits (jobs 30/page, applications 20/page, career entries
  51, document versions 1000) mitigate unbounded reads, but there is no
  measured throughput data.

## Technical debt

- Migration-count discrepancy indicates possible lost/orphaned migrations.
- `NOT VALID` constraints on existing rows.
- Manual direct-write scripts (`import-jobs`, `add-board`) operate outside the
  ingestion queue fencing.
- No unified scheduler/queue for agent work.
- Console-only logging; no structured observability.
- Legacy pre-namespacing imports may need reconciliation before using the new
  worker (README).
