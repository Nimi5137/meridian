-- Meridian Career Agent AI usage task.
--
-- Additive migration: extends the ai_usage_observations task CHECK to the
-- values the AI gateway can route (career agent conversations, and email
-- drafting which the TypeScript Task type already supports but the database
-- constraint did not list). Existing rows are unaffected; only new
-- observations may carry the new task values.

alter table public.ai_usage_observations
  drop constraint if exists ai_usage_observations_task_check;
alter table public.ai_usage_observations
  add constraint ai_usage_observations_task_check
  check (task in ('extraction','matching','cv','cover_letter','readiness','interview','career','email'));

-- The begin_ai_usage RPC validates the task inline; update it to match the
-- extended constraint so career/email observations can be recorded.
create or replace function public.begin_ai_usage(p_task text,p_provider text,p_model text) returns uuid language plpgsql security definer set search_path='' as $$ declare uid uuid:=auth.uid(); result uuid; begin if uid is null then return null; end if; if p_task is null or p_task not in ('extraction','matching','cv','cover_letter','readiness','interview','career','email') or p_provider is null or p_provider not in ('groq','openai','anthropic','google') or p_model is null or length(p_model) not between 1 and 160 or p_model !~ '^[a-zA-Z0-9._:/-]+$' then raise exception 'Invalid usage metadata'; end if; if not public.consume_ai_request() then return null; end if; insert into public.ai_usage_observations(user_id,task,provider,model) values(uid,p_task,p_provider,p_model) returning id into result; return result; end $$;
