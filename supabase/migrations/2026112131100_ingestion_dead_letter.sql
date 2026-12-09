-- Meridian ingestion dead-letter queue (DLQ).
--
-- Additive migration. The Mission012 ingestion worker processes batches of
-- listings through normalize → dedupe → lifecycle → commit. Records that fail
-- validation or lifecycle processing are currently counted as "rejected" but
-- are not persisted, so an operator cannot inspect or replay them. This
-- migration adds a dead-letter queue: every rejected record is written here
-- (sanitized — no raw description text) so failures are observable and
-- replayable without re-fetching the provider board.
--
-- The DLQ is append-only and user-scoped is NOT applicable (it is an
-- operational table). Reads are restricted to authenticated + service_role;
-- writes go through the SECURITY DEFINER record_ingestion_dead_letter RPC so
-- the worker (which runs with the caller's auth context) can append without
-- exposing the table to arbitrary client inserts.

create table public.ingestion_dead_letters (
  id uuid primary key default gen_random_uuid(),
  task_id uuid,
  source text not null check(length(source) between 1 and 64),
  board text not null check(length(board) between 1 and 100),
  company text not null check(length(company) between 1 and 200),
  reason text not null check(length(reason) between 1 and 400),
  /** Sanitized payload: source_job_id, canonical_url, title only. No description. */
  payload jsonb not null default '{}'::jsonb,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create index on public.ingestion_dead_letters (created_at);
create index on public.ingestion_dead_letters (source, board, created_at);
create index on public.ingestion_dead_letters (resolved);

alter table public.ingestion_dead_letters enable row level security;

-- Read policy: authenticated users can read the DLQ for observability. The
-- table holds no personal data (only sanitized listing metadata), but it is
-- still an operational surface; restrict to authenticated + service_role.
create policy ingestion_dlq_read on public.ingestion_dead_letters
  for select to authenticated using (true);

-- Append a dead-letter entry. SECURITY DEFINER so the worker (running under
-- the caller's auth.uid()) can record rejections without a direct table
-- grant. The payload is validated: only source_job_id, canonical_url, and
-- title are accepted (description text is never stored).
create function public.record_ingestion_dead_letter(
  p_task_id uuid,
  p_source text,
  p_board text,
  p_company text,
  p_reason text,
  p_payload jsonb
) returns uuid
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  result uuid;
begin
  if uid is null then
    return null;
  end if;
  if p_source is null or p_board is null or p_company is null or p_reason is null then
    return null;
  end if;
  if length(p_source) > 64 or length(p_board) > 100 or length(p_company) > 200 or length(p_reason) > 400 then
    return null;
  end if;
  -- Sanitize the payload: keep only source_job_id, canonical_url, title.
  -- Any description or free-text field is dropped so no listing content is
  -- persisted in the DLQ.
  insert into public.ingestion_dead_letters(
    task_id, source, board, company, reason, payload, resolved
  ) values (
    p_task_id, p_source, p_board, p_company, p_reason,
    jsonb_build_object(
      'source_job_id', coalesce(p_payload->>'source_job_id', ''),
      'canonical_url', coalesce(p_payload->>'canonical_url', ''),
      'title', coalesce(p_payload->>'title', '')
    ),
    false
  ) returning id into result;
  return result;
end $$;

-- Mark a dead-letter entry resolved (operator action after inspection).
create function public.resolve_ingestion_dead_letter(p_id uuid) returns boolean
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or p_id is null then return false; end if;
  update public.ingestion_dead_letters
  set resolved = true
  where id = p_id;
  return found;
end $$;

revoke all on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) from public;
grant execute on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) to authenticated;

revoke all on function public.resolve_ingestion_dead_letter(uuid) from public;
grant execute on function public.resolve_ingestion_dead_letter(uuid) to authenticated;

grant select on public.ingestion_dead_letters to authenticated;
grant select on public.ingestion_dead_letters to service_role;
