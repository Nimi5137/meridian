-- Meridian persisted job requirements.
--
-- Additive migration: a global, shared table holding the structured
-- requirements extracted from a job listing. Requirements are extracted
-- ONCE per job and reused across all candidates, so the same unchanged job
-- is never re-analyzed (and re-paid for) per user. The eligibility engine
-- reads these rows when available instead of re-extracting from the
-- description on every match.
--
-- The table is global (no user_id): job requirements are not personal data.
-- Authenticated users may read them (job listings are already globally
-- readable); writes go through a SECURITY DEFINER RPC so the service-role
-- ingestion/extraction path can maintain them without exposing a direct
-- write policy.

create table public.job_requirements (
  req_id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  category text not null default 'skill' check(category in ('skill','license','language','education','location','experience','constraint','responsibility','other')),
  text text not null check(length(text) between 1 and 2000),
  mandatory boolean not null default false,
  min_years integer,
  proficiency_level text,
  extraction_confidence numeric(4,3) not null default 1.000,
  source_snippet text,
  extracted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(extraction_confidence >= 0 and extraction_confidence <= 1)
);
create index job_requirements_job_idx on public.job_requirements(job_id);
create index job_requirements_category_idx on public.job_requirements(job_id, category, mandatory desc);
alter table public.job_requirements enable row level security;

-- Reads are global (job listings are public to authenticated users); no
-- write policies are granted directly to authenticated clients.
create policy job_requirement_read on public.job_requirements for select to authenticated using (true);
grant select on public.job_requirements to authenticated;

-- Replace the full requirement set for a job atomically. Called by the
-- extraction action/worker after validating the requirement array. The
-- description is untrusted input; the array is structurally validated in
-- the application layer before reaching this function.
create or replace function public.replace_job_requirements(p_job_id uuid, p_requirements jsonb) returns boolean
language plpgsql
security defineer
set search_path = ''
as $$
declare
  item jsonb;
  n integer;
begin
  if p_job_id is null or jsonb_typeof(p_requirements) is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(p_requirements) > 500 then
    return false;
  end if;
  if not exists (select 1 from public.jobs where id = p_job_id) then
    return false;
  end if;
  delete from public.job_requirements where job_id = p_job_id;
  foreach item in select jsonb_array_elements(p_requirements) do
    if jsonb_typeof(item->'text') is distinct from 'string' or length(item->>'text') not between 1 and 2000 then
      continue;
    end if;
    insert into public.job_requirements(
      job_id, category, text, mandatory, min_years, proficiency_level,
      extraction_confidence, source_snippet, extracted_at, updated_at
    ) values (
      p_job_id,
      coalesce(item->>'category','skill'),
      item->>'text',
      (item->>'mandatory')::boolean,
      case when item->>'min_years' is not null then (item->>'min_years')::integer end,
      item->>'proficiency_level',
      case when item->>'confidence' is not null then round((item->>'confidence')::numeric, 3) else 1.000 end,
      item->>'source_snippet',
      clock_timestamp(), clock_timestamp()
    );
  end loop;
  select count(*) into n from public.job_requirements where job_id = p_job_id;
  return n > 0;
end $$;
revoke all on function public.replace_job_requirements(uuid, jsonb) from public;
grant execute on function public.replace_job_requirements(uuid, jsonb) to authenticated;
