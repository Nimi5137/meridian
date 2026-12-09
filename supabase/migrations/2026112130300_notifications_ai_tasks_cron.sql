-- Meridian notifications, AI task tracking and background job registry.
--
-- Additive migration:
--  - notifications: in-app notifications (job match alerts, subscription
--    reminders, security alerts). User-scoped with RLS.
--  - notification_preferences: per-user opt-in for notification types.
--  - ai_tasks: lifecycle record for AI tasks (type, status, model, timing).
--    Complements ai_usage_observations (per-call token/cost records).
--  - cron_jobs: registry of recurring background jobs with last-run status
--    and error, for the scheduler/runner to track.

create table public.notifications (
  notif_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check(type in ('match_alert','subscription','security','system','application')),
  title text not null check(length(title) between 1 and 200),
  message text not null check(length(message) <= 2000),
  read_flag boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications(user_id, created_at desc);
alter table public.notifications enable row level security;
create policy notif_read on public.notifications for select to authenticated using(user_id=(select auth.uid()));
create policy notif_insert on public.notifications for insert to authenticated with check(user_id=(select auth.uid()));
create policy notif_update on public.notifications for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy notif_delete on public.notifications for delete to authenticated using(user_id=(select auth.uid()));
grant select,insert,update,delete on public.notifications to authenticated;

create table public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  match_alerts boolean not null default true,
  subscription_reminders boolean not null default true,
  security_alerts boolean not null default true,
  application_updates boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.notification_preferences enable row level security;
create policy notif_pref_read on public.notification_preferences for select to authenticated using(user_id=(select auth.uid()));
create policy notif_pref_insert on public.notification_preferences for insert to authenticated with check(user_id=(select auth.uid()));
create policy notif_pref_update on public.notification_preferences for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
grant select,insert,update on public.notification_preferences to authenticated;

create table public.ai_tasks (
  task_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check(type in ('extraction','matching','cv','cover_letter','email','interview','career','readiness')),
  status text not null default 'pending' check(status in ('pending','running','completed','failed')),
  model_used text,
  provider text,
  input_prompt text check(length(input_prompt) <= 20000),
  output text check(length(output) <= 20000),
  error text check(length(error) <= 1000),
  start_time timestamptz,
  end_time timestamptz,
  created_at timestamptz not null default now()
);
create index ai_tasks_user_idx on public.ai_tasks(user_id, created_at desc);
alter table public.ai_tasks enable row level security;
create policy ai_task_read on public.ai_tasks for select to authenticated using(user_id=(select auth.uid()));
create policy ai_task_insert on public.ai_tasks for insert to authenticated with check(user_id=(select auth.uid()));
grant select,insert on public.ai_tasks to authenticated;

create table public.cron_jobs (
  job_id uuid primary key default gen_random_uuid(),
  name text not null unique check(length(name) between 1 and 100),
  schedule text not null default '' check(length(schedule) <= 200),
  enabled boolean not null default true,
  last_run_at timestamptz,
  last_status text check(last_status in ('success','failed','running','skipped')),
  last_error text check(length(last_error) <= 2000),
  run_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.cron_jobs enable row level security;
-- The scheduler runner uses the service role; authenticated users may read
-- job status for observability.
create policy cron_job_read on public.cron_jobs for select to authenticated using(true);
grant select on public.cron_jobs to authenticated;

-- Seed the standard recurring jobs.
insert into public.cron_jobs(name, schedule, enabled) values
  ('job_discovery', '0 */4 * * *', true),
  ('weekly_digest', '0 9 * * 1', true),
  ('stale_listing_check', '0 */6 * * *', true)
on conflict (name) do nothing;

-- Record a notification for a user. Called by server code (match analysis,
-- submission, security events). SECURITY DEFINER so internal flows can
-- notify without exposing a direct write path to clients.
create or replace function public.notify_user(p_user_id uuid, p_type text, p_title text, p_message text) returns uuid
language plpgsql
security defineer
set search_path = ''
as $$
declare
  result uuid;
begin
  if p_user_id is null or p_type is null or p_title is null or p_message is null then
    return null;
  end if;
  if p_type not in ('match_alert','subscription','security','system','application') then
    return null;
  end if;
  insert into public.notifications(user_id, type, title, message)
  values (p_user_id, p_type, p_title, p_message)
  returning notif_id into result;
  return result;
end $$;
revoke all on function public.notify_user(uuid, text, text, text) from public;
grant execute on function public.notify_user(uuid, text, text, text) to authenticated;

-- Mark notifications read (bulk).
create or replace function public.mark_notifications_read() returns integer
language plpgsql
security defineer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.notifications set read_flag = true
  where user_id = auth.uid() and read_flag = false
  returning 1 into n;
  return coalesce(n, 0);
end $$;
revoke all on function public.mark_notifications_read() from public;
grant execute on function public.mark_notifications_read() to authenticated;

-- Record an AI task lifecycle. Returns the task id.
create or replace function public.begin_ai_task(p_type text, p_input text) returns uuid
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  result uuid;
begin
  if uid is null or p_type is null or p_type not in ('extraction','matching','cv','cover_letter','email','interview','career','readiness') then
    return null;
  end if;
  insert into public.ai_tasks(user_id, type, status, input_prompt, start_time)
  values (uid, p_type, 'running', coalesce(p_input, ''), clock_timestamp())
  returning task_id into result;
  return result;
end $$;
revoke all on function public.begin_ai_task(text, text) from public;
grant execute on function public.begin_ai_task(text, text) to authenticated;

create or replace function public.finish_ai_task(p_id uuid, p_success boolean, p_model text, p_provider text, p_output text, p_error text) returns boolean
language plpgsql
security defineer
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
  where id = p_id and user_id = auth.uid() and status = 'running';
  return found;
end $$;
revoke all on function public.finish_ai_task(uuid, boolean, text, text, text, text) from public;
grant execute on function public.finish_ai_task(uuid, boolean, text, text, text, text) to authenticated;

-- Record a cron job run result.
create or replace function public.record_cron_run(p_name text, p_status text, p_error text) returns boolean
language plpgsql
security defineer
set search_path = ''
as $$
begin
  if p_name is null or p_status is null then return false; end if;
  update public.cron_jobs
    set last_run_at = clock_timestamp(),
        last_status = p_status,
        last_error = coalesce(p_error, ''),
        run_count = run_count + 1,
        updated_at = clock_timestamp()
  where name = p_name;
  return found;
end $$;
revoke all on function public.record_cron_run(text, text, text) from public;
grant execute on function public.record_cron_run(text, text, text) to authenticated;
