-- Preserve the granularity of dates parsed from CVs and add explicit
-- categories for conference presentations and professional memberships.

alter table public.career_entries
  add column if not exists start_date_precision text not null default 'unknown',
  add column if not exists end_date_precision text not null default 'unknown';

-- Existing manually-entered date inputs are exact dates. Historical CV-import
-- dates remain unknown rather than being retroactively treated as exact days.
update public.career_entries
set start_date_precision = 'day'
where start_date is not null
  and provenance_source = 'manual'
  and start_date_precision = 'unknown';

update public.career_entries
set end_date_precision = 'day'
where end_date is not null
  and provenance_source = 'manual'
  and end_date_precision = 'unknown';

alter table public.career_entries
  drop constraint if exists career_entries_kind_check;

alter table public.career_entries
  add constraint career_entries_kind_check
  check (kind in (
    'experience',
    'education',
    'project',
    'certification',
    'volunteering',
    'award',
    'publication',
    'presentation',
    'membership'
  ));

alter table public.career_entries
  add constraint career_entries_start_date_precision_check
  check (
    start_date_precision in ('unknown', 'day', 'month', 'year')
    and (start_date is not null or start_date_precision = 'unknown')
    and (start_date_precision <> 'month' or start_date is null or extract(day from start_date) = 1)
    and (start_date_precision <> 'year' or start_date is null or (extract(month from start_date) = 1 and extract(day from start_date) = 1))
  );

alter table public.career_entries
  add constraint career_entries_end_date_precision_check
  check (
    end_date_precision in ('unknown', 'day', 'month', 'year', 'present_at_document_date')
    and (end_date is not null or end_date_precision in ('unknown', 'present_at_document_date'))
    and (end_date_precision <> 'month' or end_date is null or extract(day from end_date) = 1)
    and (end_date_precision <> 'year' or end_date is null or (extract(month from end_date) = 1 and extract(day from end_date) = 1))
    and (end_date_precision <> 'present_at_document_date' or end_date is null)
  );

-- Versioned owner update now carries precision metadata as well as the date.
create or replace function public.update_career_entry_if_unchanged(
  p_id uuid,
  p_expected timestamptz,
  p_kind text,
  p_title text,
  p_organization text,
  p_start_date text,
  p_end_date text,
  p_description text,
  p_start_date_precision text,
  p_end_date_precision text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  start_value date;
  end_value date;
  affected integer;
begin
  if uid is null
    or p_id is null
    or p_expected is null
    or not isfinite(p_expected)
    or p_kind is null
    or p_kind not in ('experience','education','project','certification','volunteering','award','publication','presentation','membership')
    or p_title is null
    or length(btrim(p_title)) not between 1 and 200
    or p_organization is null
    or length(btrim(p_organization)) > 200
    or p_description is null
    or length(btrim(p_description)) > 6000
    or p_start_date_precision is null
    or p_end_date_precision is null
    or p_start_date_precision not in ('unknown','day','month','year')
    or p_end_date_precision not in ('unknown','day','month','year','present_at_document_date')
    or (p_start_date is not null and p_start_date !~ '^\d{4}-\d{2}-\d{2}$')
    or (p_end_date is not null and p_end_date !~ '^\d{4}-\d{2}-\d{2}$')
    or (p_start_date is null and p_start_date_precision <> 'unknown')
    or (p_end_date is null and p_end_date_precision not in ('unknown','present_at_document_date'))
    or (p_end_date is not null and p_end_date_precision = 'present_at_document_date')
  then
    return 'invalid';
  end if;

  begin
    start_value := p_start_date::date;
    end_value := p_end_date::date;
  exception
    when invalid_datetime_format or datetime_field_overflow then
      return 'invalid';
  end;

  if p_start_date_precision = 'month' and start_value is not null and extract(day from start_value) <> 1 then
    return 'invalid';
  end if;
  if p_start_date_precision = 'year' and start_value is not null
    and (extract(month from start_value) <> 1 or extract(day from start_value) <> 1)
  then
    return 'invalid';
  end if;
  if p_end_date_precision = 'month' and end_value is not null and extract(day from end_value) <> 1 then
    return 'invalid';
  end if;
  if p_end_date_precision = 'year' and end_value is not null
    and (extract(month from end_value) <> 1 or extract(day from end_value) <> 1)
  then
    return 'invalid';
  end if;
  if p_kind in ('award','publication','presentation') and end_value is not null then
    return 'invalid';
  end if;
  if start_value is not null and end_value is not null and end_value < start_value then
    return 'invalid';
  end if;

  update public.career_entries
  set kind = p_kind,
      title = btrim(p_title),
      organization = btrim(p_organization),
      start_date = start_value,
      end_date = end_value,
      start_date_precision = p_start_date_precision,
      end_date_precision = p_end_date_precision,
      description = btrim(p_description)
  where id = p_id
    and user_id = uid
    and updated_at = p_expected;

  get diagnostics affected = row_count;
  return case when affected = 1 then 'updated' else 'changed_or_unavailable' end;
end;
$$;

revoke all on function public.update_career_entry_if_unchanged(
  uuid,timestamptz,text,text,text,text,text,text,text,text
) from public;
grant execute on function public.update_career_entry_if_unchanged(
  uuid,timestamptz,text,text,text,text,text,text,text,text
) to authenticated;

-- Backwards-compatible wrapper for older clients. Their date precision is
-- explicitly recorded as unknown rather than silently assumed to be exact.
create or replace function public.update_career_entry_if_unchanged(
  p_id uuid,
  p_expected timestamptz,
  p_kind text,
  p_title text,
  p_organization text,
  p_start_date text,
  p_end_date text,
  p_description text
) returns text
language sql
security definer
set search_path = ''
as $
  select public.update_career_entry_if_unchanged(
    p_id, p_expected, p_kind, p_title, p_organization,
    p_start_date, p_end_date, p_description, 'unknown', 'unknown'
  );
$;

revoke all on function public.update_career_entry_if_unchanged(
  uuid,timestamptz,text,text,text,text,text,text
) from public;
grant execute on function public.update_career_entry_if_unchanged(
  uuid,timestamptz,text,text,text,text,text,text
) to authenticated;

-- The CV import review RPC is replaced only to allow the two new categories
-- and persist explicit date precision in the same transaction as acceptance.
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
  start_precision text;
  end_precision text;
begin
  if uid is null or p_id is null or (p_expected is not null and not isfinite(p_expected)) then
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
      or item->>'kind' not in ('experience','education','project','certification','volunteering','award','publication','presentation','membership')
      or jsonb_typeof(item->'title') is distinct from 'string'
      or length(btrim(item->>'title')) not between 1 and 200
      or jsonb_typeof(item->'organization') is distinct from 'string'
      or length(item->>'organization') > 200
      or jsonb_typeof(item->'start_date') is distinct from 'string'
      or jsonb_typeof(item->'end_date') is distinct from 'string'
      or (item ? 'start_date_precision' and jsonb_typeof(item->'start_date_precision') is distinct from 'string')
      or (item ? 'end_date_precision' and jsonb_typeof(item->'end_date_precision') is distinct from 'string')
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
    start_precision := coalesce(item->>'start_date_precision', 'unknown');
    end_precision := coalesce(item->>'end_date_precision', 'unknown');

    if start_precision not in ('unknown','day','month','year')
      or end_precision not in ('unknown','day','month','year','present_at_document_date')
      or (start_value = '' and start_precision <> 'unknown')
      or (end_value = '' and end_precision not in ('unknown','present_at_document_date'))
      or (end_value <> '' and end_precision = 'present_at_document_date')
    then
      return 'invalid';
    end if;

    if start_precision = 'month' and start_value !~ '^\d{4}-\d{2}-01$' then
      return 'invalid';
    end if;
    if start_precision = 'year' and start_value !~ '^\d{4}-01-01$' then
      return 'invalid';
    end if;
    if end_precision = 'month' and end_value !~ '^\d{4}-\d{2}-01$' then
      return 'invalid';
    end if;
    if end_precision = 'year' and end_value !~ '^\d{4}-01-01$' then
      return 'invalid';
    end if;

    if start_value <> '' and end_value <> '' and end_value < start_value then
      return 'invalid';
    end if;

    if item->>'kind' in ('award','publication','presentation') and end_value <> '' then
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
          and current_entry.start_date is not distinct from nullif(item->>'start_date', '')::date
          and current_entry.end_date is not distinct from nullif(item->>'end_date', '')::date
      ) then
        insert into public.career_entries (
          user_id,
          kind,
          title,
          organization,
          start_date,
          end_date,
          start_date_precision,
          end_date_precision,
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
          coalesce(item->>'start_date_precision', 'unknown'),
          coalesce(item->>'end_date_precision', 'unknown'),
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

revoke all on function public.apply_profile_import_with_entries(uuid,timestamptz,text[],integer[]) from public;
grant execute on function public.apply_profile_import_with_entries(uuid,timestamptz,text[],integer[]) to authenticated;
