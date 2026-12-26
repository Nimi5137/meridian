create or replace function public.adjust_affiliate_invoice_refund(p_invoice_id text,p_charge_amount bigint,p_refunded_amount bigint) returns boolean language plpgsql security definer set search_path='' as $$
declare c public.affiliate_commissions%rowtype; remaining bigint; adjusted bigint;
begin
 if p_charge_amount<=0 or p_refunded_amount<0 or p_refunded_amount>p_charge_amount then raise exception 'Invalid refund amounts'; end if;
 select * into c from public.affiliate_commissions where invoice_id=p_invoice_id for update;
 if not found or c.status='reversed' then return false; end if;
 remaining:=p_charge_amount-p_refunded_amount;
 adjusted:=floor(c.commission_minor::numeric*remaining/p_charge_amount)::bigint;
 update public.affiliate_commissions set eligible_revenue_minor=floor(eligible_revenue_minor::numeric*remaining/p_charge_amount)::bigint,commission_minor=adjusted,status=case when adjusted=0 then 'reversed' else status end,updated_at=now() where id=c.id;
 return true;
end $$;
revoke all on function public.adjust_affiliate_invoice_refund(text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.adjust_affiliate_invoice_refund(text,bigint,bigint) to service_role;

create or replace function public.request_affiliate_payout(p_user_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.affiliates%rowtype; s public.affiliate_program_settings%rowtype; payout_id uuid; payout_currency text; payout_amount bigint;
begin
 select * into a from public.affiliates where user_id=p_user_id for update;
 if not found or a.status<>'active' then raise exception 'Affiliate account is not eligible'; end if;
 if a.payout_provider is null or a.payout_account_ref is null then raise exception 'Payout onboarding is incomplete'; end if;
 select * into s from public.affiliate_program_settings where active=true;
 select c.currency,sum(c.commission_minor)::bigint into payout_currency,payout_amount
 from public.affiliate_commissions c
 where c.affiliate_id=a.id and c.status='approved' and c.payable_at<=now()
 and not exists(select 1 from public.affiliate_payout_items i where i.commission_id=c.id)
 group by c.currency order by c.currency limit 1;
 if payout_amount is null or payout_amount<s.payout_minimum_minor then raise exception 'Minimum payout not reached'; end if;
 if exists(select 1 from public.affiliate_commissions c where c.affiliate_id=a.id and c.status='approved' and c.payable_at<=now() and not exists(select 1 from public.affiliate_payout_items i where i.commission_id=c.id) and c.currency<>payout_currency) then raise exception 'Multiple currencies must be paid separately'; end if;
 insert into public.affiliate_payouts(affiliate_id,provider,currency,amount_minor,status) values(a.id,a.payout_provider,payout_currency,payout_amount,'pending_review') returning id into payout_id;
 insert into public.affiliate_payout_items(payout_id,commission_id,amount_minor)
 select payout_id,c.id,c.commission_minor from public.affiliate_commissions c
 where c.affiliate_id=a.id and c.status='approved' and c.payable_at<=now() and c.currency=payout_currency
 and not exists(select 1 from public.affiliate_payout_items i where i.commission_id=c.id);
 return jsonb_build_object('payout_id',payout_id,'amount_minor',payout_amount,'currency',payout_currency,'status','pending_review');
end $$;
revoke all on function public.request_affiliate_payout(uuid) from public,anon,authenticated;
grant execute on function public.request_affiliate_payout(uuid) to service_role;
