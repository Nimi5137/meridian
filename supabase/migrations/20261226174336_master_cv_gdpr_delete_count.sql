create or replace function public.gdpr_delete_user(p_user_id uuid) returns integer
language plpgsql
security definer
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
  select count(*) into n from public.master_cv_versions where user_id = p_user_id;
  removed := removed + n;

  -- ON DELETE CASCADE removes every owned row, including master CV versions.
  delete from auth.users where id = p_user_id;
  return removed;
end $$;
revoke all on function public.gdpr_delete_user(uuid) from public;
grant execute on function public.gdpr_delete_user(uuid) to service_role;
