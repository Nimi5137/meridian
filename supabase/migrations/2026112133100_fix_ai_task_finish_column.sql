-- Meridian migration: fix finish_ai_task column reference.
--
-- The ai_tasks table (2026112130300_notifications_ai_tasks_cron.sql) declares
-- its primary key as `task_id`, but finish_ai_task referenced `where id = p_id`.
-- That column does not exist, so calling the RPC would raise a PostgreSQL
-- "column \"id\" does not exist" error and the task lifecycle could never be
-- completed. This migration redefines finish_ai_task with the correct column
-- name. The function is idempotent (CREATE OR REPLACE) and preserves the
-- existing ownership guard (user_id = auth.uid()) and the 'running' state
-- guard.

create or replace function public.finish_ai_task(
  p_id uuid,
  p_success boolean,
  p_model text,
  p_provider text,
  p_output text,
  p_error text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_id is null or p_success is null then return false; end if;
  update public.ai_tasks
    set status = case when p_success then 'completed' else 'failed' end,
        model_used = coalesce(p_model, model_used),
        provider = coalesce(p_provider, provider),
        output = coalesce(p_output, output),
        error = coalesce(p_error, error),
        end_time = clock_timestamp()
  where task_id = p_id and user_id = auth.uid() and status = 'running';
  return found;
end $$;

revoke all on function public.finish_ai_task(uuid, boolean, text, text, text, text) from public;
grant execute on function public.finish_ai_task(uuid, boolean, text, text, text, text) to authenticated;
