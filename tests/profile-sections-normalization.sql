-- Live staging smoke test for normalized profile writes.
-- Run only against disposable/staging DB. All synthetic records roll back.
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000401');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000401';
do $$
declare base_result jsonb; section_result jsonb; expected_version timestamptz; n integer;
begin
 base_result := public.save_profile_if_unchanged(null,
  '{"full_name":"Synthetic User","headline":"Engineer","location":"Remote","summary":"Test profile","skills":"SQL, TypeScript","desired_roles":"Engineer","work_preferences":"Remote"}'::jsonb);
 if base_result->>'outcome' <> 'saved' then raise exception 'Base profile save failed: %',base_result; end if;
 expected_version := (base_result->>'version')::timestamptz;
 section_result := public.save_profile_sections(
  expected_version,
  '[{"language":"English","level":"C1","verified":true}]'::jsonb,
  '[]'::jsonb,
  '[]'::jsonb,
  '{"countries":"US","text":"Authorized to work","verified":true}'::jsonb,
  '{"relocation":false,"workplace_type":"remote","employment_type":"full-time","preferred_countries":"US"}'::jsonb,
  'USD 100k','Grow into staff engineer','');
 if section_result->>'outcome' <> 'saved' then raise exception 'Profile sections save failed: %',section_result; end if;
 select count(*) into n from public.profile_languages where user_id=auth.uid() and language='English' and cefr_level='C1';
 if n <> 1 then raise exception 'Normalized language row missing'; end if;
 select count(*) into n from public.profile_work_authorizations where user_id=auth.uid() and country_code='US';
 if n <> 1 then raise exception 'Normalized work authorization row missing'; end if;
 select count(*) into n from public.profile_preferences where user_id=auth.uid() and workplace_type='remote' and remote_preference='remote' and employment_type='full-time';
 if n <> 1 then raise exception 'Normalized preference row missing'; end if;
end $$;
rollback;
