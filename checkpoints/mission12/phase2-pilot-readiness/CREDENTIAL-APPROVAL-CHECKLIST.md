# Mission012 Phase 2 — Credential & Approval Checklist

**Date:** 2026-12-06 (UTC). Tracks every credential, registration, approval, and external action required to advance the three pilots. **Nothing here is obtained or changed in this phase.** All items are either **local (no credentials)** or require **user action / external approval**.

## 1. Local tasks — no credentials required

These can be completed now, locally, using fixtures and mocks:

| # | Task | Where | Status |
|---|------|-------|--------|
| L1 | Develop Sweden JobTech adapter (generic JSON-feed or dedicated) against mocked responses | `src/lib/jobs/sources.ts` (new adapter) + tests | Not started |
| L2 | Develop USAJOBS authenticated adapter against mocked responses | `src/lib/jobs/sources.ts` (new adapter) + tests | Not started |
| L3 | Develop NAV authenticated adapter (Bearer JWT) against mocked responses | `src/lib/jobs/sources.ts` (new adapter) + tests | Not started |
| L4 | Add auth-failure / PII-strip / AI-exclusion unit tests | tests/ (new) | Not started |
| L5 | Run existing Mission012 suite (198 tests) — already passing | `tests/mission12-*.test.ts` | **Done** (198 passed) |
| L6 | Proposed-migration pg-mem contract tests (commit RPC, keyset pagination) | `tests/mission12-rpc.test.ts`, `mission12-sql-pgmem.test.ts` | **Done** (passing) |
| L7 | Metrics-computation tests (computeMetrics over a snapshot) | `tests/observability.test.ts` | **Done** (passing) |

> **Proposed code changes (separately identified, not silently applied):** the three new adapters (L1–L3) and their tests (L4) are the only code additions this phase implies. They are **not** implemented here — they are identified and justified in `IMPLEMENTATION-SEQUENCE.md` for separate approval.

## 2. User-action items — credentials / registration

| # | Source | Action | Credential / artifact | Owner | Status |
|---|--------|--------|------------------------|-------|--------|
| U1 | USAJOBS | Register for API access; accept API terms | USAJOBS API key | User | Required |
| U2 | NAV | Consumer registration; **written** terms acceptance; obtain production private token | NAV private Bearer JWT | User | Required |
| U3 | Sweden JobTech | Confirm endpoint + obtain API key (if issued) | JobTech API key (optional) | User | Optional |
| U4 | All | Configure server-side AI provider for enrichment (AI-cleared sources only) | AI provider API key + model (e.g. GROQ_API_KEY) | User | Required for enrichment |

## 3. External-approval items

| # | Source | Approval | Why | Status |
|---|--------|----------|-----|--------|
| E1 | Mission012 schema | Governance review + apply the proposed migration to staging | Schema gate (G1); 40-vs-50 migration discrepancy must be reconciled | **Required** |
| E2 | NAV | Written confirmation of **AI-processing scope** | NAV AI enrichment is Conditional; must not enrich until confirmed | **Required** |
| E3 | NAV | Norwegian Personal Data Act / controller obligations review | Personal-data compliance | **Required** |
| E4 | All pilots | Qualified legal review of terms + personal-data obligations | G6 | **Required** |
| E5 | All pilots | Production deployment approval (separate from this planning phase) | Strict boundary | **Required** |

## 4. Environment / config items (server-side, not changed here)

| # | Variable | Purpose | Set by |
|---|----------|---------|--------|
| C1 | `MISSION12_INGESTION=1` | Opt in to the Mission012 worker path | User (deployment) |
| C2 | `MISSION12_SOURCES_JSON` | Operator source registry (array of `SourceRegistration`) | User (deployment) |
| C3 | `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL` | Worker DB client | User (deployment) |
| C4 | `GROQ_API_KEY` / `AI_DEFAULT_MODEL` etc. | AI enrichment provider | User (deployment) |
| C5 | Per-source `requestsPerMinute` | Rate-limit enforcement | Registry config |

## 5. Explicitly out of scope (not to be done)

- Applying or pushing any migration.
- Modifying hosted Supabase or production credentials/config.
- Starting any paid provider subscription (all three pilots are free).
- Deploying or publishing.
- Beginning real job applications.
- Onboarding any Category B/C source.
- Claiming measured volume before a measured run.

## 6. Summary

**Local work is ready to proceed** (adapter development + tests, no credentials). **Live acquisition is blocked** until the schema gate (E1), the credential/registration items (U1–U4), and the external approvals (E2–E5) are satisfied. No item on this checklist has been actioned in this phase.
