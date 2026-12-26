create table public.affiliate_pricing_scenarios (
 id uuid primary key default gen_random_uuid(),
 version integer not null unique,
 effective_at timestamptz not null default now(),
 active boolean not null default false,
 currency text not null default 'eur' check(currency ~ '^[a-z]{3}$'),
 monthly_prices jsonb not null default '{"plus":1999,"pro":3999}'::jsonb,
 annual_prices jsonb not null default '{"plus":19999,"pro":39999}'::jsonb,
 monthly_ai_cost_minor jsonb not null default '{"plus":0,"pro":0}'::jsonb,
 payment_processing_bps integer not null default 1500 check(payment_processing_bps between 0 and 5000),
 fixed_monthly_cost_minor bigint not null default 0 check(fixed_monthly_cost_minor>=0),
 tax_rate_bps integer not null default 0 check(tax_rate_bps between 0 and 5000),
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
create unique index affiliate_one_active_pricing_scenario on public.affiliate_pricing_scenarios(active) where active;
insert into public.affiliate_pricing_scenarios(version,active) values(1,true);
alter table public.affiliate_pricing_scenarios enable row level security;
grant select,insert,update on public.affiliate_pricing_scenarios to service_role;
grant usage,select on sequence public.affiliate_pricing_scenarios_id_seq to service_role;
