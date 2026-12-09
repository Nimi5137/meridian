# MISSION012 — Blockers & Requirements

## What is fully delivered

All core library modules are implemented and locally tested:

- Global normalization (`normalize.ts`)
- Deterministic lifecycle (`lifecycle.ts`)
- Multi-signal deduplication + provenance (`dedupe.ts`)
- Evidence-backed enrichment (`enrichment.ts`)
- Staged ingestion pipeline (`pipeline.ts`)
- Modular source-adapter registry (`sources.ts`)
- Observability metrics (`observability.ts`)

Validation is green (typecheck, lint, full Vitest, Mission006/007 regression,
production build, benchmark).

## Blockers / unresolved items

### 1. Schema migration — proposed, not applied (requires governance)

The Mission012 schema (lifecycle columns, provenance table, enrichment table,
observability snapshot, source-health columns) is delivered **only as a
proposed migration** at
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
off on a backup/rollback plan before the migration is applied.

### 2. Live external integrations — not verified

The sandbox network cannot reach real ATS endpoints. All source adapters are
**fixture-tested, not live-verified**. No live source coverage has been
exercised.

**Requirement:** with permitted credentials and network access to a real source,
each adapter's live behavior must be verified against the documented API, and
coverage claims must be backed by real evidence before any "live" claim.

### 3. Scheduler / queue configuration — deployment dependency

The pipeline is driven by the existing durable queue (`ingestion_tasks`). The
scheduler and queue itself are configured **outside this repository's app code**.

**Exact deployment dependencies:**

- A durable task queue backed by the `ingestion_tasks` table (already defined in
  the existing `20261121161753_durable_ingestion_queue.sql` migration).
- A worker process that calls the pipeline (`processBatch`) per claimed task,
  with the lease-fenced `commit_ingestion_batch` commit.
- A cron/schedule trigger to enqueue recurring discovery/verification tasks per
  source on the adaptive `next_verification_at` schedule.
- The AI provider credentials used by the existing gateway (`@/lib/ai/service`)
  for enrichment.
- The proposed migration applied (after governance review) for the new columns
  and tables.

None of these can be configured in the current sandbox; they are deployment
dependencies documented here, not gaps in the implementation.

### 4. Workday and other unimplemented sources

- **Workday**: no documented, permitted public JSON route → `not_implemented`,
  throws `BlockedSourceError`. Not relied on as permission.
- **Workable / Adzuna / Jooble**: researched, not implemented. Addable as
  adapters without pipeline changes, subject to access-term review.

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
