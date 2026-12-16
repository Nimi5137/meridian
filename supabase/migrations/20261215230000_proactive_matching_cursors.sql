begin;

create table if not exists public.proactive_match_cursors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_job_discovered_at timestamptz not null default (clock_timestamp() - interval '7 days'),
  last_job_id uuid,
  last_profile_updated_at timestamptz,
  next_run_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_expires_at timestamptz,
  consecutive_failures integer not null default 0 check (consecutive_failures >= 0),
  updated_at timestamptz not null default clock_timestamp()
);

create index if not exists proactive_match_cursors_due_idx
  on public.proactive_match_cursors(next_run_at, lease_expires_at, updated_at);

alter table public.proactive_match_cursors enable row level security;
revoke all on public.proactive_match_cursors from public, anon, authenticated;
grant select, insert, update, delete on public.proactive_match_cursors to service_role;

create or replace function public.claim_proactive_match_users(
  p_limit integer default 10,
  p_lease_seconds integer default 600
)
returns table (
  user_id uuid,
  last_job_discovered_at timestamptz,
  last_job_id uuid,
  last_profile_updated_at timestamptz,
  lease_token uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  limit_users integer := least(greatest(coalesce(p_limit,10),1),20);
  lease_seconds integer := least(greatest(coalesce(p_lease_seconds,600),60),1800);
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  insert into public.proactive_match_cursors(user_id,last_job_discovered_at)
  select
    p.user_id,
    clock_timestamp() - interval '7 days'
  from public.profiles p
  left join public.notification_preferences np on np.user_id=p.user_id
  where coalesce(np.match_alerts,true)=true
    and (
      exists (
        select 1 from public.profile_field_sources pfs
        where pfs.user_id=p.user_id
          and pfs.field in ('summary','skills','headline','location','languages','licenses','certifications','work_authorization','employment_preferences','salary_expectations','career_goals','additional_qualifications','desired_roles','work_preferences')
          and pfs.review_state='accepted'
          and pfs.verification_level in ('user_confirmed','independently_verified')
      )
      or exists (
        select 1 from public.career_entries ce
        where ce.user_id=p.user_id
          and ce.review_state='accepted'
          and ce.verification_level in ('user_confirmed','independently_verified')
      )
    )
  on conflict on constraint proactive_match_cursors_pkey do nothing;

  return query
  with due as (
    select c.user_id
    from public.proactive_match_cursors c
    join public.profiles p on p.user_id=c.user_id
    left join public.notification_preferences np on np.user_id=c.user_id
    where coalesce(np.match_alerts,true)=true
      and c.next_run_at <= clock_timestamp()
      and (c.lease_expires_at is null or c.lease_expires_at <= clock_timestamp())
      and (
        exists (
          select 1 from public.profile_field_sources pfs
          where pfs.user_id=p.user_id
            and pfs.field in ('summary','skills','headline','location','languages','licenses','certifications','work_authorization','employment_preferences','salary_expectations','career_goals','additional_qualifications','desired_roles','work_preferences')
            and pfs.review_state='accepted'
            and pfs.verification_level in ('user_confirmed','independently_verified')
        )
        or exists (
          select 1 from public.career_entries ce
          where ce.user_id=p.user_id
            and ce.review_state='accepted'
            and ce.verification_level in ('user_confirmed','independently_verified')
        )
      )
    order by c.next_run_at,c.updated_at
    limit limit_users
    for update of c skip locked
  ), claimed as (
    update public.proactive_match_cursors c
    set lease_token=gen_random_uuid(),
        lease_expires_at=clock_timestamp() + make_interval(secs=>lease_seconds),
        next_run_at=clock_timestamp() + make_interval(secs=>lease_seconds),
        updated_at=clock_timestamp()
    from due
    where c.user_id=due.user_id
    returning c.user_id,c.last_job_discovered_at,c.last_job_id,c.last_profile_updated_at,c.lease_token
  )
  select claimed.user_id,claimed.last_job_discovered_at,claimed.last_job_id,claimed.last_profile_updated_at,claimed.lease_token
  from claimed;
end;
$$;

revoke all on function public.claim_proactive_match_users(integer,integer) from public, anon, authenticated;
grant execute on function public.claim_proactive_match_users(integer,integer) to service_role;

create or replace function public.get_proactive_matching_jobs(
  p_since timestamptz,
  p_last_job_id uuid default null,
  p_limit integer default 100
)
returns table (
  id uuid,
  title text,
  company text,
  location text,
  source text,
  description text,
  discovered_at timestamptz,
  last_verified_at timestamptz,
  listing_snapshot_hash text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  page_size integer := least(greatest(coalesce(p_limit,100),1),200);
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;

  return query
  select j.id,j.title,j.company,j.location,j.source,j.description,
         j.discovered_at,j.last_verified_at,j.listing_snapshot_hash
  from public.jobs j
  where j.active=true
    and j.status='ACTIVE_VERIFIED'
    and j.last_verified_at is not null
    and j.listing_snapshot_hash is not null
    and (
      (p_last_job_id is null and j.discovered_at >= coalesce(p_since,clock_timestamp()-interval '7 days'))
      or (
        p_last_job_id is not null
        and (
          j.discovered_at > p_since
          or (j.discovered_at = p_since and j.id > p_last_job_id)
        )
      )
    )
  order by j.discovered_at,j.id
  limit page_size;
end;
$$;

revoke all on function public.get_proactive_matching_jobs(timestamptz,uuid,integer) from public, anon, authenticated;
grant execute on function public.get_proactive_matching_jobs(timestamptz,uuid,integer) to service_role;

create or replace function public.finish_proactive_match_user(
  p_user_id uuid,
  p_lease_token uuid,
  p_last_job_discovered_at timestamptz,
  p_last_job_id uuid,
  p_profile_updated_at timestamptz,
  p_success boolean,
  p_advance_cursor boolean default true
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  if p_user_id is null or p_lease_token is null then
    return false;
  end if;

  update public.proactive_match_cursors
  set last_job_discovered_at = case
        when p_advance_cursor then greatest(
          last_job_discovered_at,
          coalesce(p_last_job_discovered_at,last_job_discovered_at)
        )
        else last_job_discovered_at
      end,
      last_job_id = case
        when p_advance_cursor then p_last_job_id
        else last_job_id
      end,
      last_profile_updated_at = case
        when p_advance_cursor then coalesce(p_profile_updated_at,last_profile_updated_at)
        else last_profile_updated_at
      end,
      next_run_at = clock_timestamp() + case
        when p_success then interval '15 minutes'
        else interval '5 minutes'
      end,
      lease_token = null,
      lease_expires_at = null,
      consecutive_failures = case
        when p_success then 0
        else least(consecutive_failures + 1,20)
      end,
      updated_at = clock_timestamp()
  where user_id=p_user_id
    and lease_token=p_lease_token
    and lease_expires_at > clock_timestamp();

  return found;
end;
$$;

revoke all on function public.finish_proactive_match_user(uuid,uuid,timestamptz,uuid,timestamptz,boolean,boolean) from public, anon, authenticated;
grant execute on function public.finish_proactive_match_user(uuid,uuid,timestamptz,uuid,timestamptz,boolean,boolean) to service_role;

commit;
