create table public.affiliate_commission_adjustments (
 id uuid primary key default gen_random_uuid(),
 commission_id uuid not null references public.affiliate_commissions(id),
 invoice_id text not null,
 currency text not null check(currency ~ '^[a-z]{3}$'),
 adjustment_minor bigint not null check(adjustment_minor<0),
 reason text not null check(reason in ('partial_refund','full_refund','dispute')),
 created_at timestamptz not null default now()
);
create index affiliate_commission_adjustments_invoice on public.affiliate_commission_adjustments(invoice_id,created_at);
alter table public.affiliate_commission_adjustments enable row level security;
grant select,insert on public.affiliate_commission_adjustments to service_role;

create or replace function public.adjust_affiliate_invoice_refund(p_invoice_id text,p_charge_amount bigint,p_refunded_amount bigint) returns boolean language plpgsql security definer set search_path='' as $$
declare c public.affiliate_commissions%rowtype; original_commission bigint; original_revenue bigint; prior_adjustments bigint; target_commission bigint; delta bigint; remaining bigint;
begin
 if p_charge_amount<=0 or p_refunded_amount<0 or p_refunded_amount>p_charge_amount then raise exception 'Invalid refund amounts'; end if;
 select * into c from public.affiliate_commissions where invoice_id=p_invoice_id for update;
 if not found then return false; end if;
 select commission_minor,eligible_revenue_minor into original_commission,original_revenue from public.affiliate_invoice_events where invoice_id=p_invoice_id;
 select coalesce(sum(adjustment_minor),0) into prior_adjustments from public.affiliate_commission_adjustments where commission_id=c.id;
 remaining:=p_charge_amount-p_refunded_amount;
 target_commission:=floor(original_commission::numeric*remaining/p_charge_amount)::bigint;
 delta:=target_commission-(original_commission+prior_adjustments);
 if delta=0 then return false; end if;
 insert into public.affiliate_commission_adjustments(commission_id,invoice_id,currency,adjustment_minor,reason)
 values(c.id,p_invoice_id,c.currency,delta,case when remaining=0 then 'full_refund' else 'partial_refund' end);
 if c.status<>'paid' then
   update public.affiliate_commissions set eligible_revenue_minor=floor(original_revenue::numeric*remaining/p_charge_amount)::bigint,commission_minor=target_commission,status=case when target_commission=0 then 'reversed' else status end,updated_at=now() where id=c.id;
 end if;
 return true;
end $$;
revoke all on function public.adjust_affiliate_invoice_refund(text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.adjust_affiliate_invoice_refund(text,bigint,bigint) to service_role;

create or replace function public.reverse_affiliate_invoice(p_invoice_id text) returns boolean language plpgsql security definer set search_path='' as $$
declare c public.affiliate_commissions%rowtype; original_commission bigint; prior_adjustments bigint; net_commission bigint;
begin
 select * into c from public.affiliate_commissions where invoice_id=p_invoice_id for update;
 if not found then return false; end if;
 select commission_minor into original_commission from public.affiliate_invoice_events where invoice_id=p_invoice_id;
 select coalesce(sum(adjustment_minor),0) into prior_adjustments from public.affiliate_commission_adjustments where commission_id=c.id;
 net_commission:=original_commission+prior_adjustments;
 if net_commission>0 then
   insert into public.affiliate_commission_adjustments(commission_id,invoice_id,currency,adjustment_minor,reason)
   values(c.id,p_invoice_id,c.currency,-net_commission,'dispute');
 end if;
 if c.status<>'paid' then update public.affiliate_commissions set commission_minor=0,eligible_revenue_minor=0,status='reversed',updated_at=now() where id=c.id; end if;
 return true;
end $$;
revoke all on function public.reverse_affiliate_invoice(text) from public,anon,authenticated;
grant execute on function public.reverse_affiliate_invoice(text) to service_role;
