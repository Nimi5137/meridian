# MISSION012 — Blockers & Requirements

## What is fully delivered

All core library modules are implemented and locally tested:

- Global normalization (`normalize.ts`)
- Deterministic lifecycle (`lifecycle.ts`)
- Multi-signal deduplication + provenance (`dedupe.ts`)
- Evidence-backed enrichment (`enrichment.ts`)
- Staged ingestion pipeline (`pipeline.ts`)
- Modular source-adapter registry (`sources.ts`)
- Operator source registry (`source-registry.ts`)
- Persistent Supabase-backed store (`store-supabase.ts`) — fail-closed, real
  UUID foreign keys, indexed candidate lookup, bounded source-board retrieval
- Durable Mission012 worker (`worker.ts` — `runMission12Ingestion`) — claim →
  registry resolve → adapter fetch → pipeline → lease-fenced commit → health
  event → completion
- Observability metrics (`observability.ts`)
- The lease-fenced `commit_ingestion_records` RPC and
  `record_source_ingestion_event` — **defined in the proposed migration**

The production entry point `scripts/ingestion-worker.ts` is integrated: it runs
the legacy `runIngestion` by default and the Mission012 `runMission12Ingestion`
when `MISSION12_INGESTION=1` (legacy path preserved).

Validation is green (typecheck, lint, full Vitest, Mission006/007 regression,
production build, benchmark).

## Blockers / unresolved items

### 1. Schema migration — proposed, not applied (requires governance)

The Mission012 schema (lifecycle columns, provenance table, enrichment table,
observability snapshot, source-health columns, the `commit_ingestion_records`
and `record_source_ingestion_event` RPCs) is delivered **only as a proposed
migration** at
`docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`.

**It has NOT been applied.** Reasons:

- The workspace `supabase/migrations/` contains **40 files** versus a
  historically approved baseline of **50** — an unresolved discrepancy.
- Editing/adding files under `supabase/migrations/` is out of scope and would
  compound the discrepancy.
- Applying migrations to a hosted database is explicitly prohibited by mission
  constraints.

**Requirement to resolve:** a separate governance review must (a) reconcile the
40-vs-50 migration discrepancy, (b) approve the proposed schema, and (c) sign
off on a backup/rollback plan before the migration is applied. **Live execution
of `commit_ingestion_records` / `record_source_ingestion_event` is BLOCKED until
the migration is applied** — the application code is written against the proposed
schema and exercised only against mocks and in-memory stores.

### 2. Live external integrations — not verified

The sandbox network cannot reach real ATS endpoints. All source adapters are
**fixture-tested, not live-verified**. No live source coverage has been
exercised.

**Requirement:** with permitted credentials and network access to a real source,
each adapter's live behavior must be verified against the documented API, and
coverage claims must be backed by real evidence before any "live" claim.

### 3. Scheduler / source-registration — deployment dependency

The Mission012 worker **exists and is integrated** into
`scripts/ingestion-worker.ts`, but it is **not yet operational in production**:
no scheduler currently invokes it with the Mission012 flag, and no source
registry configuration is supplied. It is a testable application component until
the deployment dependency below is satisfied.

**Exact deployment dependencies:**

- The proposed migration applied (after governance review) so
  `commit_ingestion_records`, `record_source_ingestion_event`, and the new
  columns/tables exist.
- The external scheduler must set `MISSION12_INGESTION=1` to select the
  Mission012 path (the legacy `runIngestion` path remains the default and is
  preserved).
- The scheduler must supply `MISSION12_SOURCES_JSON` — a server-side JSON array
  of `SourceRegistration` objects (operator/server-side config, **not** exposed
  to unauthenticated callers). Without it the registry is empty and every claimed
  source fails clearly as "unknown source".
- A worker process running `scripts/ingestion-worker.ts` with the
  `SUPABASE_SERVICE_ROLE_KEY` (service-role client) so the lease-fenced RPCs are
  callable.
- A cron/schedule trigger to enqueue recurring discovery/verification tasks per
  source on the adaptive `next_verification_at` schedule (the durable queue's
  `enqueue_due_boards` / `claim_ingestion_task` already provide the substrate).
- The AI provider credentials used by the existing gateway (`@/lib/ai/service`)
  for enrichment.

None of these hosted/scheduler changes can be made in the current sandbox; they
are deployment dependencies documented here, not gaps in the implementation. The
legacy worker path remains fully functional and is the default until the
Mission012 path is opted into.

### 4. Workday and other unimplemented sources

- **Workday**: no documented, permitted public JSON route → `not_implemented`,
  throws `BlockedSourceError`. Not relied on as permission.
- **Workable**: a bounded adapter for the vendor's public published-jobs
  endpoint is implemented and fixture-tested. It reads only the public
  `/api/accounts/{subdomain}?details=true` response, preserves original job
  links and attribution, caps each response at 250 records, and is blocked
  unless `WORKABLE_COMMERCIAL_USE_APPROVED=true`. No account is registered or
  crawled by default; live use still requires written commercial permission,
  an operator-managed source registration, and staging verification.
- **Adzuna / Jooble**: adapters exist but remain disabled until credentials and
  written commercial approval are supplied.

### 5. No real job-volume evidence

No database evidence of millions of real active jobs exists in this
environment. The 100k benchmark is synthetic. **No claim of millions of active
jobs is made.**

## Standing constraints (respected)

- Mission006 engine (`match.ts`) and its hash — untouched.
- Mission007 matching integration + privacy/deterministic-authority guarantees
  — preserved.
- Mission008/013 audit findings and evidence — preserved.
- `supabase/migrations/` untouched; no `supabase db push`; no hosted schema
  changes; no migration repair/mark-applied; discrepancy not reconciled.
- No production deployment/publishing; no production data changes; no real
  applications/submissions; no billing/auth changes; no secrets in artifacts;
  no destructive git operations; prior mission evidence preserved.
- Mission011/009/010/014 not started.
