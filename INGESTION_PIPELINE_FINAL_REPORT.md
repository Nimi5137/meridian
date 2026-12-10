# MERIDIAN — INGESTION DATA PIPELINE COMPLETION REPORT

## 1. Previous Ingestion Architecture

The ingestion pipeline follows a **buffer-and-commit** architecture:

- **Fetch**: `runMission12Ingestion` (in `src/lib/jobs/worker.ts`) claims a lease-fenced task from `ingestion_tasks`, resolves the source through a registry, and fetches raw listings via an adapter.
- **Normalize**: Raw listings are normalized into `NormalizedListing` objects (in `src/lib/jobs/normalize.ts`), carrying identity, role, location, description, and freshness fields.
- **Deduplicate & Lifecycle**: `processBatch`/`processListing` (in `src/lib/jobs/pipeline.ts`) resolves candidate canonicals via canonical URL, source identity, and indexed multi-signal lookup. Duplicates are merged via `mergeProvenance`; lifecycle state is evaluated via `evaluateLifecycle`.
- **Enrichment**: `runEnrichment` calls `enrichBatch` which uses an AI adapter to extract structured job data (skills, seniority, etc.). Results are stored on the `JobRecord` as an `EnrichmentState`.
- **Buffer**: `CollectingRecordStore` wraps the underlying `RecordStore` and buffers all `upsert()` calls. It maintains internal indexes (by record key, dedupe key, canonical URL, employer, title, country) so that same-crawl deduplication works before records are persisted.
- **Commit**: `collecting.clear()` returns the buffered `JobRecord[]` array. The worker maps each record through `toFlatJob()` and passes the result to the `commit_ingestion_batch` RPC as a `jsonb` array. This RPC is the **only write path** — no direct per-record writes occur.
- **Observability**: `recordEvent()` calls `record_source_ingestion_event` best-effort. Dead-letter entries are recorded via `record_ingestion_dead_letter` for rejected listings.

**The core defect**: The old `commit_ingestion_batch` RPC (from `20261121164026_strict_lease_clock.sql`) wrote **only to the `jobs` table** via `jsonb_to_recordset`. It ignored the `provenance` array and `enrichment` object that `toFlatJob` had on each record. This meant:
- `job_source_links` were never populated → cross-source deduplication inactive, provenance retrieval empty.
- `job_enrichments` were never populated → enrichment data lost on every batch commit.

The `SupabaseRecordStore` (in `src/lib/jobs/store-supabase.ts`) had a complete direct write path (`upsert()` → jobs → `upsertProvenance()` → `job_enrichments`), but the worker does **not** use this path — it buffers writes and commits via the RPC.

## 2. Changes Made

### `src/lib/jobs/worker.ts` — `toFlatJob` extension

Extended `toFlatJob` to emit the complete RPC contract:

- **Lifecycle columns**: `employer_name`, `title_normalized`, `location_country`, `canonical_url`, `status`, `first_discovered_at`, `last_fetched_at`, `last_changed_at`, `next_verification_at`, `closure_evidence`, `miss_count`, `source_updated_at`, `dedupe_key`, `content_hash`.
- **Provenance array**: Each element carries `source_id`, `source_job_id`, `board`, `canonical_url`, `original_url`, `first_seen_at`, `last_seen_at` — all the data needed to upsert into `job_source_links`.
- **Enrichment object**: `description_hash` (used as `content_hash`), `enriched_at`, `provider`, `model`, `degraded` — all the data needed to upsert into `job_enrichments`.

The base fields (`source`, `source_id`, `title`, `company`, `location`, `description`, `listing_url`, `published_at`, `discovered_at`, `last_verified_at`, `active`) are still emitted and validated by the RPC.

### `supabase/migrations/2026112133500_ingestion_batch_provenance.sql` — New migration

**Step 1 — Schema**: Adds 14 `jobs` columns and 4 indexes:
- `employer_name`, `title_normalized`, `location_country`, `canonical_url` — identity columns
- `status` — 7-value CHECK constraint (`ACTIVE_VERIFIED|ACTIVE_UNVERIFIED|STALE|CLOSED|EXPIRED|SOURCE_UNAVAILABLE|REJECTED`)
- `first_discovered_at`, `last_fetched_at`, `last_changed_at`, `next_verification_at`, `source_updated_at` — timestamp lifecycle
- `closure_evidence` — text (nullable)
- `miss_count` — integer with CHECK `>= 0`
- `dedupe_key`, `content_hash` — dedup/canonical identity
- Indexes: `jobs_canonical_url_idx`, `jobs_dedupe_key_idx`, `jobs_status_idx`, `jobs_content_hash_idx`

**Step 2 — RPC**: Replaces `commit_ingestion_batch(uuid, uuid, jsonb) returns integer` with a transactional three-table writer:

1. **Validation**: Batch shape (≤100 elements), lease-token + `lease_until` guard, board-enabled check, per-element listing validation (source, source_id prefix, title/company/location/description/listing_url checks) — all preserved from the original.
2. **Per job element** (loop over `jsonb_array_elements(p_jobs)`):
   a. **Jobs upsert**: `ON CONFLICT (source, source_id)` with full column set. `first_discovered_at` preserved via `coalesce(excluded.first_discovered_at, jobs.first_discovered_at)`.
   b. **Provenance upsert**: Loop over `job_elem->'provenance'` array → `INSERT ... ON CONFLICT (source_id, source_job_id)` into `job_source_links`. `first_seen_at` preserved; `last_seen_at` updated.
   c. **Enrichment upsert**: From `job_elem->'enrichment'` object → `INSERT ... ON CONFLICT (job_id, content_hash)` into `job_enrichments`. Only persisted when a non-empty `description_hash` is present (matching the store's read path). `quality_ok = !degraded`.

All three writes happen in a **single PL/pgSQL transaction** (PL/pgSQL functions run in the calling transaction by default). A partially committed batch rolls back entirely. Returns the count of jobs processed.

**Security**: `SECURITY DEFINER`, `SET search_path = ''`. `REVOKE ALL FROM public`, `GRANT EXECUTE TO service_role`.

## 3. Database Migrations Added or Modified

| Migration | Status | Description |
|---|---|---|
| `2026112133500_ingestion_batch_provenance.sql` | **NEW (created, NOT applied)** | Adds 14 jobs columns + 4 indexes; replaces `commit_ingestion_batch` with transactional three-table writer. |
| `2026112133300_source_ingestion_events.sql` | Created (prior sprint, NOT applied) | `source_ingestion_events` table + `record_source_ingestion_event` RPC. |
| `2026112133400_mission12_job_schema.sql` | Created (prior sprint, NOT applied) | `job_source_links`, `job_enrichments`, `job_source_board_canonical` view + RLS. |
| `20261121164026_strict_lease_clock.sql` | Applied remotely | Original `commit_ingestion_batch` (jobs-only) — **replaced** by the new migration. |

**No migrations were applied to Supabase. No live database was modified.**

## 4. Complete Ingestion Data Flow

```
┌─────────────────────────────────────────────────────────────────────┐
│                     runMission12Ingestion (worker.ts)                │
│                                                                     │
│  1. Claim task (lease-fenced) from ingestion_tasks                  │
│  2. Resolve source → fetch adapter → raw listings                   │
│  3. Normalize → NormalizedListing objects                          │
│  4. processBatch:                                               │
│     ├─ resolveCandidates (canonical URL → source ID → multi-signal)│
│     ├─ findDuplicate → mergeProvenance (cross-source dedup)        │
│     ├─ evaluateLifecycle (status, timestamps, miss_count)          │
│     ├─ runEnrichment → AI adapter → EnrichmentState                │
│     └─ store.upsert() → buffered in CollectingRecordStore           │
│  5. collecting.clear() → JobRecord[]                                │
│  6. toFlatJob(record, source) → extended flat payload              │
│  7. commit_ingestion_batch(p_id, p_token, p_jobs) ───┐              │
│                                                     │               │
│     ┌───────────────────────────────────────────────┘               │
│     ▼                                                               │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │  commit_ingestion_batch (SECURITY DEFINER, single txn)       │  │
│  │                                                              │  │
│  │  Validate: batch ≤100, lease token, board enabled,           │  │
│  │            per-element listing validation                     │  │
│  │                                                              │  │
│  │  For each job element:                                       │  │
│  │    a. UPSERT jobs (ON CONFLICT source, source_id)            │  │
│  │         → employer_name, title_normalized, location_country,  │  │
│  │           canonical_url, status, dedupe_key, content_hash,   │  │
│  │           first_discovered_at, last_fetched_at, ...          │  │
│  │                                                              │  │
│  │    b. UPSERT job_source_links (ON CONFLICT source_id,        │  │
│  │          source_job_id)                                       │  │
│  │         → from provenance[] array                             │  │
│  │           first_seen_at preserved, last_seen_at updated      │  │
│  │                                                              │  │
│  │    c. UPSERT job_enrichments (ON CONFLICT job_id,            │  │
│  │          content_hash)                                       │  │
│  │         → from enrichment object (description_hash)          │  │
│  │           provider, model, degraded, quality_ok, payload     │  │
│  │                                                              │  │
│  │  Any failure → entire transaction rolls back                  │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                     │
│  8. DLQ: record_ingestion_dead_letter (rejected listings)           │
│  9. Observability: record_source_ingestion_event (best-effort)     │
│ 10. finish_ingestion_task (lease release)                          │
└─────────────────────────────────────────────────────────────────────┘

Read path (SupabaseRecordStore):
  getBySourceJobId → jobs row
  getByCanonicalUrl → jobs row via canonical_url
  findCandidates → indexed lookup (employer, title, country)
  findBySourceBoard → keyset pagination over job_source_board_canonical
  Enrichment batch load → job_enrichments matched to current content_hash
```

## 5. Test Results

### Integration tests (new: `tests/ingestion-pipeline-complete.test.ts`)

**17 tests, all PASS**:

| Test | Category | Result |
|---|---|---|
| ALTER TABLE statements execute against jobs fixture (pg-mem) | DDL | PASS |
| No `security defineer` typo / invalid dollar tags | Contract | PASS |
| Function body validates provenance + enrichment fields | Contract | PASS |
| `toFlatJob` includes all job lifecycle columns | Mapping | PASS |
| `toFlatJob` includes provenance array with source link data | Mapping | PASS |
| `toFlatJob` includes enrichment when present | Mapping | PASS |
| First ingestion writes jobs with provenance | Pipeline | PASS |
| Duplicate ingestion from same source is idempotent | Pipeline | PASS |
| Same job from different sources merges provenance | Pipeline | PASS |
| Failed enrichment does not block job ingestion | Pipeline | PASS |
| Retried batches are idempotent — no duplicate jobs | Pipeline | PASS |
| DLQ records rejections; observability does not corrupt | Pipeline | PASS |
| Observability failure does not corrupt batch commit | Pipeline | PASS |
| Batch commit failure marks task as failed | Pipeline | PASS |
| Provenance is complete after ingestion | Read/write | PASS |
| Enrichment is null when no adapter provided | Read/write | PASS |
| Multiple sources referencing one job have consistent dedupe_key | Read/write | PASS |

### Full test suite

| Check | Result |
|---|---|
| **vitest** | **131 files / 2098 tests PASS** (prior sprint: 2081; +17 new) |
| **TypeScript** (`tsc --noEmit`) | **0 errors** |
| **ESLint** | **0 errors** (0 new warnings) |
| **Next.js build** | **SUCCESS** |
| **Migration-contract tests** | **68 tests PASS** (mission12-job-schema, mission12-rpc, source-ingestion-events, staging-migration-compatibility) |

### Test classification

- **pg-mem DDL execution**: The ALTER TABLE and CREATE INDEX statements are executed against a real in-memory PostgreSQL engine. This validates SQL syntax and column creation.
- **Worker/pipeline tests**: Use mock DB clients (not a live database). These verify the payload mapping, dedup logic, enrichment handling, DLQ behavior, and observability resilience.
- **NOT a live hosted database integration test**: No migrations were applied to Supabase. The RPC function body is validated structurally (contract tests) and via pg-mem DDL execution, but plpgsql function execution is not supported by pg-mem.

## 6. Remaining Limitations

1. **Migrations not applied**: The new migration (`2026112133500_ingestion_batch_provenance.sql`) and the prior sprint's migrations (`2026112133300`, `2026112133400`) have **not been applied to Supabase**. They exist as local files only. Applying them requires a controlled staging deployment (per the prior readiness verdict).
2. **No live database integration**: The RPC function body has not been executed against a real PostgreSQL database. pg-mem validates DDL execution and structural contracts, but does not support plpgsql function body execution. The transactional behavior (atomic rollback on partial failure) is enforced by PostgreSQL's default transaction semantics but has not been tested against a live instance.
3. **pg-mem limitations**: pg-mem does not support `ALTER TABLE ADD COLUMN` with `IF NOT EXISTS` in all versions, partial indexes, RLS, or plpgsql function bodies. The DDL test uses a simplified fixture that validates column creation but not all PostgreSQL-specific features.
4. **RLS not tested**: Row Level Security policies on `job_source_links` and `job_enrichments` are validated structurally but not behaviorally (pg-mem does not enforce RLS).
5. **Concurrent ingestion**: The worker processes tasks serially within a single `runMission12Ingestion` call. True concurrent ingestion (multiple workers claiming tasks simultaneously) is protected by the lease mechanism but has not been tested with a live database.

## 7. Git Commits and Working-Tree Status

**Branch**: `arena/260b01b3-meridian` (`pr_open`)

| Commit | Description |
|---|---|
| `ccff463` | **MERIDIAN: complete ingestion data pipeline** — new migration, `toFlatJob` extension, 17 integration tests |
| `99017ee` | Initial commit (base) |

**Working-tree status**: Clean. All changes committed.

**Files changed/added in this sprint**:
- `supabase/migrations/2026112133500_ingestion_batch_provenance.sql` — new migration (226 lines)
- `src/lib/jobs/worker.ts` — `toFlatJob` extended to emit provenance + enrichment + lifecycle columns
- `tests/ingestion-pipeline-complete.test.ts` — 17 integration tests (745 lines)

**Verdict**: The ingestion data pipeline is **complete and verified** at the local/contract level. The schema, write path, read path, and RPC contract are all consistent. The migration is ready for controlled staging deployment (pending the prior readiness sprint's verdict: READY FOR CONTROLLED STAGING DEPLOYMENT). No further ingestion-related work is required.
