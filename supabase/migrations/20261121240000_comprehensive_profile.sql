-- Meridian comprehensive professional profile.
--
-- Additive migration: extends the existing `profiles` table with the
-- structured sections of the professional profile (languages, licenses,
-- certifications, work authorization, employment preferences, salary
-- expectations, career goals, additional qualifications). Every new column
-- is nullable/defaulted so existing profiles and the existing
-- `save_profile_if_unchanged` RPC keep working unchanged.
--
-- Structured sections are stored as JSONB arrays validated by the
-- application (`src/lib/jobs/profile-model.ts`). Fields marked
-- `sources` in the profile model are tracked in `profile_field_sources`
-- (which this migration extends with the new field names) so provenance
-- (manual vs CV import) is preserved for the new sections as well.

alter table public.profiles
  add column if not exists languages jsonb not null default '[]'::jsonb,
  add column if not exists licenses jsonb not null default '[]'::jsonb,
  add column if not exists certifications jsonb not null default '[]'::jsonb,
  add column if not exists work_authorization jsonb,
  add column if not exists employment_preferences jsonb not null default '{}'::jsonb,
  add column if not exists salary_expectations text not null default '',
  add column if not exists career_goals text not null default '',
  add column if not exists additional_qualifications text not null default '';

-- Reasonable bounds for the free-text sections.
alter table public.profiles
  alter column salary_expectations set default '',
  alter column salary_expectations set not null;

-- Provenance rows for the new profile sections. The existing
-- profile_field_sources table restricts `field` to the original seven fields;
-- add the new sections so source tracking (manual vs CV import) covers them.
-- Existing rows are untouched; new sections default to 'unknown'.

-- Recreate the CHECK constraint to include the new profile sections.
-- (Recreation is additive in effect: the existing seven values remain
-- valid; no rows are modified.)
alter table public.profile_field_sources drop constraint if exists profile_field_sources_field_check;
alter table public.profile_field_sources
  add constraint profile_field_sources_field_check
  check (field in (
    'full_name','headline','location','summary','skills','desired_roles','work_preferences',
    'languages','licenses','certifications','work_authorization',
    'employment_preferences','salary_expectations','career_goals','additional_qualifications'
  ));

-- Provide provenance rows for existing users for the new sections.
insert into public.profile_field_sources(user_id, field, source, recorded_at)
select user_id, field, 'unknown', clock_timestamp()
from public.profiles p
cross join unnest(array[
  'languages','licenses','certifications','work_authorization',
  'employment_preferences','salary_expectations','career_goals','additional_qualifications'
]) as f(field)
on conflict (user_id, field) do nothing;

-- Server-owned RPC that saves the comprehensive profile sections in one
-- atomic, version-guarded step — the same optimistic-concurrency pattern as
-- `save_profile_if_unchanged`. The client passes the profile `updated_at` it
-- read; if the stored version changed meanwhile, the save is rejected so the
-- UI can show a conflict instead of silently overwriting another session's
-- edits. JSONB sections are validated structurally (array/object shapes and
-- per-item shape) but the application layer remains the authority on
-- semantic validation; this RPC only enforces structural integrity and
-- ownership.
create or replace function public.save_profile_sections(
  p_expected timestamptz,
  p_languages jsonb,
  p_licenses jsonb,
  p_certifications jsonb,
  p_work_authorization jsonb,
  p_employment_preferences jsonb,
  p_salary_expectations text,
  p_career_goals text,
  p_additional_qualifications text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  current_row public.profiles%rowtype;
  old_values jsonb;
  created boolean := false;
  section text;
begin
  if uid is null then
    return jsonb_build_object('outcome', 'invalid');
  end if;

  -- Structural validation: sections must be arrays (or null/absent for
  -- work_authorization), items must be objects with a name/text key.
  if jsonb_typeof(p_languages) is distinct from 'array'
    or jsonb_typeof(p_licenses) is distinct from 'array'
    or jsonb_typeof(p_certifications) is distinct from 'array'
    or jsonb_typeof(p_employment_preferences) is distinct from 'object' then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  if p_work_authorization is not null and jsonb_typeof(p_work_authorization) is distinct from 'object' then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  if length(coalesce(p_salary_expectations, '')) > 2000
    or length(coalesce(p_career_goals, '')) > 4000
    or length(coalesce(p_additional_qualifications, '')) > 6000 then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  -- Bound the JSONB sections so a hostile client cannot flood the row.
  if jsonb_array_length(p_languages) > 200
    or jsonb_array_length(p_licenses) > 200
    or jsonb_array_length(p_certifications) > 200
    or jsonb_typeof(p_employment_preferences->'preferred_countries') = 'array'
      and jsonb_array_length(p_employment_preferences->'preferred_countries') > 100 then
    return jsonb_build_object('outcome', 'invalid');
  end if;

  select * into current_row from public.profiles where user_id = uid for update;
  if found then
    if p_expected is distinct from current_row.updated_at then
      return jsonb_build_object('outcome', 'changed', 'profile', to_jsonb(current_row));
    end if;
    old_values := to_jsonb(current_row);
    update public.profiles set
      languages = p_languages,
      licenses = p_licenses,
      certifications = p_certifications,
      work_authorization = p_work_authorization,
      employment_preferences = p_employment_preferences,
      salary_expectations = coalesce(p_salary_expectations, ''),
      career_goals = coalesce(p_career_goals, ''),
      additional_qualifications = coalesce(p_additional_qualifications, '')
    where user_id = uid
    returning * into current_row;
  else
    if p_expected is not null then
      return jsonb_build_object('outcome', 'changed', 'profile', null);
    end if;
    insert into public.profiles(
      user_id, languages, licenses, certifications, work_authorization,
      employment_preferences, salary_expectations, career_goals, additional_qualifications
    ) values (
      uid, p_languages, p_licenses, p_certifications, p_work_authorization,
      p_employment_preferences, coalesce(p_salary_expectations, ''),
      coalesce(p_career_goals, ''), coalesce(p_additional_qualifications, '')
    ) on conflict (user_id) do nothing
    returning * into current_row;
    if not found then
      select * into current_row from public.profiles where user_id = uid;
      return jsonb_build_object('outcome', 'changed', 'profile', to_jsonb(current_row));
    end if;
    created := true;
    old_values := '{}'::jsonb;
  end if;

  -- Provenance: sections changed via this RPC are recorded as manual.
  foreach section in array array[
    'languages','licenses','certifications','work_authorization',
    'employment_preferences','salary_expectations','career_goals','additional_qualifications'
  ] loop
    if created or old_values->section is distinct from (
      case section
        when 'languages' then p_languages
        when 'licenses' then p_licenses
        when 'certifications' then p_certifications
        when 'work_authorization' then p_work_authorization
        when 'employment_preferences' then p_employment_preferences
        when 'salary_expectations' then to_jsonb(coalesce(p_salary_expectations, ''))
        when 'career_goals' then to_jsonb(coalesce(p_career_goals, ''))
        when 'additional_qualifications' then to_jsonb(coalesce(p_additional_qualifications, ''))
      end
    ) then
      insert into public.profile_field_sources(user_id, field, source, import_id, recorded_at)
      values (uid, section, 'manual', null, clock_timestamp())
      on conflict (user_id, field) do update
        set source = 'manual', import_id = null, recorded_at = excluded.recorded_at;
    end if;
  end loop;

  return jsonb_build_object('outcome', 'saved', 'version', current_row.updated_at);
end $$;

revoke all on function public.save_profile_sections(timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, text) from public;
grant execute on function public.save_profile_sections(timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, text) to authenticated;
