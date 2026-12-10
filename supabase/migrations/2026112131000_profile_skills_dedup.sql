-- Meridian profile skills evidence-integrity fix.
--
-- Additive migration. The skills sync in save_profile_sections and
-- sync_profile_sections derived rows from the comma-separated skills text
-- field with a plain INSERT and no deduplication. A profile whose skills
-- text contained a duplicate (e.g. "Python, Python") produced two rows with
-- the same (user_id, skill), violating the profile_skills primary key and
-- failing the entire save transaction.
--
-- This migration re-creates both functions with the skills insert deduplicated
-- (GROUP BY) and ON CONFLICT DO UPDATE, so duplicate skills in the text field
-- are collapsed into a single canonical row instead of aborting the save. The
-- function signatures and all other behavior are unchanged. Existing rows are
-- unaffected; only the sync logic is corrected.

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

  -- ---- Normalized tables (canonical representation, same transaction) ----
  -- Languages
  delete from public.profile_languages where user_id = uid;
  insert into public.profile_languages(user_id, language, cefr_level, verified, source, updated_at)
  select uid, l->>'language', l->>'level', (l->>'verified')::boolean, 'user', clock_timestamp()
  from jsonb_array_elements(p_languages) l
  where l->>'language' is not null and l->>'level' is not null;

  -- Licenses
  delete from public.profile_licenses where user_id = uid;
  insert into public.profile_licenses(user_id, name, authority, issue_date, expiry_date, verified, source, updated_at)
  select uid, l->>'name', coalesce(l->>'authority',''), (l->>'issue_date')::date, (l->>'expires_at')::date,
    (l->>'verified')::boolean, 'user', clock_timestamp()
  from jsonb_array_elements(p_licenses) l
  where l->>'name' is not null;

  -- Certifications
  delete from public.profile_certifications where user_id = uid;
  insert into public.profile_certifications(user_id, name, authority, issue_date, expiry_date, verified, source, updated_at)
  select uid, c->>'name', coalesce(c->>'authority',''), (c->>'issue_date')::date, (c->>'expires_at')::date,
    (c->>'verified')::boolean, 'user', clock_timestamp()
  from jsonb_array_elements(p_certifications) c
  where c->>'name' is not null;

  -- Work authorization (single descriptive row + per-country rows)
  delete from public.profile_work_authorizations where user_id = uid;
  if p_work_authorization is not null then
    insert into public.profile_work_authorizations(user_id, country_code, status, expiry_date, verified, source, updated_at)
    select uid, unnest(string_to_array(coalesce(p_work_authorization->>'countries',''), ',')),
      coalesce(p_work_authorization->>'text',''), null, (p_work_authorization->>'verified')::boolean, 'user', clock_timestamp()
    where coalesce(p_work_authorization->>'countries','') <> '';
  end if;

  -- Preferences (single row per user)
  insert into public.profile_preferences(
    user_id, willing_to_relocate, remote_preference, workplace_type, employment_type,
    preferred_countries, salary_expectation, career_goals, updated_at
  ) values (
    uid,
    (p_employment_preferences->>'relocation')::boolean,
    coalesce(p_employment_preferences->>'workplace_type',''),
    coalesce(p_employment_preferences->>'employment_type',''),
    coalesce(p_employment_preferences->>'preferred_countries',''),
    coalesce(p_salary_expectations,''),
    coalesce(p_career_goals,''),
    clock_timestamp()
  ) on conflict (user_id) do update set
    willing_to_relocate = excluded.willing_to_relocate,
    remote_preference = excluded.remote_preference,
    workplace_type = excluded.workplace_type,
    employment_type = excluded.employment_type,
    preferred_countries = excluded.preferred_countries,
    salary_expectation = excluded.salary_expectation,
    career_goals = excluded.career_goals,
    updated_at = excluded.updated_at;

  -- Skills: derived from the comma-separated skills text field, DEDUPLICATED.
  -- The previous plain INSERT aborted the whole save when the skills text
  -- contained a duplicate (PK violation on (user_id, skill)). Grouping by
  -- (user_id, skill) collapses duplicates into one canonical row, and
  -- ON CONFLICT DO UPDATE keeps the row idempotent on re-save.
  delete from public.profile_skills where user_id = uid;
  insert into public.profile_skills(user_id, skill, verified, source, updated_at)
  select uid, skill, false, 'import', clock_timestamp()
  from (
    select uid, trim(s) as skill
    from unnest(string_to_array(coalesce(current_row.skills,''), ',')) s
    where trim(s) <> '' and length(trim(s)) <= 120
    group by uid, trim(s)
  ) d
  on conflict (user_id, skill) do update
    set verified = excluded.verified, source = excluded.source, updated_at = excluded.updated_at;

  -- Provenance (JSONB sections)
  foreach section in array array[
    'languages','licenses','certifications','work_authorization',
    'employment_preferences','salary_expectations','career_goals','additional_qualifications'
  ] loop
    if created
      or (section = 'languages' and old_values->'languages' is distinct from p_languages)
      or (section = 'licenses' and old_values->'licenses' is distinct from p_licenses)
      or (section = 'certifications' and old_values->'certifications' is distinct from p_certifications)
      or (section = 'work_authorization' and old_values->'work_authorization' is distinct from p_work_authorization)
      or (section = 'employment_preferences' and old_values->'employment_preferences' is distinct from p_employment_preferences)
      or (section = 'salary_expectations' and old_values->'salary_expectations' is distinct from to_jsonb(coalesce(p_salary_expectations, '')))
      or (section = 'career_goals' and old_values->'career_goals' is distinct from to_jsonb(coalesce(p_career_goals, '')))
      or (section = 'additional_qualifications' and old_values->'additional_qualifications' is distinct from to_jsonb(coalesce(p_additional_qualifications, '')))
    then
      insert into public.profile_field_sources(user_id, field, source, import_id, recorded_at)
      values (uid, section, 'manual', null, clock_timestamp())
      on conflict (user_id, field) do update
        set source = 'manual', import_id = null, recorded_at = excluded.recorded_at;
    end if;
  end loop;

  return jsonb_build_object('outcome', 'saved', 'version', current_row.updated_at);
end $$;

-- Backfill: same dedup fix applied to sync_profile_sections.
create or replace function public.sync_profile_sections() returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.profiles%rowtype;
begin
  if uid is null then return false; end if;
  select * into row from public.profiles where user_id = uid;
  if not found then return true; end if;

  delete from public.profile_languages where user_id = uid;
  insert into public.profile_languages(user_id, language, cefr_level, verified, source, updated_at)
  select uid, l->>'language', l->>'level', (l->>'verified')::boolean, 'import', clock_timestamp()
  from jsonb_array_elements(coalesce(row.languages,'[]'::jsonb)) l
  where l->>'language' is not null and l->>'level' is not null;

  delete from public.profile_licenses where user_id = uid;
  insert into public.profile_licenses(user_id, name, expiry_date, verified, source, updated_at)
  select uid, l->>'name', (l->>'expires_at')::date, (l->>'verified')::boolean, 'import', clock_timestamp()
  from jsonb_array_elements(coalesce(row.licenses,'[]'::jsonb)) l
  where l->>'name' is not null;

  delete from public.profile_certifications where user_id = uid;
  insert into public.profile_certifications(user_id, name, expiry_date, verified, source, updated_at)
  select uid, c->>'name', (c->>'expires_at')::date, (c->>'verified')::boolean, 'import', clock_timestamp()
  from jsonb_array_elements(coalesce(row.certifications,'[]'::jsonb)) c
  where c->>'name' is not null;

  delete from public.profile_work_authorizations where user_id = uid;
  if row.work_authorization is not null then
    insert into public.profile_work_authorizations(user_id, country_code, status, verified, source, updated_at)
    select uid, unnest(string_to_array(coalesce(row.work_authorization->>'countries',''), ',')),
      coalesce(row.work_authorization->>'text',''), (row.work_authorization->>'verified')::boolean, 'import', clock_timestamp()
    where coalesce(row.work_authorization->>'countries','') <> '';
  end if;

  insert into public.profile_preferences(
    user_id, willing_to_relocate, workplace_type, employment_type,
    preferred_countries, salary_expectation, career_goals, updated_at
  ) values (
    uid,
    (coalesce(row.employment_preferences,'{}'::jsonb)->>'relocation')::boolean,
    coalesce(row.employment_preferences->>'workplace_type',''),
    coalesce(row.employment_preferences->>'employment_type',''),
    coalesce(row.employment_preferences->>'preferred_countries',''),
    coalesce(row.salary_expectations,''),
    coalesce(row.career_goals,''),
    clock_timestamp()
  ) on conflict (user_id) do update set
    willing_to_relocate = excluded.willing_to_relocate,
    workplace_type = excluded.workplace_type,
    employment_type = excluded.employment_type,
    preferred_countries = excluded.preferred_countries,
    salary_expectation = excluded.salary_expectation,
    career_goals = excluded.career_goals,
    updated_at = excluded.updated_at;

  -- Skills: derived from the comma-separated skills text field, DEDUPLICATED.
  delete from public.profile_skills where user_id = uid;
  insert into public.profile_skills(user_id, skill, verified, source, updated_at)
  select uid, skill, false, 'import', clock_timestamp()
  from (
    select uid, trim(s) as skill
    from unnest(string_to_array(coalesce(row.skills,''), ',')) s
    where trim(s) <> '' and length(trim(s)) <= 120
    group by uid, trim(s)
  ) d
  on conflict (user_id, skill) do update
    set verified = excluded.verified, source = excluded.source, updated_at = excluded.updated_at;

  return true;
end $$;

-- Permissions unchanged: both functions remain SECURITY DEFINER, granted to
-- authenticated (save_profile_sections) and service_role/authenticated as
-- previously. Re-grant to be explicit and idempotent.
revoke all on function public.save_profile_sections(timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, text) from public;
grant execute on function public.save_profile_sections(timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, text) to authenticated;
