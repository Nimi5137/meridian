create or replace function public.activate_affiliate_program_settings(p_actor uuid,p_settings jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare next_version integer; inserted public.affiliate_program_settings%rowtype; previous public.affiliate_program_settings%rowtype;
begin
 if p_actor is null or jsonb_typeof(p_settings)<>'object' then raise exception 'Invalid settings'; end if;
 select * into previous from public.affiliate_program_settings where active=true for update;
 select coalesce(max(version),0)+1 into next_version from public.affiliate_program_settings;
 update public.affiliate_program_settings set active=false where active=true;
 insert into public.affiliate_program_settings(version,active,commission_bps,commission_duration_months,attribution_window_days,payment_unlock_count,payout_minimum_minor,payout_currency,refund_hold_days,recruitment_open,geographic_scope,created_by)
 values(next_version,true,(p_settings->>'commission_bps')::integer,(p_settings->>'commission_duration_months')::integer,(p_settings->>'attribution_window_days')::integer,(p_settings->>'payment_unlock_count')::integer,(p_settings->>'payout_minimum_minor')::integer,p_settings->>'payout_currency',(p_settings->>'refund_hold_days')::integer,(p_settings->>'recruitment_open')::boolean,p_settings->>'geographic_scope',p_actor)
 returning * into inserted;
 insert into public.affiliate_audit_log(actor_user_id,action,entity_type,entity_id,before_state,after_state)
 values(p_actor,'activate_settings','affiliate_program_settings',next_version::text,to_jsonb(previous),to_jsonb(inserted));
 return next_version;
end $$;
revoke all on function public.activate_affiliate_program_settings(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.activate_affiliate_program_settings(uuid,jsonb) to service_role;

create or replace function public.activate_affiliate_pricing_scenario(p_actor uuid,p_settings jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare next_version integer; inserted public.affiliate_pricing_scenarios%rowtype; previous public.affiliate_pricing_scenarios%rowtype;
begin
 if p_actor is null or jsonb_typeof(p_settings)<>'object' then raise exception 'Invalid pricing scenario'; end if;
 select * into previous from public.affiliate_pricing_scenarios where active=true for update;
 select coalesce(max(version),0)+1 into next_version from public.affiliate_pricing_scenarios;
 update public.affiliate_pricing_scenarios set active=false where active=true;
 insert into public.affiliate_pricing_scenarios(version,active,currency,monthly_prices,annual_prices,monthly_ai_cost_minor,payment_processing_bps,fixed_monthly_cost_minor,tax_rate_bps,created_by)
 values(next_version,true,p_settings->>'currency',p_settings->'monthly_prices',p_settings->'annual_prices',p_settings->'monthly_ai_cost_minor',(p_settings->>'payment_processing_bps')::integer,(p_settings->>'fixed_monthly_cost_minor')::bigint,(p_settings->>'tax_rate_bps')::integer,p_actor)
 returning * into inserted;
 insert into public.affiliate_audit_log(actor_user_id,action,entity_type,entity_id,before_state,after_state)
 values(p_actor,'activate_pricing_scenario','affiliate_pricing_scenarios',next_version::text,to_jsonb(previous),to_jsonb(inserted));
 return next_version;
end $$;
revoke all on function public.activate_affiliate_pricing_scenario(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.activate_affiliate_pricing_scenario(uuid,jsonb) to service_role;
