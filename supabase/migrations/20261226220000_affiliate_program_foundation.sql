-- Configurable affiliate programme foundation. All money is stored in integer minor units.
create table public.affiliate_program_settings (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique,
  effective_at timestamptz not null default now(),
  active boolean not null default false,
  commission_bps integer not null check (commission_bps between 0 and 10000),
  commission_duration_months integer not null check (commission_duration_months between 1 and 60),
  attribution_window_days integer not null check (attribution_window_days between 1 and 90),
  payment_unlock_count integer not null check (payment_unlock_count between 1 and 12),
  payout_minimum_minor integer not null check (payout_minimum_minor >= 0),
  payout_currency text not null default 'eur' check (payout_currency ~ '^[a-z]{3}$'),
  refund_hold_days integer not null check (refund_hold_days between 0 and 180),
  recruitment_open boolean not null default true,
  geographic_scope text not null default 'international' check (geographic_scope in ('international','restricted')),
  revenue_basis text not null default 'excluding_tax_discounts_refunds_chargebacks',
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create unique index affiliate_one_active_settings on public.affiliate_program_settings(active) where active;

insert into public.affiliate_program_settings(version,active,commission_bps,commission_duration_months,attribution_window_days,payment_unlock_count,payout_minimum_minor,payout_currency,refund_hold_days,recruitment_open,geographic_scope)
values (1,true,2500,12,30,2,5000,'eur',30,true,'international');

create table public.affiliates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  referral_code text not null unique check (referral_code ~ '^[A-Z0-9]{6,20}$'),
  status text not null default 'pending' check (status in ('pending','active','suspended','rejected')),
  display_name text not null,
  country_code text,
  payout_provider text,
  payout_account_ref text,
  terms_version text not null,
  terms_accepted_at timestamptz not null default now(),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.affiliate_clicks (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id) on delete cascade,
  click_token_hash text not null unique,
  landing_path text not null default '/',
  referrer_host text,
  clicked_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index affiliate_clicks_affiliate_date on public.affiliate_clicks(affiliate_id,clicked_at desc);
create table public.affiliate_attributions (
  id uuid primary key default gen_random_uuid(),
  referred_user_id uuid not null unique references auth.users(id) on delete cascade,
  affiliate_id uuid not null references public.affiliates(id),
  click_id uuid references public.affiliate_clicks(id),
  attribution_method text not null check (attribution_method in ('click','referral_code')),
  attributed_at timestamptz not null default now(),
  first_paid_at timestamptz,
  commission_expires_at timestamptz,
  successful_payment_count integer not null default 0 check (successful_payment_count >= 0),
  unlock_reached_at timestamptz,
  locked_terms_version integer not null,
  created_at timestamptz not null default now()
);
create index affiliate_attributions_affiliate on public.affiliate_attributions(affiliate_id,attributed_at desc);
create table public.affiliate_invoice_events (
  invoice_id text primary key,
  referred_user_id uuid not null references auth.users(id),
  affiliate_id uuid not null references public.affiliates(id),
  payment_number integer not null check (payment_number > 0),
  paid_at timestamptz not null,
  currency text not null check (currency ~ '^[a-z]{3}$'),
  eligible_revenue_minor bigint not null check (eligible_revenue_minor >= 0),
  commission_minor bigint not null check (commission_minor >= 0),
  settings_version integer not null,
  created_at timestamptz not null default now()
);
create table public.affiliate_commissions (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id),
  referred_user_id uuid not null references auth.users(id),
  invoice_id text not null unique references public.affiliate_invoice_events(invoice_id),
  settings_version integer not null,
  currency text not null check (currency ~ '^[a-z]{3}$'),
  eligible_revenue_minor bigint not null check (eligible_revenue_minor >= 0),
  commission_minor bigint not null check (commission_minor >= 0),
  status text not null default 'pending_unlock' check (status in ('pending_unlock','pending_hold','approved','paid','reversed')),
  payable_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index affiliate_commissions_payable on public.affiliate_commissions(affiliate_id,status,payable_at);
create table public.affiliate_payouts (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates(id),
  provider text not null,
  provider_reference text,
  currency text not null check (currency ~ '^[a-z]{3}$'),
  amount_minor bigint not null check (amount_minor > 0),
  status text not null default 'pending_review' check (status in ('pending_review','approved','processing','paid','failed','cancelled')),
  requested_at timestamptz not null default now(),
  processed_at timestamptz
);
create table public.affiliate_payout_items (
  payout_id uuid not null references public.affiliate_payouts(id),
  commission_id uuid not null unique references public.affiliate_commissions(id),
  amount_minor bigint not null check (amount_minor > 0),
  primary key(payout_id,commission_id)
);
create table public.affiliate_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id text,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now()
);
create table public.affiliate_webhook_events (
  event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);

alter table public.affiliate_program_settings enable row level security;
alter table public.affiliates enable row level security;
alter table public.affiliate_clicks enable row level security;
alter table public.affiliate_attributions enable row level security;
alter table public.affiliate_invoice_events enable row level security;
alter table public.affiliate_commissions enable row level security;
alter table public.affiliate_payouts enable row level security;
alter table public.affiliate_payout_items enable row level security;
alter table public.affiliate_audit_log enable row level security;
alter table public.affiliate_webhook_events enable row level security;

create policy affiliate_self_read on public.affiliates for select to authenticated using(user_id=(select auth.uid()));
create policy affiliate_attribution_self_read on public.affiliate_attributions for select to authenticated using(referred_user_id=(select auth.uid()) or affiliate_id in (select id from public.affiliates where user_id=(select auth.uid())));
create policy affiliate_commission_self_read on public.affiliate_commissions for select to authenticated using(affiliate_id in (select id from public.affiliates where user_id=(select auth.uid())));
create policy affiliate_payout_self_read on public.affiliate_payouts for select to authenticated using(affiliate_id in (select id from public.affiliates where user_id=(select auth.uid())));
create policy affiliate_payout_items_self_read on public.affiliate_payout_items for select to authenticated using(payout_id in (select id from public.affiliate_payouts where affiliate_id in (select id from public.affiliates where user_id=(select auth.uid()))));

grant select on public.affiliates,public.affiliate_attributions,public.affiliate_commissions,public.affiliate_payouts,public.affiliate_payout_items to authenticated;
grant select,insert,update on public.affiliate_program_settings,public.affiliates,public.affiliate_clicks,public.affiliate_attributions,public.affiliate_invoice_events,public.affiliate_commissions,public.affiliate_payouts,public.affiliate_payout_items,public.affiliate_audit_log,public.affiliate_webhook_events to service_role;
grant usage,select on sequence public.affiliate_audit_log_id_seq to service_role;

create or replace function public.record_affiliate_paid_invoice(
 p_invoice_id text,p_user_id uuid,p_paid_at timestamptz,p_currency text,p_eligible_revenue_minor bigint
) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.affiliate_attributions%rowtype; s public.affiliate_program_settings%rowtype;
declare payment_no integer; commission_amount bigint; expiry timestamptz; hold_until timestamptz;
begin
 if p_invoice_id is null or length(p_invoice_id)>255 or p_eligible_revenue_minor<0 or p_currency !~ '^[a-z]{3}$' then raise exception 'Invalid invoice data'; end if;
 select * into a from public.affiliate_attributions where referred_user_id=p_user_id for update;
 if not found then return jsonb_build_object('recorded',false,'reason','no_attribution'); end if;
 if exists(select 1 from public.affiliate_invoice_events where invoice_id=p_invoice_id) then return jsonb_build_object('recorded',false,'reason','duplicate'); end if;
 if a.first_paid_at is null then
   select * into s from public.affiliate_program_settings where active=true;
   if not found then raise exception 'Affiliate settings unavailable'; end if;
   update public.affiliate_attributions set first_paid_at=p_paid_at,commission_expires_at=p_paid_at + make_interval(months=>s.commission_duration_months),successful_payment_count=1 where id=a.id returning * into a;
 else
   select * into s from public.affiliate_program_settings where active=true;
   if not found then raise exception 'Affiliate settings unavailable'; end if;
   update public.affiliate_attributions set successful_payment_count=successful_payment_count+1 where id=a.id returning * into a;
 end if;
 payment_no:=a.successful_payment_count;
 expiry:=a.commission_expires_at;
 commission_amount:=case when p_paid_at < expiry then floor(p_eligible_revenue_minor::numeric*s.commission_bps/10000)::bigint else 0 end;
 insert into public.affiliate_invoice_events(invoice_id,referred_user_id,affiliate_id,payment_number,paid_at,currency,eligible_revenue_minor,commission_minor,settings_version)
 values(p_invoice_id,p_user_id,a.affiliate_id,payment_no,p_paid_at,p_currency,p_eligible_revenue_minor,commission_amount,s.version);
 if commission_amount>0 then
   insert into public.affiliate_commissions(affiliate_id,referred_user_id,invoice_id,settings_version,currency,eligible_revenue_minor,commission_minor,status)
   values(a.affiliate_id,p_user_id,p_invoice_id,s.version,p_currency,p_eligible_revenue_minor,commission_amount,'pending_unlock');
 end if;
 if payment_no>=s.payment_unlock_count and a.unlock_reached_at is null then
   hold_until:=p_paid_at + make_interval(days=>s.refund_hold_days);
   update public.affiliate_attributions set unlock_reached_at=p_paid_at where id=a.id;
   update public.affiliate_commissions set status='pending_hold',payable_at=hold_until,updated_at=now()
    where referred_user_id=p_user_id and status='pending_unlock';
 end if;
 return jsonb_build_object('recorded',true,'payment_number',payment_no,'commission_minor',commission_amount,'settings_version',s.version,'unlocked',payment_no>=s.payment_unlock_count);
end $$;
revoke all on function public.record_affiliate_paid_invoice(text,uuid,timestamptz,text,bigint) from public,anon,authenticated;
grant execute on function public.record_affiliate_paid_invoice(text,uuid,timestamptz,text,bigint) to service_role;

create or replace function public.reverse_affiliate_invoice(p_invoice_id text) returns boolean language plpgsql security definer set search_path='' as $$
declare changed integer;
begin
 update public.affiliate_commissions set status='reversed',updated_at=now() where invoice_id=p_invoice_id and status<>'reversed';
 get diagnostics changed=row_count;
 return changed>0;
end $$;
revoke all on function public.reverse_affiliate_invoice(text) from public,anon,authenticated;
grant execute on function public.reverse_affiliate_invoice(text) to service_role;
