-- Meridian AI provider/model configuration and per-call cost tracking.
--
-- Additive migration:
--  - ai_model_configs: canonical provider+model -> pricing + tier, configurable
--    (mid-tier/budget fallback pricing, input/output USD per million tokens).
--    This is the config-stored pricing used for cost estimation, so costs can
--    be tuned without code changes.
--  - Extends ai_usage_observations with the estimated cost of each call,
--    recorded when the call finishes, so per-user spend is tracked and can be
--    compared against quotas.
--  - seed_model_config: SECURITY DEFINER RPC to register/replace a model's
--    pricing config (admin/internal use).

create table public.ai_model_configs (
  provider text not null,
  model text not null,
  display_name text,
  input_usd_per_million numeric(10,6) not null default 0 check(input_usd_per_million >= 0),
  output_usd_per_million numeric(10,6) not null default 0 check(output_usd_per_million >= 0),
  tier text not null default 'mid' check(tier in ('high','mid','budget')),
  is_fallback boolean not null default false,
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (provider, model)
);

-- Seed pricing for the default provider models. These are configurable; the
-- application prefers high/mid tier with a budget fallback and records actual
-- spend against these rates.
insert into public.ai_model_configs(provider, model, display_name, input_usd_per_million, output_usd_per_million, tier, is_fallback, is_active) values
  ('anthropic','claude-sonnet-4','Claude Sonnet 4','3.000000','15.000000','high',false,true),
  ('anthropic','claude-haiku-4','Claude Haiku 4','1.000000','5.000000','mid',false,true),
  ('openai','gpt-5','GPT-5','2.000000','10.000000','high',false,true),
  ('openai','gpt-5-mini','GPT-5 mini','0.400000','2.000000','mid',false,true),
  ('google','gemini-2.5-flash','Gemini 2.5 Flash','0.300000','2.500000','budget',false,true),
  ('groq','groq-dev-fallback','Groq Dev Fallback','0.500000','3.000000','budget',true,true)
on conflict (provider, model) do nothing;

alter table public.ai_usage_observations
  add column if not exists estimated_cost_usd numeric(12,6),
  add column if not exists pricing_snapshot text;

-- Recalculate/record the estimated cost for a finished usage record using the
-- config-stored pricing for the provider/model at finish time.
create or replace function public.finish_ai_usage(p_id uuid, p_success boolean, p_input integer, p_output integer) returns boolean
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.ai_usage_observations%rowtype;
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
  select * into row from public.ai_usage_observations where id = p_id and user_id = uid for update;
  if not found or row.outcome is distinct from 'pending' then return false; end if;

  select input_usd_per_million, output_usd_per_million into price, outprice
  from public.ai_model_configs
  where provider = row.provider and model = row.model and is_active = true;

  cost := coalesce(price,0) * coalesce(p_input,0) / 1000000.0
        + coalesce(outprice,0) * coalesce(p_output,0) / 1000000.0;

  update public.ai_usage_observations
    set outcome = case when p_success then 'provider_completed' else 'provider_failed' end,
        input_tokens = p_input,
        output_tokens = p_output,
        estimated_cost_usd = round(cost, 6),
        pricing_snapshot = coalesce(row.provider,'') || '/' || coalesce(row.model,''),
        finished_at = clock_timestamp()
  where id = p_id and user_id = uid and outcome = 'pending';
  return found;
end $$;

-- Register/update a model pricing config.
create or replace function public.seed_model_config(
  p_provider text, p_model text, p_input numeric, p_output numeric,
  p_tier text, p_fallback boolean
) returns boolean
language plpgsql
security defineer
set search_path = ''
as $$
begin
  if p_provider is null or p_model is null or p_input is null or p_output is null or p_tier is null then
    return false;
  end if;
  if p_tier not in ('high','mid','budget') then
    return false;
  end if;
  insert into public.ai_model_configs(provider, model, input_usd_per_million, output_usd_per_million, tier, is_fallback, is_active, updated_at)
  values (p_provider, p_model, p_input, p_output, p_tier, p_fallback, true, clock_timestamp())
  on conflict (provider, model) do update set
    input_usd_per_million = excluded.input_usd_per_million,
    output_usd_per_million = excluded.output_usd_per_million,
    tier = excluded.tier,
    is_fallback = excluded.is_fallback,
    is_active = true,
    updated_at = clock_timestamp();
  return true;
end $$;

-- Read-only view of active model configs for the AI gateway.
create or replace view public.active_ai_models as
  select provider, model, display_name, input_usd_per_million, output_usd_per_million, tier, is_fallback
  from public.ai_model_configs where is_active = true;

alter table public.ai_model_configs enable row level security;
-- Reads are global for observability/config; no direct write policy (writes
-- go through seed_model_config).
create policy model_config_read on public.ai_model_configs for select to authenticated using(true);
grant select on public.ai_model_configs to authenticated;
grant select on public.ai_model_configs to service_role;
grant select on public.active_ai_models to authenticated;

revoke all on function public.seed_model_config(text, text, numeric, numeric, text, boolean) from public;
grant execute on function public.seed_model_config(text, text, numeric, numeric, text, boolean) to service_role;

-- Aggregate per-user spend helper for quota checks.
create or replace function public.user_ai_spend_usd(p_user_id uuid, p_since timestamptz) returns numeric
language plpgsql
security defineer
set search_path = ''
as $$
declare
  total numeric(12,6);
begin
  select coalesce(sum(estimated_cost_usd), 0) into total
  from public.ai_usage_observations
  where user_id = p_user_id
    and outcome = 'provider_completed'
    and (p_since is null or created_at >= p_since);
  return round(total, 6);
end $$;
revoke all on function public.user_ai_spend_usd(uuid, timestamptz) from public;
grant execute on function public.user_ai_spend_usd(uuid, timestamptz) to service_role;
