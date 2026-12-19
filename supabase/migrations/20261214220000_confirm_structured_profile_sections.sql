-- Let candidates explicitly confirm the structured profile sections after review.
create or replace function public.confirm_structured_profile_sections(p_expected timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  current_row public.profiles%rowtype;
  field text;
  profile_json jsonb;
  section_value jsonb;
  has_value boolean;
begin
  if uid is null or p_expected is null or not isfinite(p_expected) then
    return 'invalid';
  end if;

  select * into current_row
  from public.profiles
  where user_id = uid
  for update;

  if not found then
    return 'not_found';
  end if;

  if current_row.updated_at is distinct from p_expected then
    return 'changed';
  end if;

  profile_json := to_jsonb(current_row);
  perform pg_catalog.set_config('meridian.allow_profile_field_confirmation', 'on', true);

  foreach field in array array[
    'languages','licenses','certifications','work_authorization',
    'employment_preferences','salary_expectations','career_goals','additional_qualifications'
  ] loop
    section_value := profile_json->field;
    has_value := false;

    if field in ('languages','licenses','certifications') then
      has_value := case
        when jsonb_typeof(section_value) = 'array' then jsonb_array_length(section_value) > 0
        else false
      end;
    elsif field = 'work_authorization' then
      has_value := jsonb_typeof(section_value) = 'object'
        and (
          nullif(btrim(section_value->>'text'), '') is not null
          or (case when jsonb_typeof(section_value->'countries') = 'array' then jsonb_array_length(section_value->'countries') else 0 end) > 0
        );
    elsif field = 'employment_preferences' then
      has_value := jsonb_typeof(section_value) = 'object'
        and (
          nullif(btrim(section_value->>'workplace_type'), '') is not null
          or nullif(btrim(section_value->>'employment_type'), '') is not null
          or (case when jsonb_typeof(section_value->'preferred_countries') = 'array' then jsonb_array_length(section_value->'preferred_countries') else 0 end) > 0
          or section_value->>'relocation' = 'true'
        );
    else
      has_value := nullif(btrim(profile_json->>field), '') is not null;
    end if;

    if has_value then
      insert into public.profile_field_sources(
        user_id, field, source, import_id, recorded_at
      ) values (
        uid, field, 'unknown', null, clock_timestamp()
      )
      on conflict (user_id, field) do update
        set recorded_at = excluded.recorded_at;
    end if;
  end loop;

  perform pg_catalog.set_config('meridian.allow_profile_field_confirmation', 'off', true);

  -- A provenance-only change still changes the candidate evidence snapshot.
  update public.profiles set updated_at = clock_timestamp() where user_id = uid;

  return 'confirmed';
end;
$$;

revoke all on function public.confirm_structured_profile_sections(timestamptz) from public;
grant execute on function public.confirm_structured_profile_sections(timestamptz) to authenticated;
