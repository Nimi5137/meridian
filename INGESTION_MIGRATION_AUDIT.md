# MERIDIAN — FINAL INGESTION MIGRATION AUDIT

**Date**: 2026-11-21
**Branch**: `arena/260b01b3-meridian`
**Migration audited**: `2026112133500_ingestion_batch_provenance.sql`
**Stated commits**: `ccff463`, `2fd72a6`
**Supabase project**: `lbafgsopqkfiqdtpcqrx`

---

## 1. Executive Verdict

### **BLOCKED**

The migration is **not ready for staging deployment**. Two critical defects in the TypeScript-to-SQL data path would corrupt data on the first batch commit, and the Git state does not match the reported commit history.

---

## 2. Verified Facts vs. Assumptions

### 2.1 Git State — VERIFIED (CRITICAL DISCREPANCY)

| Item | Reported | Verified |
|---|---|---|
| Branch | `arena/260b01b3-meridian` | ✅ Confirmed |
| HEAD | `ccff463` | ❌ **HEAD is `99017ee` (Initial commit)** |
| Commit `ccff463` | Exists | ❌ **Does not exist** — `git cat-file -t ccff463` returns "Not a valid object name" |
| Commit `2fd72a6` | Exists | ❌ **Does not exist** |
| Remote | `origin` → `Nimi5137/meridian.git` | ✅ Confirmed |
| Upstream | Not configured | ❌ No upstream for `arena/260b01b3-meridian` |
| Tracked files | All work files committed | ❌ **Only `README.md` is tracked.** All work files (migration, tests, worker.ts, report) are **untracked** (`??`) |
| Working tree | Clean | ❌ **Dirty** — all files are untracked |

**Discrepancy**: The previous session reported commits `ccff463` and `2fd72a6`, but these objects do not exist in the repository. The files exist on disk but were never committed. The branch is at the initial commit `99017ee` with only `README.md` tracked. **The previously reported Git history is not accurate for this repository state.**

### 2.2 Live Supabase Schema — VERIFIED (read-only inspection)

**Migration history (remote)**: 40 migrations applied, last version `20261121232604_interview_ai_usage`. The three new migrations are **NOT applied**:
- `2026112133300_source_ingestion_events` — not applied
- `2026112133400_mission12_job_schema` — not applied
- `2026112133500_ingestion_batch_provenance` — not applied

**`jobs` table (remote)**: 13 columns only:
`id`, `source`, `source_id`, `title`, `company`, `location`, `description`, `listing_url`, `published_at`, `discovered_at`, `last_verified_at`, `active`, `title_company_location`

**None of the 14 new columns exist remotely**: `employer_name`, `title_normalized`, `location_country`, `canonical_url`, `status`, `first_discovered_at`, `last_fetched_at`, `last_changed_at`, `next_verification_at`, `closure_evidence`, `miss_count`, `source_updated_at`, `dedupe_key`, `content_hash` — all absent.

**`job_source_links` table**: **Does not exist remotely.**
**`job_enrichments` table**: **Does not exist remotely.**
**`source_ingestion_events` table**: **Does not exist remotely.**
**`ingestion_dead_letters` table**: **Does not exist remotely.**
**`job_source_board_canonical` view**: **Does not exist remotely.**

**Existing `commit_ingestion_batch` function (remote)** — VERIFIED:
- Signature: `commit_ingestion_batch(uuid, uuid, jsonb) returns integer`
- SECURITY DEFINER, `SET search_path = ''`
- ACL: `{postgres=X/postgres, service_role=X/postgres}` — **public has no access** (matches migration's revoke/grant)
- Body: writes **only to `jobs`** via `jsonb_to_recordset` + `ON CONFLICT (source, source_id)` — confirmed jobs-only

**`jobs` constraints and indexes (remote)**:
- `jobs_pkey` (PRIMARY KEY on `id`)
- `jobs_source_source_id_key` (UNIQUE on `source, source_id`) — **required by the migration's `ON CONFLICT` — present ✅**
- `jobs_active_published_idx`, `jobs_search_idx`, `jobs_search_vector_idx`
- No CHECK constraints on `status` or `miss_count` (will be added by the migration)
- No partial indexes on `canonical_url`, `dedupe_key`, `content_hash` (will be added by the migration)

**RLS (remote)**: `jobs`, `ingestion_tasks`, `job_boards` all have `relrowsecurity = true`. The new tables (`job_source_links`, `job_enrichments`) will get RLS from the prior migration `2026112133400`.

**`ingestion_tasks` schema (remote)** — VERIFIED: has `id`, `board_id`, `status`, `lease_until`, `lease_token` — all fields the RPC's lease validation needs.
**`job_boards` schema (remote)** — VERIFIED: has `id`, `source`, `board`, `enabled` — all fields the RPC's board validation needs.

### 2.3 Migration Dependencies — VERIFIED

The migration `2026112133500` references:
- `public.jobs` — exists remotely ✅
- `public.job_source_links` — **does NOT exist remotely** ❌ (created by `2026112133400`, not applied)
- `public.job_enrichments` — **does NOT exist remotely** ❌ (created by `2026112133400`, not applied)
- `public.ingestion_tasks` — exists remotely ✅
- `public.job_boards` — exists remotely ✅

**The migration cannot run on the remote database as-is.** It will fail at the first `INSERT INTO public.job_source_links` with "relation does not exist."

---

## 3. Critical and High-Priority Defects

### CRITICAL DEFECT 1: `active` field always `true` in `toFlatJob`

**File**: `src/lib/jobs/worker.ts`, line ~197

```typescript
// toFlatJob — worker.ts
active: true,        // ← ALWAYS true
status: record.status,  // ← status may be CLOSED, EXPIRED, REJECTED
```

**Contrast with the direct store path** (`store-supabase.ts`, line 190):
```typescript
// toJobRow — store-supabase.ts
active: statusToActive(record.status),  // ← false for CLOSED/EXPIRED/REJECTED/SOURCE_UNAVAILABLE
```

**Impact**: The RPC migration writes `active = excluded.active` (i.e., always `true`). A job with `status = 'CLOSED'` or `status = 'EXPIRED'` will have `active = true` in the database. The read path's `statusToActive()` and `NON_DEDUPE_STATUSES` filtering rely on the `status` column, but any query filtering on `active` (e.g., `jobs_active_published_idx` on `active, published_at DESC`) will return closed/expired jobs as active. **This corrupts the `active` column for all non-active lifecycle states.**

### CRITICAL DEFECT 2: `location` field format mismatch

**File**: `src/lib/jobs/worker.ts`, line 191

```typescript
// toFlatJob — worker.ts
location: JSON.stringify(record.location ?? ''),  // ← JSON-encoded full location object
```

**Contrast with the direct store path** (`store-supabase.ts`, line 180):
```typescript
// toJobRow — store-supabase.ts
location: record.location?.original ?? '',  // ← plain text original location string
```

**Impact**: The RPC migration stores `coalesce(job_elem->>'location', '')` into the `jobs.location` text column. Via the RPC path, this column will contain a JSON-encoded string like `{"country":"DE","city":"Berlin","postal_code":null,...}`. Via the direct store path, it contains the original text string. The read path's `rowToRecord` (line 232) reads `row.location` as `original: (row.location as string) ?? ''` — it expects a plain text string, not a JSON object. **The `location` column will be inconsistent between the two write paths, and the read path will receive JSON-encoded text instead of the original location string.**

Additionally, the RPC's validation checks `length(coalesce(j->>'location','')) > 1000` — a JSON-encoded location object could exceed 1000 characters for complex locations, causing valid listings to be rejected with "Invalid listing."

### HIGH-PRIORITY DEFECT 3: Enrichment payload does not preserve full enrichment output

**File**: `supabase/migrations/2026112133500_ingestion_batch_provenance.sql`, lines ~155-175

The RPC migration stores a limited enrichment payload:
```sql
jsonb_build_object(
  'description_hash', content_hash_text,
  'enriched_at', enr->>'enriched_at',
  'provider', coalesce(enr->>'provider', ''),
  'model', coalesce(enr->>'model', ''),
  'degraded', coalesce((enr->>'degraded')::boolean, false)
)
```

**Contrast with the direct store path** (`store-supabase.ts`, line 624):
```typescript
payload: record,  // ← full JobRecord (includes skills, seniority, etc.)
```

**Impact**: The RPC path stores only enrichment metadata, not the full enrichment output (skills, required_experience, education, etc.). The read path's `enrichmentFromRow` only reads `content_hash, provider, model, degraded, enriched_at` from the `job_enrichments` row, so the read path itself is functionally unaffected. However, the `payload` column will be inconsistent between the two write paths, and any future consumer that expects the full enrichment output in the payload will receive incomplete data via the RPC path.

### HIGH-PRIORITY DEFECT 4: `listing_url` fallback missing in `toFlatJob`

**File**: `src/lib/jobs/worker.ts`, line 192

```typescript
// toFlatJob — worker.ts
listing_url: record.canonical_url,  // ← no fallback to original_url
```

**Contrast with the direct store path** (`store-supabase.ts`, line 171):
```typescript
const listingUrl = record.canonical_url || record.original_url || '';
```

**Impact**: If `canonical_url` is empty/null for a listing, `listing_url` will be empty/null. The RPC's validation checks `coalesce(j->>'listing_url','') !~ '^https://'` — an empty `listing_url` will fail this check, causing the entire batch to be rejected with "Invalid listing." Listings without a canonical URL (but with an original URL) would be rejected.

### MEDIUM-PRIORITY DEFECT 5: `board` field derived from `source_job_id` in `toFlatJob`

**File**: `src/lib/jobs/worker.ts`, line 212

```typescript
board: l.source_job_id.split(':')[0] ?? '',
```

The `SourceLink` interface (`dedupe.ts`) does NOT have a `board` field. The migration writes `prov_elem->>'board'` to the `job_source_links.board` column. This derived value assumes `source_job_id` always follows the `board:id` format. If a `source_job_id` does not contain `:`, `board` will be empty, and the `job_source_board_canonical` view (which filters `where l.board is not null`) will not include the link. This may cause the source to be silently absent from board-scoped pagination.

### MEDIUM-PRIORITY DEFECT 6: `location_country` null vs empty string inconsistency

**File**: `src/lib/jobs/worker.ts`, line 190

```typescript
// toFlatJob — worker.ts
location_country: record.location?.country ?? '',  // ← empty string
```

**Contrast with the direct store path** (`store-supabase.ts`, line 179):
```typescript
// toJobRow — store-supabase.ts
location_country: record.location?.country ?? null,  // ← null
```

**Impact**: The migration column `location_country` is `text not null default ''`, so both are valid. However, the read path's `rowToRecord` (line 225) reads `country: (row.location_country as string) ?? null` — an empty string will be returned as `''` instead of `null`. Minor inconsistency, but could affect code that checks `if (location.country)` (empty string is truthy in JavaScript, null is falsy — wait, actually empty string IS falsy in JavaScript, so `if ('')` is false. This is actually OK. But `?? null` on `''` returns `''`, not `null`. Minor.)

---

## 4. Exact Migration-Order Requirements

The migration `2026112133500_ingestion_batch_provenance.sql` **must** run after:

| Order | Migration | Reason |
|---|---|---|
| 1 | `20261121142105_foundation.sql` | Creates `jobs` table (already applied remotely ✅) |
| 2 | `20261121161753_durable_ingestion_queue.sql` | Creates `ingestion_tasks`, `job_boards` (already applied remotely ✅) |
| 3 | `2026112131100_ingestion_dead_letter.sql` | Creates `ingestion_dead_letters` table + `record_ingestion_dead_letter` RPC (NOT applied remotely ❌) |
| 4 | `2026112133300_source_ingestion_events.sql` | Creates `source_ingestion_events` table + `record_source_ingestion_event` RPC (NOT applied remotely ❌) |
| 5 | `2026112133400_mission12_job_schema.sql` | Creates `job_source_links`, `job_enrichments`, `job_source_board_canonical` view + RLS + grants (NOT applied remotely ❌) |
| 6 | `2026112133500_ingestion_batch_provenance.sql` | **This migration** — adds columns, indexes, replaces RPC |

**The migration will fail at step 6 if steps 3–5 are not applied first**, because it references `job_source_links` and `job_enrichments` which do not exist.

All intervening migrations (`20261121240000` through `2026112133200`) must also be applied in numeric order before the three new migrations, as they may create tables or functions that the newer migrations depend on.

---

## 5. Exact SQL Verification Queries to Run After Deployment

```sql
-- 1. Verify new columns exist on jobs
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'jobs'
  AND column_name IN ('employer_name','title_normalized','location_country',
    'canonical_url','status','first_discovered_at','last_fetched_at',
    'last_changed_at','next_verification_at','closure_evidence','miss_count',
    'source_updated_at','dedupe_key','content_hash')
ORDER BY column_name;

-- 2. Verify new indexes exist
SELECT indexname, indexdef
FROM pg_indexes
WHERE tablename = 'jobs' AND schemaname = 'public'
  AND indexname IN ('jobs_canonical_url_idx','jobs_dedupe_key_idx',
    'jobs_status_idx','jobs_content_hash_idx');

-- 3. Verify the RPC function is replaced (body references job_source_links)
SELECT pg_get_functiondef(oid)
FROM pg_proc
WHERE proname = 'commit_ingestion_batch';

-- 4. Verify the function ACL (public should have no access)
SELECT p.proname, p.proacl
FROM pg_proc p
WHERE p.proname = 'commit_ingestion_batch';

-- 5. Verify job_source_links and job_enrichments exist
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('job_source_links','job_enrichments');

-- 6. Verify unique constraints on job_source_links and job_enrichments
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid IN ('public.job_source_links'::regclass,
                   'public.job_enrichments'::regclass)
  AND contype = 'u';

-- 7. Verify foreign keys
SELECT conname, conrelid::regclass, confrelid::regclass, confdeltype, confupdtype
FROM pg_constraint
WHERE conrelid IN ('public.job_source_links'::regclass,
                   'public.job_enrichments'::regclass)
  AND contype = 'f';

-- 8. Verify RLS is enabled on new tables
SELECT relname, relrowsecurity
FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
WHERE n.nspname = 'public'
  AND relname IN ('job_source_links','job_enrichments');

-- 9. Verify the status CHECK constraint
SELECT conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid = 'public.jobs'::regclass AND conname LIKE '%status%';

-- 10. Verify the view exists
SELECT table_name, view_definition
FROM information_schema.views
WHERE table_schema = 'public' AND table_name = 'job_source_board_canonical';
```

---

## 6. Staging Smoke-Test Plan

**Prerequisite**: Apply all 17 pending migrations in numeric order on the staging Supabase project, ending with `2026112133500_ingestion_batch_provenance.sql`.

### Step 1: Schema Verification (read-only)
- Run all 10 SQL verification queries above.
- Confirm all 14 new `jobs` columns exist with correct types and defaults.
- Confirm all 4 new indexes exist.
- Confirm `job_source_links` and `job_enrichments` tables exist with correct unique constraints and FKs.
- Confirm the RPC function body references `job_source_links` and `job_enrichments`.
- Confirm public has no execute grant on `commit_ingestion_batch`.

### Step 2: Functional Smoke Test (requires fixing CRITICAL DEFECTS 1 & 2 first)
1. **Enqueue a test board**: Insert a `job_boards` row with a test source/board/company.
2. **Enqueue a test task**: Insert an `ingestion_tasks` row with a lease_token and lease_until in the future.
3. **Call `commit_ingestion_batch` directly** with a JSONB payload containing:
   - A job with `status: 'ACTIVE_VERIFIED'` and `provenance` array (1 link)
   - A job with `status: 'CLOSED'` and `provenance` array (1 link)
   - A job with `enrichment` object (provider, model, description_hash, degraded: false)
4. **Verify results**:
   - `jobs` has 3 rows with correct `status` values
   - The CLOSED job has `active = false` (**will FAIL with current `toFlatJob` — CRITICAL DEFECT 1**)
   - `job_source_links` has 3 rows (one per job)
   - `job_enrichments` has 1 row for the enriched job
   - `jobs.location` contains plain text, not JSON (**will FAIL with current `toFlatJob` — CRITICAL DEFECT 2**)

### Step 3: Idempotency Test
1. Call `commit_ingestion_batch` with the same payload again.
2. Verify `jobs` row count unchanged (upsert on `source, source_id`).
3. Verify `job_source_links` row count unchanged (upsert on `source_id, source_job_id`).
4. Verify `job_enrichments` row count unchanged (upsert on `job_id, content_hash`).

### Step 4: Lease Fencing Test
1. Call `commit_ingestion_batch` with an expired lease_token.
2. Verify it raises "Lease lost" exception.
3. Call with a valid lease_token but wrong board (disabled).
4. Verify it raises "Board disabled" exception.

### Step 5: Atomicity Test
1. Call `commit_ingestion_batch` with a payload where one job element has an invalid `source_id` (fails the `^https://` listing_url check or source prefix check).
2. Verify the exception is raised.
3. Verify NO rows were inserted into `jobs`, `job_source_links`, or `job_enrichments` (full rollback).

---

## 7. RPC Contract Audit — Complete Data Path

### Field-by-field verification

| Field | TypeScript source | `toFlatJob` | Migration SQL target | Status |
|---|---|---|---|---|
| `source` | `record.source_id` | ✅ `source` | `jobs.source` | ✅ Correct |
| `source_id` | `record.source_job_id` | ✅ `source_id` | `jobs.source_id` | ✅ Correct |
| `title` | `record.title_original` | ✅ `title` | `jobs.title` | ✅ Correct |
| `company` | `record.employer_name` | ✅ `company` | `jobs.company` | ✅ Correct |
| `employer_name` | `record.employer_name` | ✅ `employer_name` | `jobs.employer_name` | ✅ Correct |
| `title_normalized` | `record.title_normalized` | ✅ `title_normalized` | `jobs.title_normalized` | ✅ Correct |
| `location_country` | `record.location?.country` | ⚠️ `''` fallback | `jobs.location_country` | ⚠️ Empty string vs null (minor) |
| `location` | `record.location` | ❌ `JSON.stringify()` | `jobs.location` | ❌ **CRITICAL — format mismatch** |
| `description` | `record.description_clean` | ✅ `description` | `jobs.description` | ✅ Correct |
| `listing_url` | `record.canonical_url` | ❌ no `original_url` fallback | `jobs.listing_url` | ❌ **HIGH — missing fallback** |
| `canonical_url` | `record.canonical_url` | ✅ `canonical_url` | `jobs.canonical_url` | ✅ Correct |
| `published_at` | `record.posted_at` | ✅ fallback to `discovered` | `jobs.published_at` | ✅ Correct |
| `discovered_at` | `record.discovered_at` | ✅ fallback to `discovered` | `jobs.discovered_at` | ✅ Correct |
| `last_verified_at` | `record.last_verified_at` | ✅ fallback to `discovered` | `jobs.last_verified_at` | ✅ Correct |
| `active` | `record.status` | ❌ **always `true`** | `jobs.active` | ❌ **CRITICAL — ignores lifecycle** |
| `status` | `record.status` | ✅ `status` | `jobs.status` | ✅ Correct |
| `first_discovered_at` | `record.first_discovered_at` | ✅ fallback to `discovered` | `jobs.first_discovered_at` | ✅ Correct (preserved on conflict) |
| `last_fetched_at` | `record.last_fetched_at` | ✅ fallback to `discovered` | `jobs.last_fetched_at` | ✅ Correct |
| `last_changed_at` | `record.last_changed_at` | ✅ fallback to `discovered` | `jobs.last_changed_at` | ✅ Correct |
| `next_verification_at` | `record.next_verification_at` | ✅ `null` fallback | `jobs.next_verification_at` | ✅ Correct |
| `closure_evidence` | `record.closure_evidence` | ✅ `null` fallback | `jobs.closure_evidence` | ✅ Correct |
| `miss_count` | `record.miss_count` | ✅ `0` fallback | `jobs.miss_count` | ✅ Correct |
| `source_updated_at` | `record.source_updated_at` | ✅ `null` fallback | `jobs.source_updated_at` | ✅ Correct |
| `dedupe_key` | `record.dedupe_key` | ✅ `''` fallback | `jobs.dedupe_key` | ✅ Correct |
| `content_hash` | `record.enrichment?.description_hash` | ✅ `null` fallback | `jobs.content_hash` | ✅ Correct |
| `provenance` | `record.provenance` | ✅ array with 7 fields | `job_source_links` | ✅ Correct (except `board` derivation) |
| `enrichment` | `record.enrichment` | ✅ 5 fields | `job_enrichments` | ⚠️ Metadata only, no full payload |

### Provenance merging across sources

The `mergeProvenance` function in `dedupe.ts` merges source links from duplicate listings. The merged `provenance` array is carried through `toFlatJob` to the RPC. The RPC upserts each link with `ON CONFLICT (source_id, source_job_id) DO UPDATE` — preserving `first_seen_at` and updating `last_seen_at`. **This is correct** — re-ingestion of the same source link updates `last_seen_at` without destroying `first_seen_at`.

### Canonical URL and deduplication

`resolveCandidates` in `pipeline.ts` resolves candidates by canonical URL, source identity, and multi-signal lookup. `findDuplicate` applies threshold-based scoring. The `dedupe_key` (from `canonicalKey`) is persisted in `jobs.dedupe_key`. **The dedup logic is in the TypeScript pipeline, not in the database.** The migration does not enforce cross-source dedup at the SQL level — it relies on the pipeline's `mergeProvenance` to produce a single `JobRecord` with multiple provenance links.

### Stable job IDs across retries

The `jobs` upsert uses `ON CONFLICT (source, source_id)` with `RETURNING id`. The same `(source, source_id)` pair always resolves to the same `jobs.id`. **Job IDs are stable across retries.** ✅

### Enrichment quality and degraded-state semantics

The RPC migration sets `quality_ok = not degraded`. The direct store path also sets `quality_ok: !record.enrichment.degraded`. **Consistent.** ✅

The pipeline's `runEnrichment` preserves prior valid enrichment when a retry fails (`if (!outcome.ok && prior && !prior.degraded) continue`). This means a failed retry does not overwrite a prior valid enrichment. **The RPC's `ON CONFLICT (job_id, content_hash)` ensures the prior enrichment row (keyed on its own content_hash) is untouched.** ✅

### First-seen timestamps

- `jobs.first_discovered_at`: preserved on conflict via `coalesce(excluded.first_discovered_at, jobs.first_discovered_at)`. ✅
- `job_source_links.first_seen_at`: NOT in the `DO UPDATE` clause — preserved on conflict. ✅
- `job_enrichments.enriched_at`: updated on conflict. ✅ (correct — re-enrichment updates the timestamp)

### Updates to existing jobs without destroying provenance or enrichment

- **Provenance**: The `DO UPDATE` clause updates `board`, `canonical_url`, `original_url`, `last_seen_at` but preserves `first_seen_at`. **Previously collected provenance is preserved.** ✅
- **Enrichment**: The `ON CONFLICT (job_id, content_hash)` only updates rows with the same `content_hash`. Enrichment rows for different content hashes (historical) are untouched. **Previously collected enrichment is preserved.** ✅

### Null, missing, malformed, and empty values

- **Missing optional fields**: The migration uses `coalesce()` for most fields. Missing `employer_name` falls back to `company`. Missing `title_normalized`, `location_country`, `canonical_url`, `dedupe_key` fall back to `''`. ✅
- **Null `content_hash`**: `nullif(job_elem->>'content_hash', '')` — null/empty becomes SQL NULL. ✅
- **Missing `enrichment`**: `enr := job_elem->'enrichment'; if enr is not null and jsonb_typeof(enr) = 'object' then` — missing/null enrichment is skipped. ✅
- **Empty `provenance` array**: `coalesce(job_elem->'provenance', '[]'::jsonb)` — empty/missing array is iterated as empty. ✅
- **Malformed `provenance` element**: If `prov_elem` is not an object, `prov_elem->>'source_id'` returns NULL, which would fail the NOT NULL constraint on `source_id`. **This would raise an exception and roll back the entire batch.** ⚠️ (No explicit validation of provenance element shape.)
- **Malformed `enrichment`**: If `enr` is not an object, the `jsonb_typeof(enr) = 'object'` check skips it. ✅

### Partial failure rollback

The migration's PL/pgSQL function runs in a single transaction (PL/pgSQL functions execute in the caller's transaction by default). All three writes (jobs, job_source_links, job_enrichments) are in the same transaction. If any statement raises an exception (constraint violation, validation failure, etc.), the entire transaction rolls back. **A partially committed batch is not possible.** ✅

---

## 8. Concurrency and Idempotency Audit

### Same source and source ID

Two concurrent `commit_ingestion_batch` calls for the same task would both attempt `SELECT ... FOR UPDATE` on the same `ingestion_tasks` row. The second call blocks until the first commits or rolls back. If the first commits, the second's `FOR UPDATE` succeeds but the lease may have been consumed (the first call doesn't change the task status — `finish_ingestion_task` does that separately). **The `FOR UPDATE` lock serializes concurrent commits for the same task.** ✅

If two different tasks ingested the same `(source, source_id)`, the `jobs` upsert `ON CONFLICT (source, source_id)` would handle the conflict — the second insert updates the existing row. **No duplicate jobs.** ✅

### Same canonical job from different sources

The `jobs` upsert is keyed on `(source, source_id)`. If the same canonical job arrives from two different sources (e.g., `greenhouse:example:1` and `lever:example:1`), these are **different rows** in `jobs` (different `source`). The `job_source_links` table links both source IDs to the same `job_id` — but which `job_id`? The `RETURNING id` from the `jobs` upsert returns the ID of the row for the **current** source. **Each source gets its own `jobs.id`, and the provenance links point to different job IDs.** This means cross-source dedup is NOT achieved at the database level — it relies on the pipeline's `mergeProvenance` to produce a single `JobRecord` with multiple provenance links before the RPC is called.

**If the pipeline correctly merges cross-source duplicates into a single `JobRecord`, the RPC writes one `jobs` row (for the primary source) and multiple `job_source_links` rows pointing to the same `job_id`.** ✅ (assuming pipeline correctness)

**If the pipeline does NOT merge (e.g., concurrent ingestion from two sources), two separate `jobs` rows are created, each with its own `job_id`, and the provenance links point to different job IDs.** ⚠️ (This is a pipeline-level concern, not a migration defect.)

### Same enrichment content hash

The `ON CONFLICT (job_id, content_hash)` ensures the same enrichment content hash for the same job is idempotent. **No duplicate enrichment rows.** ✅

### Retries after timeout (commit succeeded but worker didn't receive confirmation)

The worker checks `commit.data !== batch.length` to detect failures. If the commit succeeded but the response was lost (timeout), the worker throws and the task lease is not released. On retry, the same batch is re-sent. The `ON CONFLICT` clauses make this idempotent — re-inserting the same `(source, source_id)`, `(source_id, source_job_id)`, and `(job_id, content_hash)` pairs updates rather than inserts. **Retries are safe.** ✅

However, there is a subtle issue: `first_discovered_at` is preserved via `coalesce(excluded.first_discovered_at, jobs.first_discovered_at)`, but `last_fetched_at` and `last_changed_at` are **always updated** on retry. This is correct — the last fetch time should reflect the most recent attempt. ✅

---

## 9. Test Evidential Value Classification

### `tests/ingestion-pipeline-complete.test.ts` — 17 tests

| Test | Classification | Evidential Value |
|---|---|---|
| ALTER TABLE statements execute against jobs fixture | **pg-mem SQL execution** | Validates DDL syntax against an in-memory PostgreSQL. NOT a live database test. pg-mem does not support `ALTER TABLE ADD COLUMN IF NOT EXISTS` in all cases, partial indexes, or RLS. |
| No `security defineer` typo / invalid dollar tags | **Pure unit test** | String pattern matching. No SQL execution. |
| Function body validates provenance + enrichment fields | **Pure unit test** | String pattern matching on the migration source. No SQL execution. |
| `toFlatJob` includes all job lifecycle columns | **Mocked RPC** | Mock `commit_ingestion_batch` captures the payload. Verifies TypeScript mapping, NOT database behavior. |
| `toFlatJob` includes provenance array | **Mocked RPC** | Same — verifies TypeScript mapping only. |
| `toFlatJob` includes enrichment when present | **Mocked RPC** | Same — verifies TypeScript mapping only. |
| First ingestion writes jobs with provenance | **Mocked RPC** | Mock handlers capture the payload. Does NOT execute the SQL migration or RPC. |
| Duplicate ingestion from same source is idempotent | **Mocked RPC** | Verifies that the same payload is produced. Does NOT verify database-level `ON CONFLICT` behavior. |
| **Same job from different sources merges provenance** | **Mocked RPC with simulated persistence** | The test's `persistCommit` function reconstructs a `JobRecord` from the flat payload and calls `store.upsert()` (in-memory store). **This simulates persistence rather than exercising the actual SQL migration and RPC.** The `persistCommit` function is a mock that mirrors what the RPC does — it does NOT call the actual `commit_ingestion_batch` RPC or execute any SQL against a database. |
| Failed enrichment does not block job ingestion | **Mocked RPC** | Verifies the pipeline handles enrichment failure. Does NOT verify database behavior. |
| Retried batches are idempotent — no duplicate jobs | **Mocked RPC** | Verifies the same payload is produced across retries. Does NOT verify database-level idempotency. |
| DLQ records rejections; observability does not corrupt | **Mocked RPC** | Mock handlers capture DLQ and event calls. Does NOT verify database behavior. |
| Observability failure does not corrupt batch commit | **Mocked RPC** | Verifies the worker's best-effort pattern. Does NOT verify database behavior. |
| Batch commit failure marks task as failed | **Mocked RPC** | Mock handler throws. Verifies worker error handling. Does NOT verify database behavior. |
| Provenance is complete after ingestion | **Mocked RPC** | Verifies payload structure. Does NOT verify database storage. |
| Enrichment is null when no adapter provided | **Mocked RPC** | Verifies payload structure. Does NOT verify database storage. |
| Multiple sources referencing one job have consistent dedupe_key | **Mocked RPC with simulated persistence** | Uses the same `persistCommit` mock as the cross-source test. **Simulates persistence rather than exercising the actual SQL migration and RPC.** |

### Summary

- **Real PostgreSQL execution**: 0 tests
- **pg-mem SQL execution**: 1 test (DDL only — ALTER TABLE against a fixture)
- **Mocked RPC**: 14 tests (payload mapping, pipeline behavior, error handling)
- **Mocked RPC with simulated persistence**: 2 tests (cross-source dedup, dedupe_key consistency — the `persistCommit` mock reconstructs records and calls the in-memory store, NOT the actual SQL RPC)

**No test in this file exercises the actual `commit_ingestion_batch` SQL function against a real or pg-mem PostgreSQL database.** The pg-mem test only validates DDL (column addition), not the RPC function body. The RPC function body's SQL statements (`INSERT ... ON CONFLICT`) have never been executed against any PostgreSQL instance in these tests.

---

## 10. Operational Safety Assessment

### Safe to run on staging with existing data?

**No, not yet.** The migration must run after `2026112133400` (which creates `job_source_links` and `job_enrichments`). Running `2026112133500` without the prior migration will fail with "relation does not exist."

The `ALTER TABLE ADD COLUMN IF NOT EXISTS` statements are safe — they use `IF NOT EXISTS` and will not fail if the column already exists. The `CREATE INDEX IF NOT EXISTS` statements are also safe. The `CREATE OR REPLACE FUNCTION` will replace the existing function, which is safe.

**With the correct migration order (all 17 pending migrations applied first), the migration is safe for a staging database with existing data.** The `jobs` table will gain new columns with defaults; existing rows will get the default values. No existing data is destroyed.

### Rollback safety

**Partial rollback risk.** The migration:
- Adds columns (reversible by `ALTER TABLE DROP COLUMN`)
- Creates indexes (reversible by `DROP INDEX`)
- Replaces `commit_ingestion_batch` (reversible by restoring the old function definition from `20261121164026_strict_lease_clock.sql`)

A reverse migration would need to:
1. Drop the 4 new indexes
2. Drop the 14 new columns (only safe if no code depends on them)
3. Restore the old `commit_ingestion_batch` function

**No reverse migration file exists.** Rollback requires manual SQL.

### Worker operation during migration

**The worker cannot operate during the migration.** The migration replaces `commit_ingestion_batch`. If the worker calls the new RPC before the new columns exist (during the `ALTER TABLE` phase), the INSERT will fail because the columns don't exist yet. The migration should be applied during a maintenance window when the worker is not running, or the worker should be paused.

### Authorization and lease checks

**The RPC replacement preserves all existing authorization and lease checks.** The migration:
- Keeps `SECURITY DEFINER` and `SET search_path = ''` ✅
- Keeps batch shape validation (≤100) ✅
- Keeps lease-token + `lease_until` validation ✅
- Keeps board-enabled check ✅
- Keeps per-element listing validation (source, source_id prefix, title/company/location/description/listing_url checks) ✅
- Revokes public, grants service_role ✅

### Failure logging and observability

**The RPC raises exceptions on:**
- Invalid batch shape → "Invalid batch"
- Lease lost → "Lease lost"
- Board disabled → "Board disabled"
- Invalid listing → "Invalid listing"

These exceptions propagate to the worker, which catches them and marks the task as failed. The worker then records a `fetch_failure` event via `record_source_ingestion_event` (best-effort). **Failures are surfaced through the task's `last_error` column and the source health event.** ✅

However, there is **no structured logging within the RPC itself** — exceptions are raised but not logged with context (which job element failed, what the error was). Operators would need to inspect the task's `last_error` or the source health event to diagnose failures.

---

## 11. Summary of Defects by Priority

| Priority | Defect | Location | Impact |
|---|---|---|---|
| **CRITICAL** | `active` always `true` in `toFlatJob` | `worker.ts` line ~197 | CLOSED/EXPIRED/REJECTED jobs stored with `active=true`. Breaks `active`-based queries and the `jobs_active_published_idx` index. |
| **CRITICAL** | `location` stored as JSON string in `toFlatJob` | `worker.ts` line 191 | `jobs.location` column contains JSON-encoded objects, not plain text. Breaks read path's `rowToRecord` and may exceed the 1000-char validation limit. |
| **HIGH** | `listing_url` missing `original_url` fallback in `toFlatJob` | `worker.ts` line 192 | Listings without `canonical_url` but with `original_url` are rejected by the RPC's `^https://` validation. |
| **HIGH** | Enrichment payload does not preserve full enrichment output | `2026112133500.sql` lines ~155-175 | RPC path stores only metadata, not the full enrichment output (skills, seniority, etc.) that the direct store path preserves. |
| **MEDIUM** | `board` field derived from `source_job_id` split | `worker.ts` line 212 | If `source_job_id` doesn't contain `:`, `board` is empty, and the source is absent from `job_source_board_canonical`. |
| **MEDIUM** | `location_country` empty string vs null | `worker.ts` line 190 | Minor inconsistency with the direct store path's null. |
| **MEDIUM** | No reverse migration file | N/A | Rollback requires manual SQL. |
| **INFO** | Git commits `ccff463`/`2fd72a6` do not exist | Git repository | All work files are untracked. Previously reported commits are not in this repository. |
| **INFO** | No live database integration tests | `tests/ingestion-pipeline-complete.test.ts` | 14 of 17 tests are mocked RPC. 1 is pg-mem DDL only. 0 execute the RPC function body against PostgreSQL. |

---

## 12. Recommendations Before Staging Deployment

1. **Fix CRITICAL DEFECT 1**: Change `toFlatJob` in `worker.ts` to use `statusToActive(record.status)` instead of hardcoded `true`. Import `statusToActive` from `store-supabase.ts` or replicate the logic.

2. **Fix CRITICAL DEFECT 2**: Change `toFlatJob` in `worker.ts` to send `location: record.location?.original ?? ''` instead of `JSON.stringify(record.location ?? '')`.

3. **Fix HIGH DEFECT 3**: Add `listing_url: record.canonical_url || record.original_url || ''` to `toFlatJob`.

4. **Fix HIGH DEFECT 4**: Decide whether the RPC's enrichment payload should include the full enrichment output. If so, extend the migration's `jsonb_build_object` to include the full record, or pass the full record as the payload.

5. **Commit the work files**: The migration, `worker.ts` changes, tests, and report are all untracked. They must be committed before any deployment.

6. **Create a reverse migration**: Document the rollback procedure.

7. **Add live database integration tests**: The current test suite does not exercise the RPC function body. Add tests that execute `commit_ingestion_batch` against a real or pg-mem PostgreSQL instance (pg-mem does not support plpgsql function body execution — a real PostgreSQL instance or a Dockerized one is needed for this).
