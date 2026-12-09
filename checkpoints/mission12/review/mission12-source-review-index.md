# Mission012 — Source Review Index

**Generated:** 2026-12-06T07:39Z
**Baseline protected hashes (verified against snapshots):**
- `src/lib/jobs/match.ts` = `f2c038d0067b6ef233fe7b6efcbd9743b43c93687e58fab72dc9131570e85a5`
- `supabase/migrations/*.sql` (40 files) concat-contents digest =
  `f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`

**Snapshot root:** `checkpoints/mission12/review/source-snapshots/`
**Manifest:** `checkpoints/mission12/review/source-snapshots.sha256`

For every snapshot, the "Modified in Mission012" column states whether the file
was created or altered by Mission012 (NEW = created this mission) or left
untouched (existing, NOT modified). No existing application/test/dependency/
schema file was modified.

## A. Core implementation (NEW in Mission012)

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `normalize.ts` | `src/lib/jobs/normalize.ts` | Global normalization: flat record → `NormalizedListing` (identity, role, location, employment, requirements, description, freshness); international helpers; URL safety. | NEW | Defines the normalized data model and the correctness rules for international data and URL validation. |
| `lifecycle.ts` | `src/lib/jobs/lifecycle.ts` | Deterministic freshness/lifecycle state machine (7 statuses, 9 events); `evaluateLifecycle`, `initialState`, `nextVerificationAt`. | NEW | The freshness core: how listings become verified, stale, closed, expired; adaptive verification scheduling. |
| `dedupe.ts` | `src/lib/jobs/dedupe.ts` | Multi-signal deterministic dedup (`findDuplicate`, `canonicalKey`, `similarity`) + provenance merging (`mergeProvenance`). | NEW | Cross-source dedup logic and precision guards against merging distinct vacancies. |
| `enrichment.ts` | `src/lib/jobs/enrichment.ts` | Evidence-backed structured enrichment via injected AI `Adapter`; `enrichListing`/`enrichBatch`; `contentHash` change detection; fabrication-free degraded fallback. | NEW | How AI extraction is bound to evidence and how unchanged descriptions are skipped. |
| `pipeline.ts` | `src/lib/jobs/pipeline.ts` | Staged orchestrator: `processListing`/`processBatch`, `RecordStore` interface, `InMemoryRecordStore`, composite `recordKey`. | NEW | Wire-up of normalize → dedupe → lifecycle → store; idempotent ingestion identity. |
| `sources.ts` | `src/lib/jobs/sources.ts` | Modular `SourceAdapter` registry; ATS adapters, generic JSON-feed adapter, Workday blocked. | NEW | The source-coverage architecture; what is actually implemented vs. blocked. |
| `observability.ts` | `src/lib/jobs/observability.ts` | Pure `computeMetrics` over `JobRecord[]`; `jobMetrics(db)` read-only stub. | NEW | Per-source/status/freshness metrics and silent-failure detection. |

## B. Mission012 tests (NEW in Mission012)

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `normalize.test.ts` | `tests/normalize.test.ts` | Tests for normalization + URL safety. | NEW | Validates the data model and validation rules. |
| `lifecycle.test.ts` | `tests/lifecycle.test.ts` | Tests for lifecycle transitions, closure, staleness, source failure, adaptive schedule. | NEW | Validates freshness correctness. |
| `dedupe.test.ts` | `tests/dedupe.test.ts` | Tests for signal matching, guards, canonical URL, provenance merge. | NEW | Validates dedup precision. |
| `enrichment.test.ts` | `tests/enrichment.test.ts` | Tests for evidence extraction, invalid-response rejection, batch failure isolation, change detection. | NEW | Validates evidence safeguards. |
| `pipeline.test.ts` | `tests/pipeline.test.ts` | Tests for staged pipeline, merge vs create, summary counts. | NEW | Validates end-to-end ingestion behavior (in-memory). |
| `sources.test.ts` | `tests/sources.test.ts` | Tests for adapter registry, ATS delegation, JSON feed, Workday blocked. | NEW | Validates adapter architecture. |
| `observability.test.ts` | `tests/observability.test.ts` | Tests for metrics, duplicate rate, enrichment success rate. | NEW | Validates observability. |
| `mission12-benchmark.test.ts` | `tests/mission12-benchmark.test.ts` | 100k synthetic scale benchmark. | NEW | The scale evidence (synthetic). |

## C. Regression tests (existing, NOT modified)

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `mission07-integration.test.ts` | `tests/mission07-integration.test.ts` | Mission007 matching-workflow integration tests (47 tests). | NOT modified | Mission007 regression evidence; the 47-test count. |
| `match.test.ts` | `tests/match.test.ts` | Base Mission006 match-engine tests (2 tests). | NOT modified | The 2-test file that explains the 328-vs-330 / 47-vs-49 count discrepancy. |
| `job-search.test.ts` | `tests/job-search.test.ts` | Existing job search behavior. | NOT modified | Shows search compatibility with the `active` contract. |
| `jobs.test.ts` | `tests/jobs.test.ts` | Existing job listing behavior. | NOT modified | Existing job data behavior. |
| `ingestion-worker.test.ts` | `tests/ingestion-worker.test.ts` | Existing durable ingestion worker. | NOT modified | Background processing / recoverable ingestion context. |
| `ingestion-monitoring.test.ts` | `tests/ingestion-monitoring.test.ts` | Existing ingestion health monitoring. | NOT modified | Operational readiness / source health context. |

## D. Benchmark (NEW in Mission012)

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `mission12-benchmark.ts` | `scripts/mission12-benchmark.ts` | Standalone 100k synthetic benchmark. | NEW | Standalone benchmark script; see benchmark output log for measured results. |

## E. Existing integration context (NOT modified)

### Job library

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `jobs-lib/connectors.ts` | `src/lib/jobs/connectors.ts` | 5-source ATS `fetchBoard` transport with byte/record/page bounds. | NOT modified | The transport Mission012 ATS adapters delegate to. |
| `jobs-lib/worker.ts` | `src/lib/jobs/worker.ts` | Bounded durable ingestion worker (enqueue→claim→batch-commit). | NOT modified | Existing ingestion driver Mission012 builds on. |
| `jobs-lib/monitoring.ts` | `src/lib/jobs/monitoring.ts` | `ingestionHealth` overdue/lease/stale checks. | NOT modified | Existing operational health Mission012 observability complements. |
| `jobs-lib/search.ts` | `src/lib/jobs/search.ts` | `parseJobSearch`/`jobSearchHref`; `eq('active',true)` filter. | NOT modified | Shows search compatibility with lifecycle states. |
| `jobs-lib/match.ts` | `src/lib/jobs/match.ts` | **PROTECTED** Mission006 deterministic engine. SHA-256 verified unchanged. | NOT modified | The engine Mission012 enrichment feeds; protected baseline. |
| `jobs-lib/match-result.ts` | `src/lib/jobs/match-result.ts` | `matchResultSchema`, `buildMatchResult`, `DETERMINISTIC_ONLY_ANALYSIS`. | NOT modified | Mission007 deterministic-authority guarantee. |
| `jobs-lib/readiness.ts` | `src/lib/readiness.ts` | `readiness(env)` integration status incl. job-ingestion worker row. | NOT modified | Background-processing / deployment readiness context. |

### AI provider architecture

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `ai-lib/service.ts` | `src/lib/ai/service.ts` | Server-only AI gateway (`Adapter`, `generateStructured`, `aiForTask`). | NOT modified | The `Adapter` Mission012 enrichment injects against. |
| `ai-lib/config.ts` | `src/lib/ai/config.ts` | Provider configuration (groq/openai/anthropic/google). | NOT modified | Provider architecture; no new mock providers. |

### Job consumers / search UI

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `app-jobs/page.tsx` | `src/app/jobs/page.tsx` | Jobs page consuming `eq('active',true)` + text search. | NOT modified | Shows how the UI consumes job data. |
| `app-jobs/match-actions.ts` | `src/app/jobs/match-actions.ts` | Match actions using `jobs` + `job_matches`. | NOT modified | Shows matching integration surface. |

### Standalone runners

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `scripts/ingestion-worker.ts` | `scripts/ingestion-worker.ts` | Standalone ingestion worker runner. | NOT modified | Background processing deployment context. |
| `scripts/import-jobs.ts` | `scripts/import-jobs.ts` | Standalone jobs import (direct upsert, no lifecycle). | NOT modified | Shows the pre-Mission012 import path. |
| `scripts/add-board.ts` | `scripts/add-board.ts` | Standalone board-registration runner. | NOT modified | Source-registration context. |

### Existing job database schema (migrations)

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `supabase-migrations/20261121142105_foundation.sql` | `supabase/migrations/20261121142105_foundation.sql` | `jobs` table + RLS + `job_read` policy (`active=true`). | NOT modified | The existing schema Mission012 lifecycle extends. |
| `supabase-migrations/20261121142236_job_search_vector.sql` | `supabase/migrations/20261121142236_job_search_vector.sql` | Job search vector index. | NOT modified | Search/indexing context. |
| `supabase-migrations/20261121161753_durable_ingestion_queue.sql` | `supabase/migrations/20261121161753_durable_ingestion_queue.sql` | `job_boards`/`ingestion_tasks` + RPCs. | NOT modified | Durable queue substrate. |
| `supabase-migrations/20261121163858_fenced_ingestion_batches.sql` | `supabase/migrations/20261121163858_fenced_ingestion_batches.sql` | Fenced ingestion batches. | NOT modified | Idempotent/recoverable commit substrate. |
| `supabase-migrations/20261121164026_strict_lease_clock.sql` | `supabase/migrations/20261121164026_strict_lease_clock.sql` | `commit_ingestion_batch` lease clock. | NOT modified | Lease fencing. |
| `supabase-migrations/20261121142929_ingestion_grants.sql` | `supabase/migrations/20261121142929_ingestion_grants.sql` | Ingestion grants. | NOT modified | Permissions for ingestion. |

### Proposed migration (NEW in Mission012, UNAPPLIED)

| Snapshot | Original repo path | Purpose | Modified in Mission012 | Why relevant |
|---|---|---|---|---|
| `supabase-migrations/PROPOSED_20261122000000_job_lifecycle_and_discovery.sql` | `docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql` | Mission012 proposed schema (lifecycle columns, provenance, enrichment, observability, source health). | NEW (proposed) | **PROPOSED AND UNAPPLIED.** Documentation only; requires separate governance review. Included unchanged. |

## Snapshot count

- Core implementation: 7
- Mission012 tests: 8
- Regression tests: 6
- Benchmark: 1
- Integration context: 18 (7 jobs-lib + 2 ai-lib + 2 app-jobs + 3 scripts + 6 migrations)
- Proposed migration: 1
- **Total: 43 source snapshots**
