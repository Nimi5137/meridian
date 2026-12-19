-- Candidate-approved structured career entries from CV imports.
-- The original authenticated INSERT policy allowed an owner to manufacture
-- a profile_imports.proposed payload and then label it cv_import evidence.
-- Only the server-side extraction action may create proposal rows. Owners
-- retain SELECT access; the SECURITY DEFINER review RPC performs status writes.
drop policy if exists profile_import_insert on public.profile_imports;
revoke insert, update on public.profile_imports from authenticated;

-- This migration adds a version-guarded review RPC; it is not applied to any database here.

create or replace function public.cv_import_date_is_valid(p_value text)
returns boolean
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
begin
  if p_value is null or p_value = '' then
    return true;
  end if;

  if p_value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return false;
  end if;

  return pg_catalog.to_char(
    pg_catalog.to_date(p_value, 'YYYY-MM-DD'),
    'YYYY-MM-DD'
  ) = p_value;
exception
  when others then
    return false;
end;
$$;

revoke all on function public.cv_import_date_is_valid(text) from public;

-- Preserve the actual import origin when, and only when, the owner invokes
-- the review RPC below. Ordinary authenticated inserts remain manual facts.
create or replace function public.guard_career_entry_provenance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT'
      and current_setting('meridian.allow_cv_import_acceptance', true) = 'on'
      and new.user_id = auth.uid()
      and new.provenance_source = 'cv_import'
      and new.review_state = 'accepted'
      and new.verification_level = 'user_confirmed'
      and jsonb_typeof(new.provenance_evidence) = 'object'
      and new.provenance_evidence->>'import_id' is not null
      and length(coalesce(new.provenance_evidence->>'excerpt', '')) between 12 and 1200
    then
      new.provenance_source := 'cv_import';
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.provenance_confidence := null;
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

-- Applies scalar profile suggestions and selected structured career entries
-- as one transaction. Indices refer only to the server-stored import payload;
-- candidate-supplied entry values are never written directly.
create or replace function public.apply_profile_import_with_entries(
  p_id uuid,
  p_expected timestamptz,
  p_fields text[],
  p_career_entry_indices integer[]
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  imp public.profile_imports%rowtype;
  existing_profile public.profiles%rowtype;
  entries jsonb;
  item jsonb;
  entry_index integer;
  selected_fields text[] := coalesce(p_fields, array[]::text[]);
  selected_indices integer[] := coalesce(p_career_entry_indices, array[]::integer[]);
  outcome text;
  start_value text;
  end_value text;
  entry_kind text;
  entry_title text;
  entry_organization text;
begin
  if uid is null or p_id is null or p_expected is not null and not isfinite(p_expected) then
    return 'invalid';
  end if;

  if cardinality(selected_fields) > 5
    or cardinality(selected_indices) > 50
    or exists (select 1 from pg_catalog.unnest(selected_fields) as f(field) where f.field is null)
    or exists (select 1 from pg_catalog.unnest(selected_indices) as i(value) where i.value is null)
    or (select count(*) from pg_catalog.unnest(selected_fields)) <>
       (select count(distinct f.field) from pg_catalog.unnest(selected_fields) as f(field))
    or (select count(*) from pg_catalog.unnest(selected_indices)) <>
       (select count(distinct i.value) from pg_catalog.unnest(selected_indices) as i(value))
    or not (selected_fields <@ array['full_name','headline','location','summary','skills']::text[])
  then
    return 'invalid';
  end if;

  select * into imp
  from public.profile_imports
  where id = p_id and user_id = uid and status = 'pending'
  for update;

  if not found then
    return 'not_found';
  end if;

  if jsonb_typeof(imp.proposed) is distinct from 'object' then
    return 'invalid';
  end if;

  entries := coalesce(imp.proposed->'career_entries', '[]'::jsonb);
  if jsonb_typeof(entries) is distinct from 'array' then
    return 'invalid';
  end if;

  if jsonb_array_length(entries) > 50 then
    return 'invalid';
  end if;

  -- Validate every selected record before making any change.
  foreach entry_index in array selected_indices loop
    if entry_index < 0 or entry_index >= jsonb_array_length(entries) then
      return 'invalid';
    end if;

    item := entries->entry_index;
    if jsonb_typeof(item) is distinct from 'object'
      or jsonb_typeof(item->'kind') is distinct from 'string'
      or item->>'kind' not in ('experience','education','project','certification','volunteering','award','publication')
      or jsonb_typeof(item->'title') is distinct from 'string'
      or length(btrim(item->>'title')) not between 1 and 200
      or jsonb_typeof(item->'organization') is distinct from 'string'
      or length(item->>'organization') > 200
      or jsonb_typeof(item->'start_date') is distinct from 'string'
      or jsonb_typeof(item->'end_date') is distinct from 'string'
      or not public.cv_import_date_is_valid(item->>'start_date')
      or not public.cv_import_date_is_valid(item->>'end_date')
      or jsonb_typeof(item->'description') is distinct from 'string'
      or length(item->>'description') > 6000
      or jsonb_typeof(item->'evidence_excerpt') is distinct from 'string'
      or length(btrim(item->>'evidence_excerpt')) not between 12 and 1200
    then
      return 'invalid';
    end if;

    start_value := item->>'start_date';
    end_value := item->>'end_date';
    if start_value <> '' and end_value <> '' and end_value < start_value then
      return 'invalid';
    end if;

    if item->>'kind' in ('award','publication')
      and end_value <> ''
    then
      return 'invalid';
    end if;
  end loop;

  if cardinality(selected_fields) = 0 and cardinality(selected_indices) = 0 then
    return 'invalid';
  end if;

  if cardinality(selected_fields) > 0 then
    outcome := public.apply_profile_import(p_id, p_expected, selected_fields);
    if outcome <> 'applied' then
      return outcome;
    end if;
  else
    select * into existing_profile
    from public.profiles
    where user_id = uid
    for update;

    if found then
      if p_expected is distinct from existing_profile.updated_at then
        return 'changed';
      end if;
    elsif p_expected is not null then
      return 'changed';
    end if;
  end if;

  if cardinality(selected_indices) > 0 then
    perform pg_catalog.set_config('meridian.allow_cv_import_acceptance', 'on', true);

    foreach entry_index in array selected_indices loop
      item := entries->entry_index;
      entry_kind := item->>'kind';
      entry_title := btrim(item->>'title');
      entry_organization := btrim(item->>'organization');

      -- Preserve existing facts. A duplicate import is not a reason to
      -- overwrite a manually reviewed career entry.
      if not exists (
        select 1
        from public.career_entries current_entry
        where current_entry.user_id = uid
          and current_entry.kind = entry_kind
          and lower(btrim(current_entry.title)) = lower(entry_title)
          and lower(btrim(current_entry.organization)) = lower(entry_organization)
      ) then
        insert into public.career_entries (
          user_id,
          kind,
          title,
          organization,
          start_date,
          end_date,
          description,
          provenance_source,
          review_state,
          verification_level,
          provenance_confidence,
          provenance_evidence
        ) values (
          uid,
          entry_kind,
          entry_title,
          entry_organization,
          nullif(item->>'start_date', '')::date,
          nullif(item->>'end_date', '')::date,
          btrim(item->>'description'),
          'cv_import',
          'accepted',
          'user_confirmed',
          null,
          pg_catalog.jsonb_build_object(
            'type', 'cv_import',
            'import_id', p_id::text,
            'original_cv_id', imp.original_cv_id::text,
            'excerpt', btrim(item->>'evidence_excerpt')
          )
        );
      end if;
    end loop;

    perform pg_catalog.set_config('meridian.allow_cv_import_acceptance', 'off', true);
  end if;

  -- The existing scalar RPC marks the import reviewed. Entry-only reviews
  -- need the same one-time state transition here.
  if cardinality(selected_fields) = 0 then
    update public.profile_imports
    set status = 'reviewed',
        reviewed_at = pg_catalog.clock_timestamp()
    where id = p_id and user_id = uid and status = 'pending';

    if not found then
      return 'not_found';
    end if;
  end if;

  return 'applied';
end;
$$;

revoke all on function public.apply_profile_import_with_entries(uuid, timestamptz, text[], integer[]) from public;
grant execute on function public.apply_profile_import_with_entries(uuid, timestamptz, text[], integer[]) to authenticated;
