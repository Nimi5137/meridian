-- Structured CV facts are stored as individual review items.
-- Items remain pending until the candidate explicitly accepts or rejects each one.
create table if not exists public.profile_import_items (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null references public.profile_imports(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  section text not null check (section in ('career_entry','language','license','certification','skill')),
  item_key text not null check (length(item_key) between 1 and 160),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  evidence_excerpt text not null check (length(evidence_excerpt) between 1 and 1200),
  confidence numeric not null check (confidence >= 0 and confidence <= 1),
  review_state text not null default 'pending'
    check (review_state in ('pending','accepted','rejected','duplicate')),
  matched_entry_id uuid references public.career_entries(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  applied_at timestamptz,
  unique (import_id, section, item_key)
);

create index if not exists profile_import_items_user_state_idx
  on public.profile_import_items(user_id, import_id, review_state, created_at);

alter table public.profile_import_items enable row level security;
revoke all on public.profile_import_items from anon, authenticated;
grant select on public.profile_import_items to authenticated;
grant all on public.profile_import_items to service_role;

create policy profile_import_items_read_own
  on public.profile_import_items for select to authenticated
  using (user_id = (select auth.uid()));

-- Structured CV import is the only trusted path that may preserve cv_import
-- provenance on career_entries. Ordinary authenticated writes remain manual.
create or replace function public.guard_career_entry_provenance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if current_user <> session_user
      and current_setting('meridian.allow_cv_import_fact', true) = 'on'
      and new.provenance_source = 'cv_import' then
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
    elsif tg_op = 'INSERT' then
      new.provenance_source := 'manual';
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.provenance_confidence := null;
      new.provenance_evidence := null;
    elsif
      new.kind is distinct from old.kind
      or new.title is distinct from old.title
      or new.organization is distinct from old.organization
      or new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or new.description is distinct from old.description
    then
      new.provenance_source := 'manual';
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.provenance_confidence := null;
      new.provenance_evidence := null;
    else
      new.provenance_source := old.provenance_source;
      new.review_state := old.review_state;
      new.verification_level := old.verification_level;
      new.provenance_confidence := old.provenance_confidence;
      new.provenance_evidence := old.provenance_evidence;
    end if;
  end if;
  return new;
end;
$$;

-- Preserve evidence/confidence only for the definer-controlled import accept path.
create or replace function public.guard_profile_field_source_provenance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if current_user <> session_user
      and current_setting('meridian.allow_cv_import_fact', true) = 'on'
      and new.source = 'cv_import' then
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
    elsif new.source = 'conversation_proposal'
      and new.field = 'languages'
      and current_setting('meridian.allow_language_proposal_acceptance', true) = 'on' then
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.confidence := null;
      new.evidence := null;
    elsif current_setting('meridian.allow_profile_field_confirmation', true) = 'on' then
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.confidence := null;
      new.evidence := null;
    else
      new.review_state := case
        when new.source in ('manual','cv_import') then 'accepted'
        else 'pending'
      end;
      new.verification_level := case
        when new.source in ('manual','cv_import') then 'user_confirmed'
        else 'unverified'
      end;
      new.confidence := null;
      new.evidence := null;
    end if;
  end if;
  return new;
end;
$$;

-- A scalar-only review cannot complete an import while structured facts remain.
create or replace function public.guard_profile_import_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'reviewed' and exists (
    select 1 from public.profile_import_items i
    where i.import_id = new.id and i.review_state = 'pending'
  ) then
    new.status := 'pending';
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists profile_import_completion_guard on public.profile_imports;
create trigger profile_import_completion_guard
before update of status, reviewed_at on public.profile_imports
for each row execute function public.guard_profile_import_completion();

create or replace function public.refresh_profile_import_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profile_imports i
  set status = case when exists (
        select 1 from public.profile_import_items pending
        where pending.import_id = new.import_id and pending.review_state = 'pending'
      ) then 'pending' else 'reviewed' end,
      reviewed_at = case when exists (
        select 1 from public.profile_import_items pending
        where pending.import_id = new.import_id and pending.review_state = 'pending'
      ) then null else clock_timestamp() end
  where i.id = new.import_id and i.user_id = new.user_id;
  return new;
end;
$$;

drop trigger if exists profile_import_items_refresh_status on public.profile_import_items;
create trigger profile_import_items_refresh_status
after update of review_state on public.profile_import_items
for each row
when (old.review_state is distinct from new.review_state)
execute function public.refresh_profile_import_completion();

create or replace function public.apply_profile_import_item(
  p_item_id uuid,
  p_expected timestamptz,
  p_action text,
  p_value jsonb default null
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  item public.profile_import_items%rowtype;
  import_row public.profile_imports%rowtype;
  profile_row public.profiles%rowtype;
  section_field text;
  fact_name text;
  fact_level text;
  fact_date date;
  fact_start date;
  fact_end date;
  next_value jsonb;
  source_evidence jsonb;
  new_entry uuid;
  is_confirmed boolean := false;
  fact_edited boolean := false;
begin
  if uid is null or p_item_id is null or p_action is null or p_action not in ('accept','reject') then
    return 'invalid';
  end if;

  select * into item
  from public.profile_import_items
  where id = p_item_id and user_id = uid
  for update;
  if not found or item.review_state <> 'pending' then return 'not_found'; end if;

  if p_action = 'reject' then
    update public.profile_import_items
    set review_state = 'rejected', reviewed_at = clock_timestamp()
    where id = item.id and user_id = uid;
    return 'rejected';
  end if;

  select * into import_row
  from public.profile_imports
  where id = item.import_id and user_id = uid;
  if not found then return 'not_found'; end if;

  select * into profile_row
  from public.profiles
  where user_id = uid
  for update;

  if found then
    if p_expected is null or profile_row.updated_at is distinct from p_expected then
      return 'changed';
    end if;
  elsif p_expected is not null then
    return 'changed';
  else
    insert into public.profiles(user_id, updated_at)
    values (uid, clock_timestamp())
    on conflict (user_id) do nothing;
    select * into profile_row from public.profiles where user_id = uid for update;
    if not found then return 'changed'; end if;
  end if;

  source_evidence := jsonb_build_object(
    'source_document_id', import_row.original_cv_id,
    'excerpt', item.evidence_excerpt
  );
  next_value := coalesce(p_value, item.payload);
  if jsonb_typeof(next_value) is distinct from 'object' then return 'invalid'; end if;

  if item.section = 'career_entry' then
    if coalesce(next_value->>'kind','') not in ('experience','education','project','certification','volunteering','award','publication')
      or length(btrim(coalesce(next_value->>'title',''))) not between 1 and 200
      or length(coalesce(next_value->>'organization','')) > 200
      or length(coalesce(next_value->>'description','')) > 6000 then
      return 'invalid';
    end if;
    begin
      fact_start := nullif(next_value->>'start_date','')::date;
      fact_end := nullif(next_value->>'end_date','')::date;
    exception when invalid_datetime_format or datetime_field_overflow then
      return 'invalid';
    end;
    if fact_start is not null and fact_end is not null and fact_end < fact_start then
      return 'invalid';
    end if;

    if exists (
      select 1 from public.career_entries e
      where e.user_id = uid
        and e.kind = next_value->>'kind'
        and lower(btrim(e.title)) = lower(btrim(next_value->>'title'))
        and lower(btrim(e.organization)) = lower(btrim(coalesce(next_value->>'organization','')))
        and e.start_date is not distinct from fact_start
        and e.end_date is not distinct from fact_end
    ) then
      update public.profile_import_items
      set review_state = 'duplicate', reviewed_at = clock_timestamp()
      where id = item.id and user_id = uid;
      return 'duplicate';
    end if;

    fact_edited :=
      next_value->>'kind' is distinct from item.payload->>'kind'
      or btrim(next_value->>'title') is distinct from btrim(item.payload->>'title')
      or btrim(coalesce(next_value->>'organization','')) is distinct from btrim(coalesce(item.payload->>'organization',''))
      or nullif(next_value->>'start_date','') is distinct from nullif(item.payload->>'start_date','')
      or nullif(next_value->>'end_date','') is distinct from nullif(item.payload->>'end_date','')
      or btrim(coalesce(next_value->>'description','')) is distinct from btrim(coalesce(item.payload->>'description',''));

    perform pg_catalog.set_config('meridian.allow_cv_import_fact','on',true);
    insert into public.career_entries (
      user_id,kind,title,organization,start_date,end_date,description,
      provenance_source,review_state,verification_level,provenance_confidence,provenance_evidence
    ) values (
      uid,next_value->>'kind',btrim(next_value->>'title'),btrim(coalesce(next_value->>'organization','')),
      fact_start,fact_end,btrim(coalesce(next_value->>'description','')),
      case when fact_edited then 'manual' else 'cv_import' end,
      'accepted','user_confirmed',
      case when fact_edited then null else item.confidence end,
      case when fact_edited then null else source_evidence end
    ) returning id into new_entry;
    perform pg_catalog.set_config('meridian.allow_cv_import_fact','off',true);

    update public.profile_import_items
    set review_state = 'accepted', matched_entry_id = new_entry,
        reviewed_at = clock_timestamp(), applied_at = clock_timestamp()
    where id = item.id and user_id = uid;
    return 'accepted';
  end if;

  section_field := case item.section
    when 'language' then 'languages'
    when 'license' then 'licenses'
    when 'certification' then 'certifications'
    when 'skill' then 'skills'
    else null end;
  if section_field is null then return 'invalid'; end if;

  -- Never promote a populated but unreviewed section by accepting one imported fact.
  select exists (
    select 1 from public.profile_field_sources s
    where s.user_id = uid and s.field = section_field
      and s.review_state = 'accepted'
      and s.verification_level in ('user_confirmed','independently_verified')
  ) into is_confirmed;

  if item.section = 'skill' then
    fact_name := btrim(coalesce(next_value->>'skill',''));
    if length(fact_name) not between 1 and 120 then return 'invalid'; end if;
    fact_edited := fact_name is distinct from btrim(coalesce(item.payload->>'skill',''));
    if nullif(btrim(profile_row.skills),'') is not null and not is_confirmed then
      return 'needs_section_review';
    end if;
    if exists (
      select 1 from unnest(string_to_array(coalesce(profile_row.skills,''), ',')) as split_skill(s)
      where lower(btrim(split_skill.s)) = lower(fact_name)
    ) then
      update public.profile_import_items set review_state='duplicate',reviewed_at=clock_timestamp()
      where id=item.id and user_id=uid;
      return 'duplicate';
    end if;
    update public.profiles set skills = concat_ws(', ', nullif(btrim(profile_row.skills),''), fact_name),
      updated_at = clock_timestamp() where user_id=uid;
  else
    if item.section = 'language' then
      fact_name := btrim(coalesce(next_value->>'language',''));
      fact_level := upper(btrim(coalesce(next_value->>'level','')));
      fact_edited := fact_name is distinct from btrim(coalesce(item.payload->>'language',''))
        or fact_level is distinct from upper(btrim(coalesce(item.payload->>'level','')));
      if length(fact_name) not between 1 and 80 or fact_level not in ('A1','A2','B1','B2','C1','C2') then return 'invalid'; end if;
      if jsonb_typeof(coalesce(profile_row.languages,'[]'::jsonb)) is distinct from 'array' then return 'invalid'; end if;
      if jsonb_array_length(coalesce(profile_row.languages,'[]'::jsonb)) > 200 then return 'invalid'; end if;
      if jsonb_array_length(coalesce(profile_row.languages,'[]'::jsonb)) > 0 and not is_confirmed then return 'needs_section_review'; end if;
      if exists (select 1 from jsonb_array_elements(coalesce(profile_row.languages,'[]'::jsonb)) l where lower(btrim(l->>'language'))=lower(fact_name)) then
        update public.profile_import_items set review_state='duplicate',reviewed_at=clock_timestamp() where id=item.id and user_id=uid;
        return 'duplicate';
      end if;
      next_value := jsonb_build_object('language',fact_name,'level',fact_level,'verified',false);
      update public.profiles set languages = coalesce(languages,'[]'::jsonb) || jsonb_build_array(next_value),
        updated_at=clock_timestamp() where user_id=uid;
    else
      fact_name := btrim(coalesce(next_value->>'name',''));
      if length(fact_name) not between 1 and 200 then return 'invalid'; end if;
      fact_edited := fact_name is distinct from btrim(coalesce(item.payload->>'name',''))
        or nullif(next_value->>'expires_at','') is distinct from nullif(item.payload->>'expires_at','');
      begin fact_date := nullif(next_value->>'expires_at','')::date;
      exception when invalid_datetime_format or datetime_field_overflow then return 'invalid'; end;
      if item.section='license' then
        if jsonb_typeof(coalesce(profile_row.licenses,'[]'::jsonb)) is distinct from 'array' then return 'invalid'; end if;
        if jsonb_array_length(coalesce(profile_row.licenses,'[]'::jsonb)) > 0 and not is_confirmed then return 'needs_section_review'; end if;
        if exists (select 1 from jsonb_array_elements(coalesce(profile_row.licenses,'[]'::jsonb)) x where lower(btrim(x->>'name'))=lower(fact_name)) then
          update public.profile_import_items set review_state='duplicate',reviewed_at=clock_timestamp() where id=item.id and user_id=uid;
          return 'duplicate';
        end if;
        next_value := jsonb_build_object('name',fact_name,'expires_at',fact_date,'verified',false);
        update public.profiles set licenses=coalesce(licenses,'[]'::jsonb)||jsonb_build_array(next_value),
          updated_at=clock_timestamp() where user_id=uid;
      else
        if jsonb_typeof(coalesce(profile_row.certifications,'[]'::jsonb)) is distinct from 'array' then return 'invalid'; end if;
        if jsonb_array_length(coalesce(profile_row.certifications,'[]'::jsonb)) > 0 and not is_confirmed then return 'needs_section_review'; end if;
        if exists (select 1 from jsonb_array_elements(coalesce(profile_row.certifications,'[]'::jsonb)) x where lower(btrim(x->>'name'))=lower(fact_name)) then
          update public.profile_import_items set review_state='duplicate',reviewed_at=clock_timestamp() where id=item.id and user_id=uid;
          return 'duplicate';
        end if;
        next_value := jsonb_build_object('name',fact_name,'expires_at',fact_date,'verified',false);
        update public.profiles set certifications=coalesce(certifications,'[]'::jsonb)||jsonb_build_array(next_value),
          updated_at=clock_timestamp() where user_id=uid;
      end if;
    end if;
  end if;

  -- Keep normalized evidence tables in sync with canonical profile JSON.
  -- These legacy booleans remain false: candidate acceptance is not independent verification.
  if item.section = 'skill' then
    insert into public.profile_skills(user_id,skill,proficiency,verified,source,updated_at)
    values (uid,fact_name,'',false,case when fact_edited then 'user' else 'cv_import' end,clock_timestamp())
    on conflict (user_id,skill) do update
      set source = excluded.source, verified = false, updated_at = excluded.updated_at
      where public.profile_skills.source <> 'user' or excluded.source = 'user';
  elsif item.section = 'language' then
    insert into public.profile_languages(user_id,language,cefr_level,verified,source,updated_at)
    values (uid,fact_name,fact_level,false,case when fact_edited then 'user' else 'cv_import' end,clock_timestamp())
    on conflict (user_id,language) do update
      set cefr_level = excluded.cefr_level, source = excluded.source,
          verified = false, updated_at = excluded.updated_at
      where public.profile_languages.source <> 'user' or excluded.source = 'user';
  elsif item.section = 'license' then
    insert into public.profile_licenses(user_id,name,authority,issue_date,expiry_date,verified,source,updated_at)
    values (uid,fact_name,'',null,fact_date,false,case when fact_edited then 'user' else 'cv_import' end,clock_timestamp())
    on conflict (user_id,name) do update
      set expiry_date = excluded.expiry_date, source = excluded.source,
          verified = false, updated_at = excluded.updated_at
      where public.profile_licenses.source <> 'user' or excluded.source = 'user';
  elsif item.section = 'certification' then
    insert into public.profile_certifications(user_id,name,authority,issue_date,expiry_date,verified,source,updated_at)
    values (uid,fact_name,'',null,fact_date,false,case when fact_edited then 'user' else 'cv_import' end,clock_timestamp())
    on conflict (user_id,name) do update
      set expiry_date = excluded.expiry_date, source = excluded.source,
          verified = false, updated_at = excluded.updated_at
      where public.profile_certifications.source <> 'user' or excluded.source = 'user';
  end if;

  perform pg_catalog.set_config('meridian.allow_cv_import_fact','on',true);
  insert into public.profile_field_sources(user_id,field,source,import_id,recorded_at,confidence,evidence)
  values (
    uid,section_field,case when fact_edited then 'manual' else 'cv_import' end,
    case when fact_edited then null else item.import_id end,
    clock_timestamp(),
    case when fact_edited then null else item.confidence end,
    case when fact_edited then null else source_evidence end
  )
  on conflict (user_id,field) do update
    set source=excluded.source,import_id=excluded.import_id,recorded_at=excluded.recorded_at,
        confidence=excluded.confidence,evidence=excluded.evidence;
  perform pg_catalog.set_config('meridian.allow_cv_import_fact','off',true);

  update public.profile_import_items
  set review_state='accepted', reviewed_at=clock_timestamp(), applied_at=clock_timestamp()
  where id=item.id and user_id=uid;
  return 'accepted';
end;
$$;

revoke all on function public.apply_profile_import_item(uuid,timestamptz,text,jsonb) from public;
grant execute on function public.apply_profile_import_item(uuid,timestamptz,text,jsonb) to authenticated;
revoke all on function public.refresh_profile_import_completion() from public, anon, authenticated;
