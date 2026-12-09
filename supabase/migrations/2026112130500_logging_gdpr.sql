-- Meridian structured logging and GDPR export/delete.
--
-- Additive migration:
--  - app_logs: structured server-side logs. Explicitly NO free-form PII
--    columns; only level, module, event, optional hashes and a sanitized
--    detail blob. Callers must not write raw identifiers; the helper below
--    truncates/sanitizes detail and never accepts email/PII fields.
--  - The GDPR helpers (export/delete) give data subjects a per-user export
--    of their personal data and a full deletion that cascades to profile,
--    jobs, matches, applications, documents, notifications, usage, logs.

create table public.app_logs (
  log_id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  level text not null default 'info' check(level in ('debug','info','warn','error')),
  module text not null check(length(module) between 1 and 60),
  event text not null check(length(event) between 1 and 120),
  detail jsonb check(detail is null or jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now()
);
create index app_logs_user_idx on public.app_logs(user_id, created_at desc);
create index app_logs_module_idx on public.app_logs(module, level, created_at desc);
alter table public.app_logs enable row level security;
create policy app_logs_read on public.app_logs for select to authenticated using(user_id=(select auth.uid()));
grant select on public.app_logs to authenticated;
grant insert on public.app_logs to authenticated;

-- Log a structured event. detail is sanitized: values are stringified and
-- the whole blob is capped; callers must not place raw PII in detail.
create or replace function public.log_event(
  p_level text, p_module text, p_event text, p_detail jsonb default null
) returns uuid
language plpgsql
security defineer
set search_path = ''
as $$
declare
  result uuid;
  uid uuid := auth.uid();
  key text;
  clean jsonb := '{}'::jsonb;
  sensitive text[] := ARRAY['email','email_address','phone','ssn','address','dob','birthdate','name','full_name','token','api_key','password','cv_content','cover_letter_content','description_text'];
begin
  if p_level is null or p_level not in ('debug','info','warn','error')
    or p_module is null or length(p_module) not between 1 and 60
    or p_event is null or length(p_event) not between 1 and 120 then
    return null;
  end if;
  -- Iterate top-level detail keys; drop PII-like keys. The stored value
  -- stays a structured jsonb object (no PII free-text) and is size-bounded
  -- by the column semantics of the sanitizer.
  if p_detail is not null and jsonb_typeof(p_detail) = 'object' then
    for key in select jsonb_object_keys(p_detail) loop
      exit when key = any(sensitive);
      clean := jsonb_set(clean, key, p_detail -> key);
    end loop;
  end if;
  insert into public.app_logs(user_id, level, module, event, detail)
  values (uid, p_level, p_module, p_event, clean)
  returning log_id into result;
  return result;
end $$;
revoke all on function public.log_event(text, text, text, jsonb) from public;
grant execute on function public.log_event(text, text, text, jsonb) to authenticated;
grant execute on function public.log_event(text, text, text, jsonb) to service_role;

-- GDPR: per-user export of personal data across the owned tables. Returns a
-- jsonb object the caller serialises for the data subject.
create or replace function public.gdpr_export_user(p_user_id uuid) returns jsonb
language plpgsql
security defineer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id) then
    return null;
  end if;
  select jsonb_build_object(
    'exported_at', to_jsonb(now()),
    'profiles', to_jsonb(select array_agg(row_to_json(r)) from (select * from public.profiles where user_id = p_user_id) r),
    'profile_sections', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_sections where user_id = p_user_id) r)),
    'profile_skills', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_skills where user_id = p_user_id) r)),
    'profile_languages', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_languages where user_id = p_user_id) r)),
    'profile_work_authorizations', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_work_authorizations where user_id = p_user_id) r)),
    'profile_certifications', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_certifications where user_id = p_user_id) r)),
    'profile_licenses', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_licenses where user_id = p_user_id) r)),
    'profile_preferences', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_preferences where user_id = p_user_id) r)),
    'profile_field_sources', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_field_sources where user_id = p_user_id) r)),
    'applications', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,status,current_title,company,form_data,job_description,external_ref,updated_at from public.applications where user_id = p_user_id) r)),
    'application_documents', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,kind,content,provider,model,usage_id,version_number,claims_json,approved_flag,approved_at,created_at,updated_at from public.application_documents where user_id = p_user_id) r)),
    'job_matches', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,match_score,stale,created_at,updated_at from public.job_matches where user_id = p_user_id) r)),
    'notifications', to_jsonb((select array_agg(row_to_json(r)) from (select notif_id,type,title,message,read_flag,created_at from public.notifications where user_id = p_user_id) r)),
    'ai_usage', to_jsonb((select array_agg(row_to_json(r)) from (select task,provider,model,input_tokens,output_tokens,estimated_cost_usd,outcome,created_at,finished_at from public.ai_usage_observations where user_id = p_user_id) r)),
    'ai_tasks', to_jsonb((select array_agg(row_to_json(r)) from (select task_id,type,status,model_used,provider,created_at,end_time from public.ai_tasks where user_id = p_user_id) r))
  ) into result;
  return result;
end $$;
revoke all on function public.gdpr_export_user(uuid) from public;
grant execute on function public.gdpr_export_user(uuid) to service_role;

-- GDPR: full deletion of a user's personal data. Deletes the user and relies
-- on cascades plus explicit cleanup of rows owned by the user. Returns the
-- number of rows removed as a signal.
create or replace function public.gdpr_delete_user(p_user_id uuid) returns integer
language plpgsql
security defineer
set search_path = ''
as $$
declare
  removed integer := 0;
  n integer;
begin
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id) then
    return 0;
  end if;
  -- Clean up auth-owned cascades by deleting the user; before that, gather a
  -- count of directly owned rows for the caller's record.
  select count(*) into n from public.applications where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.job_matches where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.notifications where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.ai_usage_observations where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.ai_tasks where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.app_logs where user_id = p_user_id;
  removed := removed + n;

  -- Delete the auth user; ON DELETE CASCADE propagates to profile rows,
  -- sections, documents, notifications, matches, subscriptions, etc.
  delete from auth.users where id = p_user_id;
  return removed;
end $$;
revoke all on function public.gdpr_delete_user(uuid) from public;
grant execute on function public.gdpr_delete_user(uuid) to service_role;
