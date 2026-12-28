-- Persist dedicated posting/application URLs and add the scoped browser-assistant pairing.
-- Values are curated, source-specific fields only (e.g. salary hints, tags,
-- attribution and employer/source identifiers), not an unrestricted raw feed.

alter table public.jobs
  add column if not exists source_meta jsonb not null default '{}'::jsonb,
  add column if not exists posting_url text,
  add column if not exists application_url text;

DO $
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_posting_url_https_check' AND conrelid = 'public.jobs'::regclass) THEN
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_posting_url_https_check
      CHECK (posting_url IS NULL OR (length(posting_url) <= 4096 AND posting_url ~ '^https://'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'jobs_application_url_https_check' AND conrelid = 'public.jobs'::regclass) THEN
    ALTER TABLE public.jobs ADD CONSTRAINT jobs_application_url_https_check
      CHECK (application_url IS NULL OR (length(application_url) <= 4096 AND application_url ~ '^https://'));
  END IF;
END $;

-- Backfill the dedicated columns from the already-curated Headcount metadata.
UPDATE public.jobs
SET posting_url = coalesce(nullif(source_meta->>'original_posting_url', ''), listing_url),
    application_url = nullif(source_meta->>'application_url', '')
WHERE source = 'headcountlabs';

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
  canonical_job_id uuid;
  prov_elem jsonb;
  enr jsonb;
  content_hash_text text;
begin
  if jsonb_typeof(p_jobs) is distinct from 'array' or jsonb_array_length(p_jobs) > 100 then
    raise exception 'Invalid batch';
  end if;

  select * into task from public.ingestion_tasks
    where id = p_id and status = 'running' and lease_token = p_token for update;
  if not found or task.lease_until is null or task.lease_until <= clock_timestamp() then
    raise exception 'Lease lost';
  end if;

  select * into board_row from public.job_boards where id = task.board_id and enabled;
  if not found then
    raise exception 'Board disabled';
  end if;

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
      or (nullif(j->>'posting_url','') is not null and
          (length(j->>'posting_url') > 4096 or j->>'posting_url' !~ '^https://'))
      or (nullif(j->>'application_url','') is not null and
          (length(j->>'application_url') > 4096 or j->>'application_url' !~ '^https://'))
      or (j ? 'source_meta' and jsonb_typeof(j->'source_meta') is distinct from 'object')
  ) then
    raise exception 'Invalid listing';
  end if;

  for job_elem in select * from jsonb_array_elements(p_jobs) loop
    insert into public.jobs (
      source, source_id, title, company, employer_name, title_normalized,
      location_country, location, description, listing_url, posting_url, application_url, canonical_url,
      published_at, discovered_at, last_verified_at, active, status,
      first_discovered_at, last_fetched_at, last_changed_at,
      next_verification_at, closure_evidence, miss_count, source_updated_at,
      dedupe_key, content_hash, source_meta
    ) values (
      job_elem->>'source', job_elem->>'source_id',
      job_elem->>'title', job_elem->>'company',
      coalesce(job_elem->>'employer_name', job_elem->>'company', ''),
      coalesce(job_elem->>'title_normalized', ''),
      coalesce(job_elem->>'location_country', ''),
      coalesce(job_elem->>'location', ''),
      coalesce(job_elem->>'description', ''),
      job_elem->>'listing_url',
      coalesce(nullif(job_elem->>'posting_url', ''), job_elem->>'listing_url'),
      nullif(job_elem->>'application_url', ''),
      coalesce(job_elem->>'canonical_url', ''),
      (job_elem->>'published_at')::timestamptz,
      coalesce((job_elem->>'discovered_at')::timestamptz, now()),
      (job_elem->>'last_verified_at')::timestamptz,
      coalesce((job_elem->>'active')::boolean, true),
      coalesce(job_elem->>'status', 'ACTIVE_UNVERIFIED'),
      (job_elem->>'first_discovered_at')::timestamptz,
      (job_elem->>'last_fetched_at')::timestamptz,
      (job_elem->>'last_changed_at')::timestamptz,
      (job_elem->>'next_verification_at')::timestamptz,
      job_elem->>'closure_evidence',
      coalesce((job_elem->>'miss_count')::integer, 0),
      (job_elem->>'source_updated_at')::timestamptz,
      coalesce(job_elem->>'dedupe_key', ''),
      nullif(job_elem->>'content_hash', ''),
      coalesce(job_elem->'source_meta', '{}'::jsonb)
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
      posting_url = excluded.posting_url,
      application_url = excluded.application_url,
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
      content_hash = excluded.content_hash,
      source_meta = case
        when job_elem ? 'source_meta' then excluded.source_meta
        else public.jobs.source_meta
      end
    returning id into canonical_job_id;

    for prov_elem in select * from jsonb_array_elements(coalesce(job_elem->'provenance', '[]'::jsonb)) loop
      insert into public.job_source_links (
        job_id, source_id, source_job_id, board, canonical_url, original_url,
        first_seen_at, last_seen_at
      ) values (
        canonical_job_id,
        prov_elem->>'source_id',
        prov_elem->>'source_job_id',
        prov_elem->>'board',
        coalesce(prov_elem->>'canonical_url', ''),
        coalesce(prov_elem->>'original_url', ''),
        (prov_elem->>'first_seen_at')::timestamptz,
        (prov_elem->>'last_seen_at')::timestamptz
      )
      on conflict (source_id, source_job_id) do update set
        board = excluded.board,
        canonical_url = excluded.canonical_url,
        original_url = excluded.original_url,
        last_seen_at = excluded.last_seen_at;
    end loop;

    enr := job_elem->'enrichment';
    if enr is not null and jsonb_typeof(enr) = 'object' then
      content_hash_text := enr->>'description_hash';
      if content_hash_text is not null and length(content_hash_text) > 0 then
        insert into public.job_enrichments (
          job_id, content_hash, provider, model, degraded, quality_ok, payload, enriched_at
        ) values (
          canonical_job_id,
          content_hash_text,
          coalesce(enr->>'provider', ''),
          coalesce(enr->>'model', ''),
          coalesce((enr->>'degraded')::boolean, false),
          not coalesce((enr->>'degraded')::boolean, false),
          enr,
          coalesce((enr->>'enriched_at')::timestamptz, now())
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

revoke all on function public.commit_ingestion_batch(uuid, uuid, jsonb) from public;
grant execute on function public.commit_ingestion_batch(uuid, uuid, jsonb) to service_role;


-- Short-lived, application-scoped browser pairing. The browser extension can
-- request field suggestions only for the application URL the user selected.
-- No employer page HTML or entered form values are persisted.
CREATE TABLE IF NOT EXISTS public.application_agent_pairings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  target_url text NOT NULL CHECK (length(target_url) BETWEEN 1 AND 4096 AND target_url ~ '^https://'),
  expires_at timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count BETWEEN 0 AND 20),
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (application_id, user_id)
    REFERENCES public.applications(id, user_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS application_agent_pairings_owner_idx
  ON public.application_agent_pairings(user_id, application_id, expires_at DESC);

ALTER TABLE public.application_agent_pairings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.application_agent_pairings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.application_agent_pairings TO service_role;

CREATE OR REPLACE FUNCTION public.consume_application_agent_pairing(p_token_hash text)
RETURNS TABLE(pairing_id uuid, application_id uuid, user_id uuid, target_url text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $pairing$
BEGIN
  IF p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.application_agent_pairings p
  SET request_count = p.request_count + 1,
      last_used_at = clock_timestamp()
  WHERE p.token_hash = p_token_hash
    AND p.revoked_at IS NULL
    AND p.expires_at > clock_timestamp()
    AND p.request_count < 20
  RETURNING p.id, p.application_id, p.user_id, p.target_url;
END
$pairing$;

REVOKE ALL ON FUNCTION public.consume_application_agent_pairing(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_application_agent_pairing(text) TO service_role;

COMMENT ON TABLE public.application_agent_pairings IS
  'Hashed, short-lived, application-scoped browser-extension pairings. No external form content or entered form values are retained.';
