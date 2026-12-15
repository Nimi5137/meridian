-- Atomic per-user AI spend reservations.
-- The preflight quota read remains useful for UX, but the reservation below is
-- the enforcement point: concurrent requests for one user serialize before
-- provider work starts and include in-flight estimated cost in the cap.

alter table public.ai_usage_observations
  add column if not exists reserved_cost_usd numeric(12,6) not null default 0,
  add column if not exists reservation_expires_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.ai_usage_observations'::regclass
      and conname='ai_usage_observations_reserved_cost_check'
  ) then
    alter table public.ai_usage_observations
      add constraint ai_usage_observations_reserved_cost_check
      check (reserved_cost_usd >= 0);
  end if;
end $$;

create index if not exists ai_usage_observations_active_reservations_idx
  on public.ai_usage_observations(user_id, created_at, reservation_expires_at)
  where reserved_cost_usd > 0;

create index if not exists ai_usage_observations_user_hourly_idx
  on public.ai_usage_observations(user_id, created_at desc);

create table if not exists public.ai_spend_policy (
  id smallint primary key default 1 check (id = 1),
  monthly_cap_usd numeric(12,6) not null default 15 check (monthly_cap_usd > 0),
  max_request_reservation_usd numeric(12,6) not null default 2.5 check (max_request_reservation_usd > 0),
  max_input_tokens_per_request integer not null default 100000 check (max_input_tokens_per_request between 1 and 1000000),
  max_output_tokens_per_request integer not null default 8192 check (max_output_tokens_per_request between 1 and 100000),
  reservation_ttl_minutes integer not null default 10 check (reservation_ttl_minutes between 1 and 120),
  active boolean not null default true,
  updated_at timestamptz not null default clock_timestamp()
);

insert into public.ai_spend_policy(id)
values (1)
on conflict (id) do nothing;

alter table public.ai_spend_policy enable row level security;
revoke all on public.ai_spend_policy from public, anon, authenticated;
grant select, insert, update, delete on public.ai_spend_policy to service_role;
grant select, insert, update on public.ai_usage_observations to service_role;
grant select on public.active_ai_models to service_role;

-- Internal atomic reservation implementation. The user-level advisory lock
-- prevents two concurrent calls from both spending the same remaining budget.
create or replace function public._reserve_ai_usage_for_user(
  p_user_id uuid,
  p_task text,
  p_provider text,
  p_model text,
  p_input_tokens_estimate integer,
  p_output_tokens_max integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  policy_row public.ai_spend_policy%rowtype;
  input_price numeric(10,6);
  output_price numeric(10,6);
  reservation numeric(12,6);
  used numeric(12,6);
  requests_last_hour integer;
  month_start timestamptz;
  result uuid;
begin
  if p_user_id is null
    or p_task is null or p_task not in (
      'extraction','matching','cv','cover_letter','readiness','interview','career','email'
    )
    or p_provider is null or p_provider not in ('groq','openai','anthropic','google')
    or p_model is null or length(p_model) not between 1 and 160
    or p_model !~ '^[a-zA-Z0-9._:/-]+$'
    or p_input_tokens_estimate is null or p_input_tokens_estimate < 1
    or p_output_tokens_max is null or p_output_tokens_max < 1 then
    raise exception 'Invalid AI reservation metadata';
  end if;

  select * into policy_row
  from public.ai_spend_policy
  where id=1 and active=true
  for share;
  if not found then raise exception 'AI spend policy is unavailable'; end if;

  if p_input_tokens_estimate > policy_row.max_input_tokens_per_request
    or p_output_tokens_max > policy_row.max_output_tokens_per_request then
    raise exception 'AI request exceeds the configured token reservation limit';
  end if;

  select input_usd_per_million, output_usd_per_million
    into input_price, output_price
  from public.active_ai_models
  where provider=p_provider and model=p_model;
  if not found or input_price is null or output_price is null
    or input_price < 0 or output_price < 0 then
    raise exception 'AI model pricing is missing or invalid';
  end if;

  reservation := round(
    (input_price * p_input_tokens_estimate + output_price * p_output_tokens_max) / 1000000.0,
    6
  );
  if reservation > policy_row.max_request_reservation_usd then
    return null;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text, 0)
  );

  -- Release reservations left behind by crashed or timed-out requests.
  update public.ai_usage_observations
  set outcome = case when outcome='pending' then 'provider_failed' else outcome end,
      reserved_cost_usd = 0,
      reservation_expires_at = null,
      finished_at = coalesce(finished_at, clock_timestamp())
  where user_id=p_user_id
    and outcome in ('pending','provider_failed')
    and reserved_cost_usd > 0
    and reservation_expires_at <= clock_timestamp();

  month_start := date_trunc('month', clock_timestamp() at time zone 'UTC') at time zone 'UTC';
  select coalesce(sum(
    case
      when outcome='provider_completed' then coalesce(estimated_cost_usd,0)
      when outcome in ('pending','provider_failed')
        and reservation_expires_at > clock_timestamp() then reserved_cost_usd
      else 0
    end
  ),0)
  into used
  from public.ai_usage_observations
  where user_id=p_user_id and created_at >= month_start;

  if used + reservation > policy_row.monthly_cap_usd then
    return null;
  end if;

  -- The advisory lock above makes this count-and-insert rate check atomic.
  select count(*) into requests_last_hour
  from public.ai_usage_observations
  where user_id=p_user_id and created_at >= clock_timestamp() - interval '1 hour';
  if requests_last_hour >= 10 then return null; end if;

  insert into public.ai_usage_observations(
    user_id,task,provider,model,outcome,reserved_cost_usd,reservation_expires_at
  )
  values(
    p_user_id,p_task,p_provider,p_model,'pending',reservation,
    clock_timestamp() + make_interval(mins => policy_row.reservation_ttl_minutes)
  )
  returning id into result;

  return result;
end;
$$;

revoke all on function public._reserve_ai_usage_for_user(uuid,text,text,text,integer,integer)
  from public, anon, authenticated;
grant execute on function public._reserve_ai_usage_for_user(uuid,text,text,text,integer,integer)
  to service_role;

-- Server-only entry point: request estimates are supplied by trusted server
-- code, never by a browser-authenticated RPC caller.
create or replace function public.reserve_ai_usage(
  p_user_id uuid,
  p_task text,
  p_provider text,
  p_model text,
  p_input_tokens_estimate integer,
  p_output_tokens_max integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  return public._reserve_ai_usage_for_user(
    p_user_id,p_task,p_provider,p_model,p_input_tokens_estimate,p_output_tokens_max
  );
end;
$$;

revoke all on function public.reserve_ai_usage(uuid,text,text,text,integer,integer)
  from public, anon, authenticated;
grant execute on function public.reserve_ai_usage(uuid,text,text,text,integer,integer)
  to service_role;

-- Preserve compatibility with an older web process during a rolling deploy.
-- The old signature cannot choose a cheap reservation: it reserves the full
-- policy maximum and therefore remains fail-closed.
create or replace function public.begin_ai_usage(p_task text, p_provider text, p_model text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  policy_row public.ai_spend_policy%rowtype;
begin
  if uid is null then return null; end if;
  select * into policy_row from public.ai_spend_policy where id=1 and active=true;
  if not found then raise exception 'AI spend policy is unavailable'; end if;
  return public._reserve_ai_usage_for_user(
    uid,p_task,p_provider,p_model,
    policy_row.max_input_tokens_per_request,
    policy_row.max_output_tokens_per_request
  );
end;
$$;

grant execute on function public.begin_ai_usage(text,text,text) to authenticated;

-- Internal completion implementation. A provider failure keeps its reservation
-- until the short expiry window because its exact provider-side charge is unknown.
create or replace function public._finish_ai_usage_for_user(
  p_user_id uuid,
  p_id uuid,
  p_success boolean,
  p_input integer,
  p_output integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  usage_row public.ai_usage_observations%rowtype;
  input_price numeric(10,6);
  output_price numeric(10,6);
  cost numeric(12,6);
begin
  if p_user_id is null or p_id is null or p_success is null
    or (p_input is not null and p_input not between 0 and 100000000)
    or (p_output is not null and p_output not between 0 and 100000000)
    or (not p_success and (p_input is not null or p_output is not null))
    or (p_success and (p_input is null or p_output is null)) then
    return false;
  end if;

  select * into usage_row
  from public.ai_usage_observations
  where id=p_id and user_id=p_user_id
  for update;
  if not found or usage_row.outcome is distinct from 'pending' then
    return false;
  end if;

  select input_usd_per_million, output_usd_per_million
    into input_price, output_price
  from public.active_ai_models
  where provider=usage_row.provider and model=usage_row.model;
  if not found or input_price is null or output_price is null
    or input_price < 0 or output_price < 0 then
    raise exception 'AI model pricing disappeared or became invalid before usage could be recorded';
  end if;

  if p_success then
    cost := round(
      input_price * p_input / 1000000.0 + output_price * p_output / 1000000.0,
      6
    );
    update public.ai_usage_observations
    set outcome='provider_completed',
        input_tokens=p_input,
        output_tokens=p_output,
        estimated_cost_usd=cost,
        reserved_cost_usd=0,
        reservation_expires_at=null,
        pricing_snapshot=usage_row.provider || '/' || usage_row.model,
        finished_at=clock_timestamp()
    where id=p_id and user_id=p_user_id and outcome='pending';
    -- Record actual cost even when it exceeded the reservation, but withhold
    -- provider output from the caller so the cap cannot be silently bypassed.
    return found and cost <= usage_row.reserved_cost_usd + 0.000001;
  end if;

  update public.ai_usage_observations
  set outcome='provider_failed',
      input_tokens=null,
      output_tokens=null,
      estimated_cost_usd=0,
      finished_at=clock_timestamp()
  where id=p_id and user_id=p_user_id and outcome='pending';
  return found;
end;
$$;

revoke all on function public._finish_ai_usage_for_user(uuid,uuid,boolean,integer,integer)
  from public, anon, authenticated;
grant execute on function public._finish_ai_usage_for_user(uuid,uuid,boolean,integer,integer)
  to service_role;

create or replace function public.finish_ai_usage_for_user(
  p_user_id uuid,
  p_id uuid,
  p_success boolean,
  p_input integer,
  p_output integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.role() is distinct from 'service_role' then
    raise exception 'Service role required';
  end if;
  return public._finish_ai_usage_for_user(p_user_id,p_id,p_success,p_input,p_output);
end;
$$;

revoke all on function public.finish_ai_usage_for_user(uuid,uuid,boolean,integer,integer)
  from public, anon, authenticated;
grant execute on function public.finish_ai_usage_for_user(uuid,uuid,boolean,integer,integer)
  to service_role;

-- Compatibility wrapper for the old authenticated signature.
create or replace function public.finish_ai_usage(p_id uuid,p_success boolean,p_input integer,p_output integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  policy_row public.ai_spend_policy%rowtype;
begin
  if uid is null then return false; end if;
  if p_success then
    -- This compatibility signature is callable with a user JWT. Never trust
    -- token counts supplied by that caller: charge the full maximum reserved
    -- amount instead of allowing a forged zero-token completion.
    select * into policy_row from public.ai_spend_policy where id=1 and active=true;
    if not found then raise exception 'AI spend policy is unavailable'; end if;
    return public._finish_ai_usage_for_user(
      uid,p_id,true,
      policy_row.max_input_tokens_per_request,
      policy_row.max_output_tokens_per_request
    );
  end if;
  return public._finish_ai_usage_for_user(uid,p_id,false,null,null);
end;
$$;

create or replace function public.user_ai_spend_usd(p_user_id uuid,p_since timestamptz)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare total numeric(12,6);
begin
  if p_user_id is null then raise exception 'User id is required'; end if;
  if auth.role() is distinct from 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'Not authorized to read another user spend ledger';
  end if;
  select coalesce(sum(
    case
      when outcome='provider_completed' then coalesce(estimated_cost_usd,0)
      when outcome in ('pending','provider_failed')
        and reservation_expires_at > clock_timestamp() then reserved_cost_usd
      else 0
    end
  ),0)
  into total
  from public.ai_usage_observations
  where user_id=p_user_id and (p_since is null or created_at >= p_since);
  return round(total,6);
end;
$$;

revoke all on function public.user_ai_spend_usd(uuid,timestamptz) from public, anon;
grant execute on function public.user_ai_spend_usd(uuid,timestamptz) to authenticated, service_role;

create or replace function public.user_ai_quota_status(p_user_id uuid,p_since timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  policy_row public.ai_spend_policy%rowtype;
  total numeric(12,6);
begin
  if p_user_id is null then raise exception 'User id is required'; end if;
  if auth.role() is distinct from 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'Not authorized to read another user spend ledger';
  end if;
  select * into policy_row from public.ai_spend_policy where id=1 and active=true;
  if not found then raise exception 'AI spend policy is unavailable'; end if;
  select coalesce(sum(
    case
      when outcome='provider_completed' then coalesce(estimated_cost_usd,0)
      when outcome in ('pending','provider_failed')
        and reservation_expires_at > clock_timestamp() then reserved_cost_usd
      else 0
    end
  ),0)
  into total
  from public.ai_usage_observations
  where user_id=p_user_id and (p_since is null or created_at >= p_since);
  return jsonb_build_object(
    'spent_usd',round(total,6),
    'cap_usd',policy_row.monthly_cap_usd
  );
end;
$$;

revoke all on function public.user_ai_quota_status(uuid,timestamptz) from public, anon;
grant execute on function public.user_ai_quota_status(uuid,timestamptz) to authenticated, service_role;

comment on table public.ai_spend_policy is
  'Server-managed AI spend and reservation policy. Only service_role may read or change it directly.';
comment on column public.ai_usage_observations.reserved_cost_usd is
  'Worst-case USD reserved before provider work; released on completion or after reservation expiry.';
