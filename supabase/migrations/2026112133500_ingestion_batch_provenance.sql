-- Meridian ingestion batch commit with provenance and enrichment.
--
-- The previous `commit_ingestion_batch` RPC wrote only to the `jobs` table.
-- The Mission012 pipeline produces `JobRecord`s that carry provenance links
-- (job_source_links) and enrichment state (job_enrichments). Without writing
-- these, the ingestion pipeline is incomplete: cross-source deduplication,
-- provenance retrieval, and enrichment tracking all silently lose data.
--
-- This migration:
--   1. Adds the lifecycle/identity columns to `jobs` that the store's read
--      path expects (canonical_url, status, dedupe_key, content_hash, etc.).
--   2. Replaces `commit_ingestion_batch` with a transactional version that
--      writes jobs, source links, and enrichments in a single transaction.
--
-- All three writes are atomic: a partially committed batch rolls back entirely.
-- Lease-token protections are preserved. Idempotent: re-running the same batch
-- produces the same state (upsert on composite keys).

-- --- Step 1: Add missing columns to jobs ---

alter table public.jobs add column if not exists employer_name text not null default '';
alter table public.jobs add column if not exists title_normalized text not null default '';
alter table public.jobs add column if not exists location_country text not null default '';
alter table public.jobs add column if not exists canonical_url text not null default '';
alter table public.jobs add column if not exists status text not null default 'ACTIVE_UNVERIFIED'
  check (status in ('ACTIVE_VERIFIED', 'ACTIVE_UNVERIFIED', 'STALE', 'CLOSED', 'EXPIRED', 'SOURCE_UNAVAILABLE', 'REJECTED'));
alter table public.jobs add column if not exists first_discovered_at timestamptz;
alter table public.jobs add column if not exists last_fetched_at timestamptz;
alter table public.jobs add column if not exists last_changed_at timestamptz;
alter table public.jobs add column if not exists next_verification_at timestamptz;
alter table public.jobs add column if not exists closure_evidence text;
alter table public.jobs add column if not exists miss_count integer not null default 0 check (miss_count >= 0);
alter table public.jobs add column if not exists source_updated_at timestamptz;
alter table public.jobs add column if not exists dedupe_key text not null default '';
alter table public.jobs add column if not exists content_hash text;

-- Indexes for the read path
create index if not exists jobs_canonical_url_idx on public.jobs (canonical_url) where canonical_url <> '';
create index if not exists jobs_dedupe_key_idx on public.jobs (dedupe_key) where dedupe_key <> '';
create index if not exists jobs_status_idx on public.jobs (status);
create index if not exists jobs_content_hash_idx on public.jobs (content_hash) where content_hash is not null;

-- --- Step 2: Replace commit_ingestion_batch with transactional version ---

create or replace function public.commit_ingestion_batch(
  p_id uuid,
  p_token uuid,
  p_jobs jsonb
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  task public.ingestion_tasks%rowtype;
  board_row public.job_boards%rowtype;
  n integer := 0;
  job_elem jsonb;
  job_id uuid;
  prov_elem jsonb;
  enr jsonb;
  dedupe_key_text text;
  content_hash_text text;
begin
  -- Validate batch shape
  if jsonb_typeof(p_jobs) is distinct from 'array' or jsonb_array_length(p_jobs) > 100 then
    raise exception 'Invalid batch';
  end if;

  -- Lease validation (preserves existing protections)
  select * into task from public.ingestion_tasks
    where id = p_id and status = 'running' and lease_token = p_token for update;
  if not found or task.lease_until is null or task.lease_until <= clock_timestamp() then
    raise exception 'Lease lost';
  end if;

  select * into board_row from public.job_boards where id = task.board_id and enabled;
  if not found then
    raise exception 'Board disabled';
  end if;

  -- Validate all job objects (same checks as before + new fields)
  if exists (
    select 1 from jsonb_array_elements(p_jobs) j
    where jsonb_typeof(j) is distinct from 'object'
      or j->>'source' is distinct from board_row.source
      or left(coalesce(j->>'source_id',''), length(board_row.board)+1) <> board_row.board||':'
      or length(coalesce(j->>'source_id','')) > 4096
      or length(coalesce(j->>'title','')) not between 1 and 500
      or length(coalesce(j->>'company','')) not between 1 and 200
      or length(coalesce(j->>'location','')) > 1000
      or length(coalesce(j->>'description','')) > 1000000
      or coalesce(j->>'listing_url','') !~ '^https://'
  ) then
    raise exception 'Invalid listing';
  end if;

  -- Process each job in the batch. All writes are in the same transaction
  -- (the function is SECURITY DEFINER and runs in a single transaction by
  -- default in PL/pgSQL). If any statement fails, the entire batch rolls back.
  for job_elem in select * from jsonb_array_elements(p_jobs) loop
    -- Upsert the canonical job row (all lifecycle + identity columns)
    insert into public.jobs (
      source, source_id, title, company, employer_name, title_normalized,
      location_country, location, description, listing_url, canonical_url,
      published_at, discovered_at, last_verified_at, active, status,
      first_discovered_at, last_fetched_at, last_changed_at,
      next_verification_at, closure_evidence, miss_count, source_updated_at,
      dedupe_key, content_hash
    ) values (
      job_elem->>'source', job_elem->>'source_id',
      job_elem->>'title', job_elem->>'company',
      coalesce(job_elem->>'employer_name', job_elem->>'company', ''),
      coalesce(job_elem->>'title_normalized', ''),
      coalesce(job_elem->>'location_country', ''),
      coalesce(job_elem->>'location', ''),
      coalesce(job_elem->>'description', ''),
      job_elem->>'listing_url',
      coalesce(job_elem->>'canonical_url', ''),
      job_elem->>'published_at'::timestamptz,
      coalesce(job_elem->>'discovered_at'::timestamptz, now()),
      job_elem->>'last_verified_at'::timestamptz,
      coalesce(job_elem->>'active', true),
      coalesce(job_elem->>'status', 'ACTIVE_UNVERIFIED'),
      job_elem->>'first_discovered_at'::timestamptz,
      job_elem->>'last_fetched_at'::timestamptz,
      job_elem->>'last_changed_at'::timestamptz,
      job_elem->>'next_verification_at'::timestamptz,
      job_elem->>'closure_evidence',
      coalesce((job_elem->>'miss_count')::integer, 0),
      job_elem->>'source_updated_at'::timestamptz,
      coalesce(job_elem->>'dedupe_key', ''),
      nullif(job_elem->>'content_hash', '')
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
      last_verified_at = excluded.last_verified_at,
      active = excluded.active,
      status = excluded.status,
      first_discovered_at = coalesce(excluded.first_discovered_at, public.jobs.first_discovered_at),
      last_fetched_at = excluded.last_fetched_at,
      last_changed_at = excluded.last_changed_at,
      next_verification_at = excluded.next_verification_at,
      closure_evidence = excluded.closure_evidence,
      miss_count = excluded.miss_count,
      source_updated_at = excluded.source_updated_at,
      dedupe_key = excluded.dedupe_key,
      content_hash = excluded.content_hash
    returning id into job_id;

    -- Write provenance links (upsert: preserve first_seen_at, update last_seen_at)
    for prov_elem in select * from jsonb_array_elements(coalesce(job_elem->'provenance', '[]'::jsonb)) loop
      insert into public.job_source_links (
        job_id, source_id, source_job_id, board, canonical_url, original_url,
        first_seen_at, last_seen_at
      ) values (
        job_id,
        prov_elem->>'source_id',
        prov_elem->>'source_job_id',
        prov_elem->>'board',
        coalesce(prov_elem->>'canonical_url', ''),
        coalesce(prov_elem->>'original_url', ''),
        prov_elem->>'first_seen_at'::timestamptz,
        prov_elem->>'last_seen_at'::timestamptz
      )
      on conflict (source_id, source_job_id) do update set
        board = excluded.board,
        canonical_url = excluded.canonical_url,
        original_url = excluded.original_url,
        last_seen_at = excluded.last_seen_at;
    end loop;

    -- Write enrichment (upsert on job_id + content_hash).
    -- Store the FULL enrichment object (metadata + output fields) as the
    -- payload, matching the direct SupabaseRecordStore write path which
    -- stores the complete record. This preserves skills, seniority,
    -- requirements, and all other schema-defined enrichment fields.
    enr := job_elem->'enrichment';
    if enr is not null and jsonb_typeof(enr) = 'object' then
      -- Only persist enrichment when a content_hash is present (matching the
      -- store's read path which matches by content_hash)
      content_hash_text := enr->>'description_hash';
      if content_hash_text is not null and length(content_hash_text) > 0 then
        insert into public.job_enrichments (
          job_id, content_hash, provider, model, degraded, quality_ok, payload, enriched_at
        ) values (
          job_id,
          content_hash_text,
          coalesce(enr->>'provider', ''),
          coalesce(enr->>'model', ''),
          coalesce((enr->>'degraded')::boolean, false),
          not coalesce((enr->>'degraded')::boolean, false),
          enr,
          coalesce(enr->>'enriched_at'::timestamptz, now())
        )
        on conflict (job_id, content_hash) do update set
          provider = excluded.provider,
          model = excluded.model,
          degraded = excluded.degraded,
          quality_ok = excluded.quality_ok,
          payload = excluded.payload,
          enriched_at = excluded.enriched_at;
      end if;
    end if;

    n := n + 1;
  end loop;

  return n;
end $$;

-- Preserve the existing grants (service_role only)
revoke all on function public.commit_ingestion_batch(uuid, uuid, jsonb) from public;
grant execute on function public.commit_ingestion_batch(uuid, uuid, jsonb) to service_role;
