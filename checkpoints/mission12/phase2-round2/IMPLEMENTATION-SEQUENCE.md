# Mission012 Phase 2 — Implementation Sequence

**Date:** 2026-12-06 (UTC). Source-by-source implementation sequence, test plan, credentials, approvals, operational dependencies, and acceptance criteria. Each phase is gated; **local phases need no credentials**, **live phases require user action / external approval**. No phase is executed in this planning task.

## Phase 0 — Foundation (local, no credentials)

**Goal:** clear the readiness gaps that block all pilots, using fixtures/mocks.

| Step | Task | Local? | Depends on |
|------|------|--------|-----------|
| 0.1 | Reconcile the 40-vs-50 migration-file discrepancy (document only; do not edit `supabase/migrations/`) | Yes | — |
| 0.2 | Prepare the proposed Mission012 migration for **separate governance review** (schema change approval + backup/rollback plan) | Yes (prep) | 0.1 |
| 0.3 | Implement the three new adapters against **mocked** responses: Sweden JobTech, USAJOBS, NAV | Yes | — |
| 0.4 | Add adapter unit tests: field mapping, bounded bytes, record limit, auth-failure fails closed, SSRF guard | Yes | 0.3 |
| 0.5 | Add NAV **AI-exclusion** enforcement test (NAV not enriched until AI-scope flag set) | Yes | 0.3 |
| 0.6 | Add USAJOBS **PII-strip** test | Yes | 0.3 |
| 0.7 | Re-run the full Mission012 suite (198 tests) + new adapter tests | Yes | 0.3–0.6 |

**Acceptance (Phase 0):** all adapter + pipeline tests pass locally; no live network, no DB, no credentials.

## Phase 1 — Schema gate (requires external approval E1)

**Goal:** make the Mission012 schema runnable.

| Step | Task | Requires |
|------|------|----------|
| 1.1 | Governance review sign-off on the proposed migration | E1 (external) |
| 1.2 | Apply the migration to a **staging** database (never production) | E1 + user |
| 1.3 | Run the pg-mem / staging contract tests against the applied schema | 1.2 |
| 1.4 | Verify `commit_ingestion_records` lease fencing + keyset pagination on staging | 1.2 |

**Acceptance (Phase 1):** schema applied to staging; lease-fenced commit + keyset pagination verified on staging.

## Phase 2 — Source onboarding, local integration (local, no live credentials)

**Goal:** integrate each source into the pipeline against mocks + staging.

### 2.1 Sweden JobTech
- Confirm endpoint + field mapping **[verify]**.
- Wire adapter into the operator registry (`MISSION12_SOURCES_JSON`).
- End-to-end pipeline test (normalize → dedupe → lifecycle → enrich → commit) on staging/pg-mem.
- **Local.** Acceptance: pipeline test passes; enrichment wired (cleared).

### 2.2 USAJOBS
- **Requires U1 (API key + terms)** before any live touch, but local integration uses mocks.
- Implement auth-failure handling; PII-strip; attribution in display layer.
- End-to-end pipeline test on staging/pg-mem.
- **Local (integration) / U1 (live).** Acceptance: pipeline + PII tests pass.

### 2.3 Norway NAV
- Implement Bearer-JWT adapter; auth-failure handling.
- **Enforce AI-exclusion** at the enrichment-wiring layer (NAV not enriched until E2).
- Reconciliation test for immediate removal/update (compliance-critical).
- End-to-end pipeline test **without** enrichment for NAV by default.
- **Local (integration) / N1+E2 (live+enrichment).** Acceptance: pipeline + AI-exclusion + reconciliation tests pass.

## Phase 3 — Live smoke tests (requires credentials + approvals)

**Goal:** first live touch, bounded and read-only.

| Step | Source | Requires | Action |
|------|--------|----------|--------|
| 3.1 | Sweden JobTech | U3 (optional key) + E4 (legal) | Read-only bounded fetch; assert fields; no bulk storage |
| 3.2 | USAJOBS | U1 + E4 | Read-only bounded fetch; assert fields + PII strip |
| 3.3 | NAV | N1 + E3/E4 | Read-only bounded fetch; assert fields; no enrichment |

**Acceptance (Phase 3):** each smoke test returns a bounded page with expected fields; failures are logged; **no bulk storage** until Phase 4 approval.

## Phase 4 — Measured pilot run (requires all gates)

**Goal:** produce the first **measured** metric set.

| Step | Task | Requires |
|------|------|----------|
| 4.1 | Enable bounded acquisition for one source (Sweden JobTech first — simplest) | Phases 0–3 + E5 |
| 4.2 | Run the metrics dashboard over the measurement window | 4.1 |
| 4.3 | Report measured metrics (raw, unique, duplicate rate, active, expired/removed, median/p95 age, update latency, missing descriptions, coverage, cost/1k) with measured/estimated tags | 4.2 |
| 4.4 | Repeat for USAJOBS, then NAV (NAV enrichment only after E2) | 4.1–4.3 + E2 |

**Acceptance (Phase 4):** a measured metric set is produced and reported; **no estimate is reported as measured**; NAV enrichment excluded unless E2 is satisfied.

## Phase 5 — Scale / iterate (future, not this phase)

- Tune overlap/freshness from **measured** data (replace the 0.55/0.65 assumptions).
- Add Category B sources only after written approvals/licences are secured.
- Re-evaluate the 1M/5M/10M paths against measured evidence.

## Operational dependencies

- **Scheduler:** an external scheduler invokes `scripts/ingestion-worker.ts` (legacy default; Mission012 opt-in via `MISSION12_INGESTION=1`).
- **Registry config:** `MISSION12_SOURCES_JSON` supplies the operator source registry.
- **AI provider:** server-side AI key/model for enrichment (AI-cleared sources only).
- **DB:** staging schema applied (Phase 1) before any live run.

## What is completable locally vs. requires the user

- **Local (now):** Phase 0 (adapters + tests), Phase 2 integration tests, metric-computation tests.
- **User action:** U1–U4 (credentials/registration/AI provider), C1–C5 (deployment config).
- **External approval:** E1 (schema governance), E2 (NAV AI scope), E3/E4 (legal), E5 (deployment).

**Mission012 is NOT complete or accepted.** This sequence is a plan; no phase beyond local readiness has been executed.
