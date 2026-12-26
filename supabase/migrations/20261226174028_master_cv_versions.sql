create table public.master_cv_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  content text not null check (length(content) between 1 and 30000),
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  source_profile_updated_at timestamptz,
  source_entry_count smallint not null default 0 check (source_entry_count between 0 and 50),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  unique (user_id, version_number),
  unique (id, user_id)
);
create index master_cv_versions_user_created_idx
  on public.master_cv_versions(user_id, created_at desc, version_number desc);
alter table public.master_cv_versions enable row level security;
create policy master_cv_versions_read_own
  on public.master_cv_versions for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on table public.master_cv_versions from anon, authenticated;
grant select on table public.master_cv_versions to authenticated;

create or replace function public.create_master_cv_version(
  p_content text,
  p_content_sha256 text,
  p_source_profile_updated_at timestamptz,
  p_source_entry_count smallint
) returns table(id uuid, version_number integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  next_version integer;
  created_id uuid;
begin
  if uid is null then raise exception 'authentication required'; end if;
  if p_content is null or length(p_content) < 1 or length(p_content) > 30000 then
    raise exception 'invalid master CV content';
  end if;
  if p_content_sha256 is null or p_content_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid master CV hash';
  end if;
  if p_source_entry_count is null or p_source_entry_count < 0 or p_source_entry_count > 50 then
    raise exception 'invalid source entry count';
  end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select coalesce(max(v.version_number), 0) + 1
    into next_version
    from public.master_cv_versions as v
    where v.user_id = uid;
  insert into public.master_cv_versions(
    user_id, version_number, content, content_sha256,
    source_profile_updated_at, source_entry_count
  ) values (
    uid, next_version, p_content, p_content_sha256,
    p_source_profile_updated_at, p_source_entry_count
  ) returning master_cv_versions.id into created_id;
  return query select created_id, next_version;
end;
$$;
revoke all on function public.create_master_cv_version(text, text, timestamptz, smallint) from public;
grant execute on function public.create_master_cv_version(text, text, timestamptz, smallint) to authenticated;

create or replace function public.approve_master_cv_version(
  p_id uuid,
  p_expected_version integer,
  p_expected_sha256 text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cv public.master_cv_versions%rowtype;
begin
  if uid is null then return 'invalid'; end if;
  select * into cv
    from public.master_cv_versions
    where id = p_id and user_id = uid
    for update;
  if not found then return 'not_found'; end if;
  if cv.version_number is distinct from p_expected_version
     or cv.content_sha256 is distinct from p_expected_sha256 then
    return 'stale_version';
  end if;
  update public.master_cv_versions
    set approved_at = coalesce(approved_at, clock_timestamp())
    where id = p_id and user_id = uid;
  return 'approved';
end;
$$;
revoke all on function public.approve_master_cv_version(uuid, integer, text) from public;
grant execute on function public.approve_master_cv_version(uuid, integer, text) to authenticated;
