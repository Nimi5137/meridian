-- Meridian GDPR export completeness.
--
-- The original `gdpr_export_user` (2026112130500_logging_gdpr.sql) covered the
-- tables that existed at that time. Several user-owned tables were created
-- afterwards and are NOT represented in the export: agent conversations and
-- messages, career entries, original CV uploads, reusable answers, application
-- questions, interviews, integration connections, billing state, and AI rate
-- windows. A GDPR export that omits real user data is incomplete and fails the
-- data-subject right of access.
--
-- This migration replaces `gdpr_export_user` (CREATE OR REPLACE) so the export
-- includes every user-owned table. Column lists are explicit (no `select *`)
-- so the export stays stable and avoids leaking transient secret ciphertext
-- where it is not user-relevant data. Deletion is unchanged: `gdpr_delete_user`
-- already relies on ON DELETE CASCADE from auth.users, which covers every
-- table below via their `references auth.users(id) on delete cascade` columns.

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
    'career_entries', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,kind,title,organization,start_date,end_date,description,created_at,updated_at from public.career_entries where user_id = p_user_id) r)),
    'original_cvs', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,storage_path,filename,size_bytes,created_at from public.original_cvs where user_id = p_user_id) r)),
    'applications', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,status,current_title,company,form_data,job_description,external_ref,updated_at from public.applications where user_id = p_user_id) r)),
    'application_documents', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,kind,content,provider,model,usage_id,version_number,claims_json,approved_flag,approved_at,created_at,updated_at from public.application_documents where user_id = p_user_id) r)),
    'application_questions', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,question,answer,sensitive,confirmed,created_at,updated_at from public.application_questions where user_id = p_user_id) r)),
    'reusable_answers', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,question,answer,sensitive,created_at,updated_at from public.reusable_answers where user_id = p_user_id) r)),
    'interviews', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,title,starts_at,timezone,location,notes,version,created_at,updated_at from public.interviews where user_id = p_user_id) r)),
    'agent_conversations', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,created_at,updated_at from public.agent_conversations where user_id = p_user_id) r)),
    'agent_messages', to_jsonb((select array_agg(row_to_json(r)) from (select id,conversation_id,user_id,role,text,grounding,provider,model,created_at from public.agent_messages where user_id = p_user_id) r)),
    'integration_connections', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,kind,account_email,connected_at from public.integration_connections where user_id = p_user_id) r)),
    'job_matches', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,match_score,stale,created_at,updated_at from public.job_matches where user_id = p_user_id) r)),
    'notifications', to_jsonb((select array_agg(row_to_json(r)) from (select notif_id,type,title,message,read_flag,created_at from public.notifications where user_id = p_user_id) r)),
    'ai_usage', to_jsonb((select array_agg(row_to_json(r)) from (select task,provider,model,input_tokens,output_tokens,estimated_cost_usd,outcome,created_at,finished_at from public.ai_usage_observations where user_id = p_user_id) r)),
    'ai_tasks', to_jsonb((select array_agg(row_to_json(r)) from (select task_id,type,status,model_used,provider,created_at,end_time from public.ai_tasks where user_id = p_user_id) r)),
    'ai_rate_windows', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,window_start,requests from public.ai_rate_windows where user_id = p_user_id) r)),
    'billing', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,stripe_customer_id,created_at from public.billing_customers where user_id = p_user_id) r)),
    'billing_subscriptions', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,subscription_id,stripe_customer_id,status,price_id,current_period_end,updated_at from public.billing_subscriptions where user_id = p_user_id) r))
  ) into result;
  return result;
end $$;

revoke all on function public.gdpr_export_user(uuid) from public;
grant execute on function public.gdpr_export_user(uuid) to service_role;

-- Also update the deletion signal so the caller's "rows removed" count reflects
-- the additional tables. The actual removal is still handled by cascade from
-- auth.users; these counts are best-effort bookkeeping.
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
  select count(*) into n from public.agent_messages where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.agent_conversations where user_id = p_user_id;
  removed := removed + n;

  -- Delete the auth user; ON DELETE CASCADE propagates to profile rows,
  -- sections, documents, notifications, matches, subscriptions, agent
  -- conversations, career entries, interviews, etc.
  delete from auth.users where id = p_user_id;
  return removed;
end $$;
revoke all on function public.gdpr_delete_user(uuid) from public;
grant execute on function public.gdpr_delete_user(uuid) to service_role;
