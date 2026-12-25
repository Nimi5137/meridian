-- Meridian integrity hardening — additive, staging-review migration.
-- Repair known defects in AI accounting, Career Agent conversation ownership,
-- and application status transition enforcement.

-- Collapse duplicate conversation rows (possible before the unique index existed)
-- and re-parent their messages to the oldest canonical conversation.
with ranked as (
  select id,
    first_value(id) over (partition by user_id order by created_at asc, id asc) as canonical_id,
    row_number() over (partition by user_id order by created_at asc, id asc) as position
  from public.agent_conversations
),
duplicates as (select id, canonical_id from ranked where position > 1)
update public.agent_messages m
set conversation_id = d.canonical_id
from duplicates d where m.conversation_id = d.id;

with ranked as (
  select id, row_number() over (partition by user_id order by created_at asc, id asc) as position
  from public.agent_conversations
)
delete from public.agent_conversations c
using ranked r where c.id = r.id and r.position > 1;

create unique index if not exists agent_conversations_user_id_unique
  on public.agent_conversations(user_id);

create or replace function public.append_agent_message(
  p_role text, p_text text, p_grounding jsonb, p_provider text, p_model text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  conv uuid;
  msg_id uuid;
begin
  if uid is null then return null; end if;
  if p_role is null or p_role not in ('user', 'agent') then return null; end if;
  if p_text is null or length(p_text) < 1 or length(p_text) > 20000 then return null; end if;
  if p_grounding is not null and jsonb_typeof(p_grounding) is distinct from 'array' then
    p_grounding := '[]'::jsonb;
  end if;
  insert into public.agent_conversations(user_id)
  values (uid)
  on conflict (user_id) do update set updated_at = clock_timestamp()
  returning id into conv;

  insert into public.agent_messages(conversation_id, user_id, role, text, grounding, provider, model)
  values (conv, uid, p_role, p_text, coalesce(p_grounding, '[]'::jsonb), p_provider, p_model)
  returning id into msg_id;
  return msg_id;
end $$;

revoke all on function public.append_agent_message(text, text, jsonb, text, text) from public;
grant execute on function public.append_agent_message(text, text, jsonb, text, text) to authenticated;

-- The authenticated quota path must not silently return zero when its caller
-- cannot read the spend ledger. Service-role operators may still query totals.
create or replace function public.user_ai_spend_usd(p_user_id uuid, p_since timestamptz)
returns numeric
language plpgsql security definer set search_path = ''
as $$
declare total numeric(12,6);
begin
  if p_user_id is null then raise exception 'User id is required'; end if;
  if auth.role() is distinct from 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'Not authorized to read another user spend ledger';
  end if;
  select coalesce(sum(estimated_cost_usd), 0) into total
  from public.ai_usage_observations
  where user_id = p_user_id and outcome = 'provider_completed'
    and (p_since is null or created_at >= p_since);
  return round(total, 6);
end $$;

revoke all on function public.user_ai_spend_usd(uuid, timestamptz) from public;
grant execute on function public.user_ai_spend_usd(uuid, timestamptz) to authenticated, service_role;

-- Never start a provider call unless its exact model has an active price row.
create or replace function public.begin_ai_usage(p_task text, p_provider text, p_model text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); result uuid;
begin
  if uid is null then return null; end if;
  if p_task is null or p_task not in (
    'extraction','matching','cv','cover_letter','readiness','interview','career','email'
  ) or p_provider is null or p_provider not in ('groq','openai','anthropic','google')
    or p_model is null or length(p_model) not between 1 and 160
    or p_model !~ '^[a-zA-Z0-9._:/-]+$' then
    raise exception 'Invalid usage metadata';
  end if;
  if not exists (
    select 1 from public.ai_model_configs
    where provider = p_provider and model = p_model and is_active = true
  ) then
    raise exception 'AI model pricing is missing or inactive';
  end if;
  if not public.consume_ai_request() then return null; end if;
  insert into public.ai_usage_observations(user_id,task,provider,model)
  values(uid,p_task,p_provider,p_model) returning id into result;
  return result;
end $$;

revoke all on function public.begin_ai_usage(text, text, text) from public;
grant execute on function public.begin_ai_usage(text, text, text) to authenticated;

-- A missing/inactive price is an accounting failure, not a free provider call.
create or replace function public.finish_ai_usage(p_id uuid, p_success boolean, p_input integer, p_output integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  usage_row public.ai_usage_observations%rowtype;
  price numeric(10,6);
  outprice numeric(10,6);
  cost numeric(12,6);
begin
  if uid is null or p_id is null or p_success is null
    or (p_input is not null and p_input not between 0 and 100000000)
    or (p_output is not null and p_output not between 0 and 100000000)
    or (not p_success and (p_input is not null or p_output is not null)) then
    return false;
  end if;
  select * into usage_row from public.ai_usage_observations
  where id = p_id and user_id = uid for update;
  if not found or usage_row.outcome is distinct from 'pending' then return false; end if;
  select input_usd_per_million, output_usd_per_million into price, outprice
  from public.ai_model_configs
  where provider = usage_row.provider and model = usage_row.model and is_active = true;
  if not found or price is null or outprice is null or price < 0 or outprice < 0 then
    raise exception 'AI model pricing disappeared or became invalid before usage could be recorded';
  end if;
  cost := price * coalesce(p_input,0) / 1000000.0
        + outprice * coalesce(p_output,0) / 1000000.0;
  update public.ai_usage_observations
  set outcome = case when p_success then 'provider_completed' else 'provider_failed' end,
      input_tokens = p_input,
      output_tokens = p_output,
      estimated_cost_usd = round(cost, 6),
      pricing_snapshot = usage_row.provider || '/' || usage_row.model,
      finished_at = clock_timestamp()
  where id = p_id and user_id = uid and outcome = 'pending';
  return found;
end $$;

revoke all on function public.finish_ai_usage(uuid, boolean, integer, integer) from public;
grant execute on function public.finish_ai_usage(uuid, boolean, integer, integer) to authenticated;

-- Status and notes move together under the same row lock. Repeating the current
-- status is allowed for notes-only edits; all other changes follow the transition table.
create or replace function public.update_application_with_transition(p_id uuid, p_to text, p_notes text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare uid uuid := auth.uid(); app_row public.applications%rowtype;
begin
  if uid is null or p_id is null or p_to is null or p_notes is null or length(p_notes) > 6000 then
    return 'invalid';
  end if;
  select * into app_row from public.applications where id = p_id and user_id = uid for update;
  if not found then return 'not_found'; end if;
  if app_row.status is distinct from p_to then
    if not public.can_transition_application(app_row.status, p_to) then return 'invalid_transition'; end if;
    update public.applications set status = p_to, notes = p_notes, updated_at = clock_timestamp()
    where id = p_id and user_id = uid;
  else
    update public.applications set notes = p_notes, updated_at = clock_timestamp()
    where id = p_id and user_id = uid;
  end if;
  return p_to;
end $$;

revoke all on function public.update_application_with_transition(uuid, text, text) from public;
grant execute on function public.update_application_with_transition(uuid, text, text) to authenticated;
