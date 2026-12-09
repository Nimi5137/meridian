# Mission008 — Mission Roadmap

Proposed remaining missions derived **from the audit findings**, not assumptions.
The evidence supports **six** implementation missions (M009–M014), not a fixed
six-mission guess. Each specifies objective, exact scope, explicit non-changes,
dependencies, deliverables, tests, objective acceptance criteria, relative
effort, and whether it blocks private beta or public launch.

## Ordering rationale

- **M013 (live verification) is first** because it de-risks every other mission:
  nothing can be trusted until real providers are exercised, and it validates
  the baseline the other missions build on.
- **M012 (discovery)** and **M011 (communication)** provide the substrate the
  agent (M009) needs.
- **M009 (agent core)** depends on discovery + notification.
- **M010 (submission)** depends on the approval UX (exists) and communication.
- **M014 (privacy/legal/ops)** is cross-cutting and can proceed in parallel,
  but must complete before public launch.

## M009 — Proactive Agent Core

- **Objective:** Deliver the proactive agent: continuous opportunity
  discovery/evaluation, a ranked personalized feed, agent activity visibility,
  feedback capture and preference learning.
- **Exact scope:** durable agent loop; opportunity ranking model (deterministic
  preference weighting + match score); agent activity records and UI; feedback
  capture (accept/reject/interest); preference-learning store that measurably
  changes future recommendations; "agent status" surface.
- **Will NOT change:** `src/lib/jobs/match.ts` (protected engine); the
  Mission007 deterministic-authority/AI-separation model; existing matching
  semantics.
- **Dependencies:** M012 (discovery), M011 (communication), M013 (verified
  providers).
- **Deliverables:** agent loop, ranking service, activity model, feedback/
  preference stores + migrations, UI.
- **Tests:** unit/integration for ranking and feedback; agent-loop integration;
  regression suite.
- **Acceptance criteria:** new relevant opportunities are discovered and
  evaluated without manual action; the feed is ranked/personalized; feedback
  demonstrably changes recommendations; engine SHA256 unchanged.
- **Relative effort:** VERY LARGE.
- **Blocks:** **Public launch** (core product promise).

## M010 — Application Submission

- **Objective:** Allow users to submit applications through Meridian with explicit
  approval, verified results and auditable records.
- **Exact scope:** browser-assisted submission workflow (initial); submission
  result verification; duplicate prevention; persisted submission record with
  evidence; submission status updates and audit trail.
- **Will NOT change:** the application-preparation/approval model; the
  deterministic engine; Mission007 integration.
- **Dependencies:** M011 (status communication), M013 (verified providers).
- **Deliverables:** submission action/service, verification, records, UI.
- **Tests:** submission integration tests; duplicate/failure cases; no real
  submission in tests.
- **Acceptance criteria:** a submission is attempted, its result verified,
  recorded and reported with real evidence; duplicates blocked; approval
  enforced; engine unchanged.
- **Relative effort:** LARGE.
- **Blocks:** **Public launch** (promise items 5–7).

## M011 — Communication & Notifications

- **Objective:** Keep the user informed: new-opportunity notifications, status
  changes, reminders and follow-ups.
- **Exact scope:** email notification service (first channel); notification
  preference controls; reminder/follow-up scheduling; delivery status.
- **Will NOT change:** matching engine; Mission007 integration.
- **Dependencies:** an email provider; M009/M012 (what to notify about);
  M013 (verified sending).
- **Deliverables:** notification service, preferences, reminders, UI.
- **Tests:** preference enforcement; delivery/failure handling (mocked +
  staging live).
- **Acceptance criteria:** users receive relevant notifications; preferences
  are honored; delivery is verified in staging.
- **Relative effort:** MEDIUM.
- **Blocks:** **Private beta** (minimal) and **public launch** (full).

## M012 — Global Job Discovery & Enrichment

- **Objective:** Reliable worldwide opportunity discovery with complete,
  normalized, deduplicated and fresh data.
- **Exact scope:** approved global sources + company career-page crawling;
  cross-source deduplication; automatic expiry; salary/employment-type/location/
  language extraction; SmartRecruiters per-job detail fetch; scheduler
  deployment with distributed rate limiting and monitoring.
- **Will NOT change:** `match.ts`; the five existing connectors' safety limits
  (they are strengthened, not weakened).
- **Dependencies:** approved source list + provider terms; M013 (verified
  providers); M006/007 unchanged.
- **Deliverables:** new/expanded connectors, dedup, expiry job, enrichment,
  scheduler, monitoring.
- **Tests:** connector/normalization/dedup/expiry tests; scheduler
  concurrency/lease tests; no live import in unit tests.
- **Acceptance criteria:** boards import fully with non-empty descriptions;
  cross-source duplicates deduped; expired listings auto-flagged; scheduler
  runs and is monitored; engine unchanged.
- **Relative effort:** LARGE.
- **Blocks:** **Private beta** (minimal data) and **public launch** (full).

## M013 — Provider / Integration Live Hardening

- **Objective:** Verify and harden every external integration against live
  services before any launch.
- **Exact scope:** isolated staging; live authenticated E2E of auth/SMTP, AI,
  job boards, Stripe, OAuth; AI gateway retries/fallback/health/cost controls;
  Stripe refund handling and reconciliation; OAuth live validation; CV
  scanner/parser deployment and validation; close the storage-upload bypass.
- **Will NOT change:** production source semantics; it adds resilience and
  validation. The protected engine stays byte-identical.
- **Dependencies:** staging credentials/accounts; legal/privacy review input.
- **Deliverables:** staging environment, live test suite, resilience
  changes, remediation of S1–S3, H3, H7.
- **Tests:** live E2E suite; AI resilience tests; Stripe test-mode lifecycle;
  security boundary tests.
- **Acceptance criteria:** every integration verified live; AI degrades
  gracefully; Stripe lifecycle + refunds verified; CV boundary closed; engine
  SHA256 unchanged.
- **Relative effort:** LARGE.
- **Blocks:** **Private beta** (blocks everything — nothing ships unverified).

## M014 — Privacy, Legal & Operations Readiness

- **Objective:** Satisfy privacy/legal/operational requirements for launch.
- **Exact scope:** privacy notice + terms; retention policy; complete
  export/erasure workflow; structured PII-aware logging + monitoring/alerting +
  incident response; rate limiting; accessibility remediation; dependency
  vulnerability fix; usage integrity if billing-grade.
- **Will NOT change:** product feature semantics; the protected engine.
- **Dependencies:** legal/privacy review; M013 (staging); M011 (preferences).
- **Deliverables:** legal docs, retention/erasure, logging/monitoring, rate
  limits, accessibility fixes, dependency update.
- **Tests:** export/erasure tests; rate-limit tests; accessibility tests;
  audit re-run.
- **Acceptance criteria:** privacy/legal review passes; export/erasure
  verified; monitoring/alerting live; `npm audit` clean; accessibility checks
  pass.
- **Relative effort:** MEDIUM.
- **Blocks:** **Public launch**.

## Separation by launch gate

### Private-beta blockers (must complete first)
1. **M013** — live verification/hardening (blocks everything).
2. **M012 (minimal)** — enough discovered data to have a working feed.
3. **M011 (minimal)** — basic notification so beta users are informed.

> If the first release is scoped to the **manual-workflow workspace** (per the
> RELEASE_CHECKLIST decision point), M009/M010 can be deferred; the product must
> then be marketed honestly as a manual workspace, not the full agent.

### Public-launch blockers
- **M009** (agent core), **M010** (submission), **M011** (full
  communication), **M012** (full global discovery), **M014** (privacy/legal/
  ops). M013 must also be complete.

### Post-launch improvements
- Analytics/telemetry (L6); advanced/learned ranking; additional sources and
  geo coverage; richer document formats and wider PDF language coverage;
  interview invitation/calendar writeback; autonomous execution modes subject to
  explicit user permission.

## Recommended next mission

**M013 — Provider / Integration Live Hardening**, executed first, because every
subsequent mission depends on verified providers and it establishes the staging
baseline and test harness the other missions require.

## Migration discrepancy — governance disposition

The audit found **40 current migrations** (digest `f7395af0…`) versus the
**historical approved baseline of 50 migrations** (digest `666b7a52…`). This is
**reported, not reconciled** and is **not resolved** by Mission008.

**Disposition:** treat the discrepancy as a **separate database-governance
review/approval gate**. It is tracked within the **M014 — Privacy, Legal &
Operations Readiness** operations scope, but the governance review itself is a
distinct gate that must complete **before** any migration is added, deleted,
renamed, repaired, applied or reconciled, and **before any hosted-database
action**. Any migration or hosted-database action requires **separate explicit
authorization** and must not be undertaken as part of the numbered missions
above without that authorization.

Scope guard: Mission008 did **not** modify, create, delete, rename, repair,
apply or reconcile any migration, and did **not** connect to or modify the
hosted Supabase database. The discrepancy is **open** and awaiting governance
review.
