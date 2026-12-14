-- Let candidates explicitly confirm legacy core profile values after reviewing them.
-- This does not claim independent verification; the trigger records user_confirmed.
create or replace function public.confirm_core_profile_fields(p_expected timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  current_row public.profiles%rowtype;
  field text;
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

  perform pg_catalog.set_config('meridian.allow_profile_field_confirmation', 'on', true);

  foreach field in array array[
    'full_name','headline','location','summary','skills','desired_roles','work_preferences'
  ] loop
    if nullif(btrim(to_jsonb(current_row)->>field), '') is not null then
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

revoke all on function public.confirm_core_profile_fields(timestamptz) from public;
grant execute on function public.confirm_core_profile_fields(timestamptz) to authenticated;
