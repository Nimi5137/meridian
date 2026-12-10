-- Meridian canonical profile tables.
--
-- Additive migration: introduces normalized, row-oriented tables for the
-- structured profile sections (languages, skills, work authorizations,
-- certifications, licenses, preferences) alongside the existing JSONB
-- profile columns. The JSONB columns remain the working store used by the
-- eligibility engine and match pipeline; these tables are the canonical,
-- queryable representation and are kept in sync by the save RPC below.
--
-- Every table is user-scoped with RLS policies that restrict reads/writes to
-- the owner. The save RPC is SECURITY DEFINER with a fixed search_path.

create table public.profile_languages (
  user_id uuid not null references auth.users(id) on delete cascade,
  language text not null check(length(language) between 1 and 80),
  cefr_level text not null check(cefr_level in ('A1','A2','B1','B2','C1','C2')),
  verified boolean not null default false,
  source text not null default 'user' check(source in ('user','cv_import','import')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id, language)
);
create table public.profile_skills (
  user_id uuid not null references auth.users(id) on delete cascade,
  skill text not null check(length(skill) between 1 and 120),
  proficiency text not null default '' check(length(proficiency) <= 40),
  verified boolean not null default false,
  source text not null default 'user' check(source in ('user','cv_import','import')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id, skill)
);
create table public.profile_work_authorizations (
  user_id uuid not null references auth.users(id) on delete cascade,
  country_code text not null check(length(country_code) between 1 and 8),
  status text not null default '' check(length(status) <= 60),
  expiry_date date,
  verified boolean not null default false,
  source text not null default 'user' check(source in ('user','cv_import','import')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id, country_code)
);
create table public.profile_certifications (
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(name) between 1 and 200),
  authority text not null default '' check(length(authority) <= 200),
  issue_date date,
  expiry_date date,
  verified boolean not null default false,
  source text not null default 'user' check(source in ('user','cv_import','import')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id, name)
);
create table public.profile_licenses (
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check(length(name) between 1 and 200),
  authority text not null default '' check(length(authority) <= 200),
  issue_date date,
  expiry_date date,
  verified boolean not null default false,
  source text not null default 'user' check(source in ('user','cv_import','import')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id, name)
);
create table public.profile_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  willing_to_relocate boolean not null default false,
  remote_preference text not null default '' check(length(remote_preference) <= 200),
  workplace_type text not null default '' check(length(workplace_type) <= 200),
  employment_type text not null default '' check(length(employment_type) <= 200),
  preferred_countries text not null default '' check(length(preferred_countries) <= 2000),
  salary_expectation text not null default '' check(length(salary_expectation) <= 2000),
  career_goals text not null default '' check(length(career_goals) <= 4000),
  updated_at timestamptz not null default now()
);

alter table public.profile_languages enable row level security;
alter table public.profile_skills enable row level security;
alter table public.profile_work_authorizations enable row level security;
alter table public.profile_certifications enable row level security;
alter table public.profile_licenses enable row level security;
alter table public.profile_preferences enable row level security;

create policy profile_language_read on public.profile_languages for select to authenticated using(user_id=(select auth.uid()));
create policy profile_language_insert on public.profile_languages for insert to authenticated with check(user_id=(select auth.uid()));
create policy profile_language_update on public.profile_languages for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy profile_language_delete on public.profile_languages for delete to authenticated using(user_id=(select auth.uid()));
grant select,insert,update,delete on public.profile_languages to authenticated;

create policy profile_skill_read on public.profile_skills for select to authenticated using(user_id=(select auth.uid()));
create policy profile_skill_insert on public.profile_skills for insert to authenticated with check(user_id=(select auth.uid()));
create policy profile_skill_update on public.profile_skills for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy profile_skill_delete on public.profile_skills for delete to authenticated using(user_id=(select auth.uid()));
grant select,insert,update,delete on public.profile_skills to authenticated;

create policy profile_work_auth_read on public.profile_work_authorizations for select to authenticated using(user_id=(select auth.uid()));
create policy profile_work_auth_insert on public.profile_work_authorizations for insert to authenticated with check(user_id=(select auth.uid()));
create policy profile_work_auth_update on public.profile_work_authorizations for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy profile_work_auth_delete on public.profile_work_authorizations for delete to authenticated using(user_id=(select auth.uid()));
grant select,insert,update,delete on public.profile_work_authorizations to authenticated;

create policy profile_cert_read on public.profile_certifications for select to authenticated using(user_id=(select auth.uid()));
create policy profile_cert_insert on public.profile_certifications for insert to authenticated with check(user_id=(select auth.uid()));
create policy profile_cert_update on public.profile_certifications for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy profile_cert_delete on public.profile_certifications for delete to authenticated using(user_id=(select auth.uid()));
grant select,insert,update,delete on public.profile_certifications to authenticated;

create policy profile_license_read on public.profile_licenses for select to authenticated using(user_id=(select auth.uid()));
create policy profile_license_insert on public.profile_licenses for insert to authenticated with check(user_id=(select auth.uid()));
create policy profile_license_update on public.profile_licenses for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy profile_license_delete on public.profile_licenses for delete to authenticated using(user_id=(select auth.uid()));
grant select,insert,update,delete on public.profile_licenses to authenticated;

create policy profile_preference_read on public.profile_preferences for select to authenticated using(user_id=(select auth.uid()));
create policy profile_preference_insert on public.profile_preferences for insert to authenticated with check(user_id=(select auth.uid()));
create policy profile_preference_update on public.profile_preferences for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
grant select,insert,update on public.profile_preferences to authenticated;

-- Extend the existing save_profile_sections RPC so a single atomic save
-- writes both the JSONB profile columns and the normalized tables. The
-- function signature is unchanged; only the body is extended. The JSONB
-- columns remain the source the eligibility engine reads, so existing
-- readers are unaffected.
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

-- Backfill normalized tables from existing JSONB profile sections. Safe to
-- run repeatedly; replaces the normalized rows with the current JSONB state.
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

  -- Skills: derived from the comma-separated skills text field.
  delete from public.profile_skills where user_id = uid;
  insert into public.profile_skills(user_id, skill, verified, source, updated_at)
  select uid, trim(s), false, 'import', clock_timestamp()
  from unnest(string_to_array(coalesce(row.skills,''), ',')) s
  where trim(s) <> '' and length(trim(s)) <= 120;

  return true;
end $$;

-- Structured skills save: replaces the user's skill rows from a validated
-- array. Skills remain a free-text field on profiles for the matching
-- engine; this table provides the normalized, verifiable representation.
create or replace function public.save_profile_skills(p_skills jsonb) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  item jsonb;
begin
  if uid is null or jsonb_typeof(p_skills) is distinct from 'array' then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  if jsonb_array_length(p_skills) > 500 then
    return jsonb_build_object('outcome', 'invalid');
  end if;
  delete from public.profile_skills where user_id = uid;
  for item in select jsonb_array_elements(p_skills) loop
    if jsonb_typeof(item->'skill') is distinct from 'string' or length(item->>'skill') not between 1 and 120 then
      continue;
    end if;
    insert into public.profile_skills(user_id, skill, proficiency, verified, source, updated_at)
    values (uid, item->>'skill', coalesce(item->>'proficiency',''), (item->>'verified')::boolean, 'user', clock_timestamp())
    on conflict (user_id, skill) do update
      set proficiency = excluded.proficiency, verified = excluded.verified,
        source = excluded.source, updated_at = excluded.updated_at;
  end loop;
  return jsonb_build_object('outcome', 'saved');
end $$;

revoke all on function public.save_profile_sections(timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, text) from public;
grant execute on function public.save_profile_sections(timestamptz, jsonb, jsonb, jsonb, jsonb, jsonb, text, text, text) to authenticated;
revoke all on function public.sync_profile_sections() from public;
grant execute on function public.sync_profile_sections() to authenticated;
revoke all on function public.save_profile_skills(jsonb) from public;
grant execute on function public.save_profile_skills(jsonb) to authenticated;
