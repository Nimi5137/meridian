alter table public.affiliate_attributions alter column click_id drop not null;
alter table public.affiliate_attributions drop constraint affiliate_attributions_click_id_fkey;
alter table public.affiliate_attributions add constraint affiliate_attributions_click_id_fkey foreign key(click_id) references public.affiliate_clicks(id) on delete set null;

create or replace function public.gdpr_export_user(p_user_id uuid) returns jsonb
language plpgsql
security definer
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
    'profiles', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profiles where user_id = p_user_id) r)),
    'profile_skills', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_skills where user_id = p_user_id) r)),
    'profile_languages', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_languages where user_id = p_user_id) r)),
    'profile_work_authorizations', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_work_authorizations where user_id = p_user_id) r)),
    'profile_certifications', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_certifications where user_id = p_user_id) r)),
    'profile_licenses', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_licenses where user_id = p_user_id) r)),
    'profile_preferences', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_preferences where user_id = p_user_id) r)),
    'profile_field_sources', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_field_sources where user_id = p_user_id) r)),
    'career_entries', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,kind,title,organization,start_date,end_date,description,created_at,updated_at from public.career_entries where user_id = p_user_id) r)),
    'original_cvs', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,storage_path,filename,size_bytes,created_at from public.original_cvs where user_id = p_user_id) r)),
    'applications', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,status,notes,questions_version,created_at,updated_at from public.applications where user_id = p_user_id) r)),
    'application_documents', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,kind,content,provider,model,input_tokens,output_tokens,version_number,claims_json,approved_flag,approved_at,created_at from public.application_documents where user_id = p_user_id) r)),
    'application_questions', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,question,answer,sensitive,confirmed,created_at,updated_at from public.application_questions where user_id = p_user_id) r)),
    'reusable_answers', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,question,answer,sensitive,created_at,updated_at from public.reusable_answers where user_id = p_user_id) r)),
    'interviews', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,title,starts_at,timezone,location,notes,version,created_at,updated_at from public.interviews where user_id = p_user_id) r)),
    'agent_conversations', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,created_at,updated_at from public.agent_conversations where user_id = p_user_id) r)),
    'agent_messages', to_jsonb((select array_agg(row_to_json(r)) from (select id,conversation_id,user_id,role,text,grounding,provider,model,created_at from public.agent_messages where user_id = p_user_id) r)),
    'integration_connections', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,kind,account_email,connected_at from public.integration_connections where user_id = p_user_id) r)),
    'job_matches', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,analysis,provider,model,profile_updated_at,job_verified_at,created_at from public.job_matches where user_id = p_user_id) r)),
    'notifications', to_jsonb((select array_agg(row_to_json(r)) from (select notif_id,type,title,message,read_flag,created_at from public.notifications where user_id = p_user_id) r)),
    'ai_usage', to_jsonb((select array_agg(row_to_json(r)) from (select task,provider,model,input_tokens,output_tokens,estimated_cost_usd,outcome,created_at,finished_at from public.ai_usage_observations where user_id = p_user_id) r)),
    'ai_tasks', to_jsonb((select array_agg(row_to_json(r)) from (select task_id,type,status,model_used,provider,created_at,end_time from public.ai_tasks where user_id = p_user_id) r)),
    'ai_rate_windows', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,window_start,requests from public.ai_rate_windows where user_id = p_user_id) r)),
    'billing', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,stripe_customer_id,created_at from public.billing_customers where user_id = p_user_id) r)),
    'billing_subscriptions', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,stripe_subscription_id,stripe_customer_id,status,price_id,current_period_end,updated_at from public.billing_subscriptions where user_id = p_user_id) r)),
    'affiliates', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,referral_code,status,display_name,country_code,terms_version,terms_settings_version,terms_accepted_at,verified_at,created_at from public.affiliates where user_id=p_user_id) r)),
    'affiliate_attributions', to_jsonb((select array_agg(row_to_json(r)) from (select id,referred_user_id,affiliate_id,click_id,attribution_method,attributed_at,first_paid_at,commission_expires_at,successful_payment_count,unlock_reached_at,locked_terms_version from public.affiliate_attributions where referred_user_id=p_user_id or affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_commissions', to_jsonb((select array_agg(row_to_json(r)) from (select c.id,c.invoice_id,c.settings_version,c.currency,c.eligible_revenue_minor,c.commission_minor,c.status,c.payable_at,c.created_at from public.affiliate_commissions c where c.referred_user_id=p_user_id or c.affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_invoice_events', to_jsonb((select array_agg(row_to_json(r)) from (select invoice_id,referred_user_id,affiliate_id,payment_number,paid_at,currency,eligible_revenue_minor,commission_minor,settings_version from public.affiliate_invoice_events where referred_user_id=p_user_id or affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_clicks', to_jsonb((select array_agg(row_to_json(r)) from (select c.id,c.affiliate_id,c.landing_path,c.referrer_host,c.clicked_at,c.expires_at from public.affiliate_clicks c join public.affiliates a on a.id=c.affiliate_id where a.user_id=p_user_id) r)),
    'affiliate_terms_versions', to_jsonb((select array_agg(row_to_json(r)) from (select version,commission_bps,commission_duration_months,attribution_window_days,payment_unlock_count,payout_minimum_minor,payout_currency,refund_hold_days,recruitment_open,geographic_scope,effective_at from public.affiliate_program_settings where version in (select terms_settings_version from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_payouts', to_jsonb((select array_agg(row_to_json(r)) from (select p.id,p.provider,p.provider_reference,p.currency,p.amount_minor,p.status,p.requested_at,p.processed_at from public.affiliate_payouts p join public.affiliates a on a.id=p.affiliate_id where a.user_id=p_user_id) r)),
    'affiliate_payout_items', to_jsonb((select array_agg(row_to_json(r)) from (select i.payout_id,i.commission_id,i.amount_minor from public.affiliate_payout_items i join public.affiliate_payouts p on p.id=i.payout_id join public.affiliates a on a.id=p.affiliate_id where a.user_id=p_user_id) r)),
    'affiliate_commission_adjustments', to_jsonb((select array_agg(row_to_json(r)) from (select x.id,x.commission_id,x.invoice_id,x.currency,x.adjustment_minor,x.reason,x.created_at from public.affiliate_commission_adjustments x join public.affiliate_commissions c on c.id=x.commission_id where c.referred_user_id=p_user_id or c.affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r))
  ) into result;
  return result;
end $$;

revoke all on function public.gdpr_export_user(uuid) from public;
grant execute on function public.gdpr_export_user(uuid) to service_role;
