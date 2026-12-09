-- ============================================================================
-- MISSION012 PROPOSED MIGRATION — Global Job Discovery & Enrichment
-- ============================================================================
-- STATUS: PROPOSED — NOT APPLIED. This file is documentation only.
--
-- It is deliberately NOT placed under `supabase/migrations/` and must NOT be
-- applied to any hosted or local database as part of this mission. Reason: the
-- workspace's `supabase/migrations/` currently contains 40 files while the
-- historically approved baseline records 50 — an unresolved discrepancy. Editing
-- or adding files under `supabase/migrations/` would compound that discrepancy
-- and is explicitly out of scope.
--
-- This migration requires a SEPARATE, EXPLICIT governance review (schema change
-- approval, backup/rollback plan, and a reconciliation of the 40-vs-50 file
-- discrepancy) before it is ever applied. Application-side Mission012 code is
-- written against this proposed schema but is exercised only against safe local
-- fixtures and in-memory stores, never against the live database.
--
-- It is idempotent (uses IF NOT EXISTS / ON CONFLICT DO NOTHING / create or
-- replace) and additive; it does not alter existing columns or drop anything.
--
-- CORRECTION ROUND 2: this file now DEFINES the lease-fenced
-- `commit_ingestion_records` RPC that `runMission12Ingestion` calls. It is an
-- extension of the existing `commit_ingestion_batch` security model (security
-- definer, search_path locked, revoked from public, granted to service_role
-- only) and writes jobs + provenance + enrichment transactionally using the
-- REAL canonical `jobs.id` as the foreign key.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Freshness / lifecycle columns on the existing `jobs` table.
--    The current `jobs` row already has `active` (boolean) and basic
--    timestamps. These columns extend it to the Mission012 lifecycle model
--    without removing the existing `active` flag, which Mission007 search
--    relies on (`eq('active', true)`).
-- ---------------------------------------------------------------------------
ALTER TABLE "jobs"
  ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'ACTIVE_UNVERIFIED',
  ADD COLUMN IF NOT EXISTS "employer_name" text,
  ADD COLUMN IF NOT EXISTS "title_normalized" text,
  ADD COLUMN IF NOT EXISTS "location_country" text,
  ADD COLUMN IF NOT EXISTS "first_discovered_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_fetched_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_verified_active_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_changed_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "expires_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "next_verification_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "closure_evidence" text,
  ADD COLUMN IF NOT EXISTS "miss_count" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "source_updated_at" timestamptz;

-- Adaptive-verification index: cheap to scan for "what needs re-checking".
CREATE INDEX IF NOT EXISTS "jobs_next_verification_idx"
  ON "jobs" ("next_verification_at")
  WHERE "active" = true;

-- Staleness rollup index.
CREATE INDEX IF NOT EXISTS "jobs_status_active_idx"
  ON "jobs" ("status")
  WHERE "active" = true;

-- Candidate-lookup index for deduplication: multi-signal, bounded. Indexed on
-- the normalized signals the pipeline queries so candidate lookups never scan
-- the whole table.
CREATE INDEX IF NOT EXISTS "jobs_dedupe_signals_idx"
  ON "jobs" ("employer_name", "title_normalized");

-- ---------------------------------------------------------------------------
-- 2. Deduplication identity + provenance.
--    The base `jobs` table has only `listing_url`. We add a `canonical_url`
--    column (the dedup/canonical identity queried by `getByCanonicalUrl`), a
--    `dedupe_key` for deterministic lookups, and a `provenance` table for
--    multi-source traceability.
-- ---------------------------------------------------------------------------
ALTER TABLE "jobs"
  ADD COLUMN IF NOT EXISTS "dedupe_key" text,
  ADD COLUMN IF NOT EXISTS "canonical_url" text,
  ADD COLUMN IF NOT EXISTS "content_hash" text;

CREATE UNIQUE INDEX IF NOT EXISTS "jobs_dedupe_key_idx"
  ON "jobs" ("dedupe_key")
  WHERE "dedupe_key" IS NOT NULL;

-- Provenance: one row per (job, source) representation. A vacancy aggregated
-- from N sources has N provenance rows pointing at one `jobs` row.
CREATE TABLE IF NOT EXISTS "job_source_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
  "source_id" text NOT NULL,
  "source_job_id" text NOT NULL,
  "board" text,
  "canonical_url" text,
  "original_url" text,
  "first_seen_at" timestamptz NOT NULL DEFAULT now(),
  "last_seen_at" timestamptz NOT NULL DEFAULT now(),
  "fetched_at" timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS "job_source_links_identity_idx"
  ON "job_source_links" ("source_id", "source_job_id");

-- Exact source+board scoping for bounded, indexed board retrieval (avoids
-- unsafe LIKE prefix matching, since board ids may contain '_').
CREATE INDEX IF NOT EXISTS "job_source_links_source_board_idx"
  ON "job_source_links" ("source_id", "board", "source_job_id");

CREATE INDEX IF NOT EXISTS "job_source_links_job_idx"
  ON "job_source_links" ("job_id");

-- Distinct canonical (source_id, board, job_id) tuples for stable,
-- duplicate-free, memory-bounded paginated source-board retrieval.
--
-- A single canonical job (jobs.id) can be referenced by MULTIPLE
-- job_source_links rows for the same source+board (e.g. several source job
-- ids mapping to one vacancy). Paging job_source_links directly would yield
-- the same canonical job once per link row, i.e. across page boundaries.
-- This view collapses each canonical job to a single (source_id, board,
-- job_id) tuple at the database level, so each canonical job is retrieved
-- exactly once per source+board regardless of how many link rows it has.
-- DISTINCT is evaluated by PostgreSQL, so application memory stays bounded
-- (no application-side set of every job id for the whole board is needed).
CREATE OR REPLACE VIEW "job_source_board_canonical" AS
SELECT DISTINCT "source_id", "board", "job_id"
FROM "job_source_links";

-- ---------------------------------------------------------------------------
-- 3. Source registry + per-source health.
--    Extends the existing `job_boards` table (durable ingestion migration) with
--    quality/health tracking. Additive only.
-- ---------------------------------------------------------------------------
ALTER TABLE "job_boards"
  ADD COLUMN IF NOT EXISTS "adapter_id" text,
  ADD COLUMN IF NOT EXISTS "last_successful_crawl_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_failure_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_failure_reason" text,
  ADD COLUMN IF NOT EXISTS "consecutive_failures" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discovered_total" bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "new_total" bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "failed_total" bigint NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- 4. Enrichment artifacts.
--    Enriched structured fields live on a side table so the base `jobs` row
--    stays lean and enrichment can be re-run / versioned independently.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "job_enrichments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
  "content_hash" text NOT NULL,
  "model" text,
  "provider" text,
  "degraded" boolean NOT NULL DEFAULT false,
  "quality_ok" boolean,
  "enriched_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "job_enrichments_job_hash_idx"
  ON "job_enrichments" ("job_id", "content_hash");

-- JSONB column for the structured enrichment payload (skills, education,
-- salary, etc.). Kept as JSONB so schema can evolve without repeated ALTERs.
ALTER TABLE "job_enrichments"
  ADD COLUMN IF NOT EXISTS "payload" jsonb;

-- ---------------------------------------------------------------------------
-- 5. Observability: daily per-source snapshot (append-only).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "source_metrics_daily" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "source_id" text NOT NULL,
  "snapshot_date" date NOT NULL,
  "active_verified" integer NOT NULL DEFAULT 0,
  "active_unverified" integer NOT NULL DEFAULT 0,
  "stale" integer NOT NULL DEFAULT 0,
  "closed" integer NOT NULL DEFAULT 0,
  "expired" integer NOT NULL DEFAULT 0,
  "duplicate_rate" numeric(5,4),
  "enrichment_success_rate" numeric(5,4),
  "recorded_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("source_id", "snapshot_date")
);

-- ---------------------------------------------------------------------------
-- 5b. Source ingestion events (correction round 2).
--    Discrete, append-only fetch events per source+board. Lets observability
--    distinguish a complete crawl from a partial crawl, persist the last
--    successful complete crawl, and reset consecutive-failure counters only on
--    a successful COMPLETE crawl. Distinct from the `job_boards` rollup
--    columns, which are denormalized summaries.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "source_ingestion_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "board_id" uuid NOT NULL REFERENCES "job_boards"("id") ON DELETE CASCADE,
  "source_id" text NOT NULL,
  "board" text NOT NULL,
  "event" text NOT NULL check (event in ('fetch_success','fetch_failure','crawl_complete','crawl_partial')),
  "listings_fetched" integer NOT NULL DEFAULT 0,
  "listings_created" integer NOT NULL DEFAULT 0,
  "listings_merged" integer NOT NULL DEFAULT 0,
  "listings_rejected" integer NOT NULL DEFAULT 0,
  "error" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "source_ingestion_events_board_idx"
  ON "source_ingestion_events" ("board_id", "created_at");

-- ---------------------------------------------------------------------------
-- 6. Idempotent ingestion batch bookkeeping (extends the fenced-batch RPC).
--    Adds lifecycle-aware status to the existing `ingestion_tasks`.
-- ---------------------------------------------------------------------------
ALTER TABLE "ingestion_tasks"
  ADD COLUMN IF NOT EXISTS "listings_discovered" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "listings_created" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "listings_merged" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "listings_rejected" integer NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- 7. RLS: the existing `job_read` policy exposes rows where `active = true`.
--    Mission012 must keep closed/expired/rejected rows out of ordinary search
--    without changing the policy contract. No new policy is added here; the
--    application-side query layer excludes non-active statuses explicitly.
--    (Left unchanged — a new policy would require separate security review.)
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 8. Lease-fenced batch commit RPC (correction round 2 — REQUIRED).
--
-- `commit_ingestion_records(p_id, p_token, p_records)` is the persistence
-- entry point for `runMission12Ingestion`. It is the Mission012 counterpart of
-- the existing `commit_ingestion_batch` and inherits its security model:
-- `security definer`, `search_path` locked to '', revoked from `public`,
-- granted to `service_role` only — so no caller can bypass lease fencing.
--
-- Contract:
--   * Validates the task id + lease token against the currently claimed task
--     (status='running', lease_token=p_token) and rejects expired leases
--     (lease_until <= clock_timestamp()) — the strict lease clock.
--   * Validates the board is still enabled.
--   * Validates EVERY record before writing anything, so an invalid record can
--     never partially commit a batch (any exception rolls back the whole
--     function body — PL/pgSQL functions are atomic).
--   * Writes the entire batch transactionally: one `jobs` row per record
--     (upsert on the (source, source_id) identity), the provenance links, and
--     the enrichment row — all keyed on the REAL canonical `jobs.id` returned
--     by the upsert (never a dedupe key).
--   * Preserves idempotency: every write is an upsert keyed on a stable
--     identity, so re-committing the same batch is safe and yields the same
--     count.
--   * Returns the exact committed-record count (== the number of records in
--     the batch, since the body is atomic).
--   * Preserves source provenance and enrichment data, including provider/model
--     provenance and the degraded flag.
--   * Handles existing and new canonical records correctly: an existing
--     canonical is updated in place (same `jobs.id`), and cross-source
--     duplicates are merged by writing each source representation as a
--     provenance link pointing at the single canonical `jobs.id`.
-- ---------------------------------------------------------------------------
create or replace function public.commit_ingestion_records(p_id uuid, p_token uuid, p_records jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  task public.ingestion_tasks%rowtype;
  board_row public.job_boards%rowtype;
  rec jsonb;
  link jsonb;
  job_id uuid;
  n integer := 0;
begin
  if jsonb_typeof(p_records) is distinct from 'array'
     or jsonb_array_length(p_records) > 100 then
    raise exception 'Invalid batch';
  end if;

  -- Lease fence: the task must be running, hold this exact token, and the lease
  -- must not have expired. FOR UPDATE serializes concurrent committers.
  select * into task
    from public.ingestion_tasks
   where id = p_id and status = 'running' and lease_token = p_token
   for update;
  if not found or task.lease_until is null or task.lease_until <= clock_timestamp() then
    raise exception 'Lease lost';
  end if;

  select * into board_row
    from public.job_boards
   where id = task.board_id and enabled;
  if not found then
    raise exception 'Board disabled';
  end if;

  -- Validate every record up front. Any invalid record aborts before a single
  -- write, so a bad record cannot partially commit the batch.
  --
  -- CROSS-SOURCE DEDUP (correction round 3): a merged record retains its
  -- canonical identity from the ORIGINAL source while the currently claimed
  -- source is represented by an additional provenance link. So the record's
  -- top-level source_id is NOT required to equal the claimed source. Instead:
  --   * the record carries a valid canonical identity;
  --   * its provenance contains a valid representation for the CURRENTLY
  --     CLAIMED source+board (this is what authorizes the commit);
  --   * every provenance entry is independently validated structurally.
  -- A record from another canonical source is accepted when it legitimately
  -- carries provenance for the claimed source+board; a record with no such
  -- provenance (or forged/invalid provenance) is rejected, so provenance cannot
  -- be used to bypass source/board authorization.
  for rec in select * from jsonb_array_elements(p_records) loop
    if jsonb_typeof(rec) is distinct from 'object' then
      raise exception 'Invalid listing';
    end if;
    -- Canonical identity must be present and well-formed.
    if rec->>'source_id' is null
       or length(rec->>'source_id') > 64
       or rec->>'source_job_id' is null
       or length(coalesce(rec->>'source_job_id', '')) > 4096
       or length(coalesce(rec->>'title_original', '')) not between 1 and 500
       or length(coalesce(rec->>'employer_name', '')) not between 1 and 200
       or length(coalesce(rec->'location'->>'original', '')) > 1000
       or length(coalesce(rec->>'description_clean', '')) > 1000000
       or (rec->>'canonical_url' is not null
           and rec->>'canonical_url' <> ''
           and rec->>'canonical_url' !~ '^https://') then
      raise exception 'Invalid listing';
    end if;
    -- The record's provenance must contain a valid representation for the
    -- currently claimed source+board. This is the authorization check.
    if not exists (
      select 1
        from jsonb_array_elements(coalesce(rec->'provenance', jsonb_array())) l
       where l->>'source_id' = board_row.source
         and left(coalesce(l->>'source_job_id', ''),
                     length(board_row.board) + 1) = board_row.board || ':'
    ) then
      raise exception 'Record not authorized for this source/board';
    end if;
    -- Every provenance entry is independently validated structurally (source id,
    -- source job id, and canonical URL shape). Entries from other sources are
    -- valid as long as they are well-formed.
    for link in select * from jsonb_array_elements(
      coalesce(rec->'provenance', jsonb_array())
    ) loop
      if link->>'source_id' is null
         or length(link->>'source_id') > 64
         or link->>'source_job_id' is null
         or length(coalesce(link->>'source_job_id', '')) > 4096
         or (link->>'canonical_url' is not null
             and link->>'canonical_url' <> ''
             and link->>'canonical_url' !~ '^https://') then
        raise exception 'Invalid provenance';
      end if;
    end loop;
  end loop;

  -- Transactional write. The whole function body is one transaction: if any
  -- statement raises, every write below is rolled back (no partial commit).
  for rec in select * from jsonb_array_elements(p_records) loop
    -- Upsert the canonical jobs row and capture its REAL primary key.
    insert into public.jobs (
      source, source_id, title, company, employer_name, title_normalized,
      location_country, location, description, listing_url, canonical_url,
      published_at, discovered_at, last_verified_at, active,
      status, first_discovered_at, last_fetched_at, last_changed_at,
      next_verification_at, closure_evidence, miss_count, source_updated_at,
      dedupe_key, content_hash
    ) values (
      rec->>'source_id',
      rec->>'source_job_id',
      rec->>'title_original',
      rec->>'employer_name',
      rec->>'employer_name',
      rec->>'title_normalized',
      rec->'location'->>'country',
      coalesce(rec->'location'->>'original', ''),
      coalesce(rec->>'description_clean', ''),
      coalesce(nullif(rec->>'canonical_url', ''), rec->>'original_url', ''),
      nullif(rec->>'canonical_url', ''),
      (rec->>'posted_at')::timestamptz,
      coalesce((rec->>'discovered_at')::timestamptz, now()),
      (rec->>'last_verified_at')::timestamptz,
      coalesce(rec->>'status', 'ACTIVE_UNVERIFIED')
        not in ('CLOSED', 'EXPIRED', 'REJECTED', 'SOURCE_UNAVAILABLE'),
      coalesce(rec->>'status', 'ACTIVE_UNVERIFIED'),
      (rec->>'first_discovered_at')::timestamptz,
      (rec->>'last_fetched_at')::timestamptz,
      (rec->>'last_changed_at')::timestamptz,
      (rec->>'next_verification_at')::timestamptz,
      rec->>'closure_evidence',
      coalesce((rec->>'miss_count')::integer, 0),
      (rec->>'source_updated_at')::timestamptz,
      rec->>'dedupe_key',
      coalesce(rec->'enrichment'->>'description_hash', null)
    )
    on conflict (source, source_id) do update set
      title = excluded.title,
      company = excluded.company,
      employer_name = excluded.employer_name,
      title_normalized = excluded.title_normalized,
      location_country = excluded.location_country,
      location = excluded.location,
      description = excluded.description,
      listing_url = excluded.listing_url,
      canonical_url = excluded.canonical_url,
      published_at = excluded.published_at,
      discovered_at = excluded.discovered_at,
      last_verified_at = excluded.last_verified_at,
      active = excluded.active,
      status = excluded.status,
      first_discovered_at = excluded.first_discovered_at,
      last_fetched_at = excluded.last_fetched_at,
      last_changed_at = excluded.last_changed_at,
      next_verification_at = excluded.next_verification_at,
      closure_evidence = excluded.closure_evidence,
      miss_count = excluded.miss_count,
      source_updated_at = excluded.source_updated_at,
      dedupe_key = excluded.dedupe_key,
      content_hash = excluded.content_hash
    returning id into job_id;

    -- Provenance: each source representation links to the SAME canonical id.
    -- Cross-source duplicates therefore reference one canonical job id.
    for link in select * from jsonb_array_elements(
      coalesce(rec->'provenance', jsonb_array())
    ) loop
      insert into public.job_source_links (
        job_id, source_id, source_job_id, board, canonical_url, original_url,
        first_seen_at, last_seen_at
      ) values (
        job_id,
        link->>'source_id',
        link->>'source_job_id',
        split_part(link->>'source_job_id', ':', 1),
        link->>'canonical_url',
        link->>'original_url',
        coalesce((link->>'first_seen_at')::timestamptz, now()),
        coalesce((link->>'last_seen_at')::timestamptz, now())
      )
      on conflict (source_id, source_job_id) do update set
        job_id = excluded.job_id,
        board = excluded.board,
        canonical_url = excluded.canonical_url,
        original_url = excluded.original_url,
        first_seen_at = excluded.first_seen_at,
        last_seen_at = excluded.last_seen_at;
    end loop;

    -- Enrichment: persisted with the REAL canonical job id and the content hash
    -- so a re-enrichment of changed content is a new row while unchanged
    -- content is reused (idempotent upsert on (job_id, content_hash)).
    --
    -- CORRECTION ROUND 4: JSONB `null` is a JSON VALUE, not SQL NULL. The
    -- previous guard `if rec->'enrichment' is not null then` is TRUE for
    -- `"enrichment": null`, so it entered this block and inserted a NULL
    -- content_hash, violating job_enrichments.content_hash NOT NULL and
    -- rejecting the whole batch. Distinguish three cases with SQL semantics
    -- (NOT JavaScript truthiness):
    --   * SQL NULL (property absent)  -> skip;
    --   * JSONB `null`                -> skip;
    --   * a valid JSON object         -> persist (requires a content hash);
    --   * a malformed non-null value  -> raise BEFORE any write;
    --   * an object without a hash    -> raise BEFORE any write.
    if rec->'enrichment' is not null then
      if jsonb_typeof(rec->'enrichment') = 'null' then
        -- JSONB null: skip (it is not a valid enrichment object).
        null;
      elsif jsonb_typeof(rec->'enrichment') <> 'object' then
        -- Non-null, non-object (string, array, number, boolean): malformed.
        raise exception 'Invalid enrichment: expected a JSON object';
      elsif rec->'enrichment'->>'description_hash' is null
         or length(coalesce(rec->'enrichment'->>'description_hash', '')) = 0
         or length(coalesce(rec->'enrichment'->>'description_hash', '')) > 128 then
        -- Object present but the required content hash is missing/empty/oversized.
        raise exception 'Invalid enrichment: missing content hash';
      else
        insert into public.job_enrichments (
          job_id, content_hash, model, provider, degraded, quality_ok,
          payload, enriched_at
        ) values (
          job_id,
          rec->'enrichment'->>'description_hash',
          rec->'enrichment'->>'model',
          rec->'enrichment'->>'provider',
          coalesce((rec->'enrichment'->>'degraded')::boolean, false),
          not coalesce((rec->'enrichment'->>'degraded')::boolean, false),
          rec,
          coalesce((rec->'enrichment'->>'enriched_at')::timestamptz, now())
        )
        on conflict (job_id, content_hash) do update set
          model = excluded.model,
          provider = excluded.provider,
          degraded = excluded.degraded,
          quality_ok = excluded.quality_ok,
          payload = excluded.payload,
          enriched_at = excluded.enriched_at;
      end if;
    end if;

    n := n + 1;
  end loop;

  return n;
end;
$$;

revoke all on function public.commit_ingestion_records(uuid, uuid, jsonb) from public;
grant execute on function public.commit_ingestion_records(uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 9. Source health rollup helper (correction round 2).
--    Records a discrete ingestion event and updates the `job_boards` health
--    rollup. Called by the worker after each fetch attempt. Consecutive-failure
--    counters reset ONLY on a successful COMPLETE crawl, never on a partial
--    crawl, so a flapping source is not masked. The board is resolved by
--    (source, board) — the worker has these from the task claim. Security
--    definer, service_role only — same model as the rest of the ingestion
--    surface.
-- ---------------------------------------------------------------------------
create or replace function public.record_source_ingestion_event(
  p_source text, p_board text, p_event text,
  p_fetched integer, p_created integer, p_merged integer, p_rejected integer,
  p_error text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.job_boards%rowtype;
begin
  select * into b from public.job_boards where source = p_source and board = p_board;
  if not found then
    raise exception 'Unknown board';
  end if;
  insert into public.source_ingestion_events (
    board_id, source_id, board, event, listings_fetched, listings_created,
    listings_merged, listings_rejected, error
  ) values (
    b.id, p_source, p_board, p_event, p_fetched, p_created,
    p_merged, p_rejected, p_error
  );
  if p_event = 'crawl_complete' then
    update public.job_boards set
      last_successful_crawl_at = now(),
      last_failure_at = null,
      last_failure_reason = null,
      consecutive_failures = 0,
      discovered_total = discovered_total + p_fetched,
      new_total = new_total + p_created,
      failed_total = failed_total + p_rejected
    where id = b.id;
  elsif p_event = 'crawl_partial' then
    -- A partial crawl is not a success: keep the failure counters, but record
    -- the partial progress. Do not reset consecutive_failures.
    update public.job_boards set
      discovered_total = discovered_total + p_fetched,
      new_total = new_total + p_created,
      failed_total = failed_total + p_rejected
    where id = b.id;
  elsif p_event = 'fetch_success' then
    -- A successful fetch that did not complete a full crawl: record progress
    -- only. It is not a failure and must not advance consecutive_failures.
    update public.job_boards set
      discovered_total = discovered_total + p_fetched,
      new_total = new_total + p_created,
      failed_total = failed_total + p_rejected
    where id = b.id;
  else
    -- fetch_failure: a genuine failure. Count it and advance the consecutive
    -- failure counter (reset only by a full crawl_complete).
    update public.job_boards set
      last_failure_at = now(),
      last_failure_reason = left(coalesce(p_error, 'Fetch failed'), 200),
      consecutive_failures = consecutive_failures + 1
    where id = b.id;
  end if;
  return true;
end;
$$;

revoke all on function public.record_source_ingestion_event(text, text, text, integer, integer, integer, integer, text) from public;
grant execute on function public.record_source_ingestion_event(text, text, text, integer, integer, integer, integer, text) to service_role;

-- END OF PROPOSED MIGRATION — DO NOT APPLY WITHOUT GOVERNANCE REVIEW.
