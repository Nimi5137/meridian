import 'server-only';
import Stripe from 'stripe';
import {adminClient} from '@/lib/supabase/admin';
import {stripeClient} from '@/lib/billing/config';

export async function processAffiliateInvoice(invoice:Stripe.Invoice){
 if(invoice.status!=='paid'||invoice.amount_paid<=0||!invoice.id||!invoice.customer||!invoice.currency)return {recorded:false,reason:'not_paid'};
 const isSubscriptionInvoice=invoice.billing_reason?.startsWith('subscription_')===true;
 if(!isSubscriptionInvoice)return {recorded:false,reason:'not_recurring'};
 const customerId=typeof invoice.customer==='string'?invoice.customer:invoice.customer.id;
 const db=adminClient();const owner=await db.from('billing_customers').select('user_id').eq('stripe_customer_id',customerId).maybeSingle();
 if(owner.error||!owner.data)return {recorded:false,reason:'unknown_customer'};
 const eligible=invoice.total_excluding_tax;
 if(typeof eligible!=='number'||eligible<=0)return {recorded:false,reason:'no_eligible_revenue'};
 const paidAt=invoice.status_transitions?.paid_at?new Date(invoice.status_transitions.paid_at*1000).toISOString():new Date().toISOString();
 const result=await db.rpc('record_affiliate_paid_invoice',{p_invoice_id:invoice.id,p_user_id:owner.data.user_id,p_paid_at:paidAt,p_currency:invoice.currency.toLowerCase(),p_eligible_revenue_minor:eligible});
 if(result.error)throw new Error('Affiliate invoice processing failed');
 return result.data;
}
async function invoiceIdForCharge(charge:Stripe.Charge){
 const stripe=stripeClient();let invoiceId=typeof charge.invoice==='string'?charge.invoice:charge.invoice?.id;
 if(!invoiceId&&charge.payment_intent){
  const intentId=typeof charge.payment_intent==='string'?charge.payment_intent:charge.payment_intent.id;
  const intent=await stripe.paymentIntents.retrieve(intentId);
  const latest=typeof intent.latest_charge==='string'?intent.latest_charge:intent.latest_charge?.id;
  if(latest){const latestCharge=latest===charge.id?charge:await stripe.charges.retrieve(latest);invoiceId=typeof latestCharge.invoice==='string'?latestCharge.invoice:latestCharge.invoice?.id;}
 }
 return invoiceId;
}
export async function reverseAffiliateInvoiceFromCharge(charge:Stripe.Charge){
 const invoiceId=await invoiceIdForCharge(charge);if(!invoiceId)return false;
 const db=adminClient();const result=await db.rpc('reverse_affiliate_invoice',{p_invoice_id:invoiceId});
 if(result.error)throw new Error('Affiliate reversal failed');return Boolean(result.data);
}
export async function adjustAffiliateInvoiceRefundFromCharge(charge:Stripe.Charge){
 const invoiceId=await invoiceIdForCharge(charge);if(!invoiceId||charge.amount<=0)return false;
 const db=adminClient();const result=await db.rpc('adjust_affiliate_invoice_refund',{p_invoice_id:invoiceId,p_charge_amount:charge.amount,p_refunded_amount:charge.amount_refunded});
 if(result.error)throw new Error('Affiliate refund adjustment failed');return Boolean(result.data);
}

export async function reverseAffiliateInvoiceFromDispute(dispute:Stripe.Dispute){
 const chargeId=typeof dispute.charge==='string'?dispute.charge:dispute.charge?.id;
 if(!chargeId)return false;
 const charge=await stripeClient().charges.retrieve(chargeId);
 return reverseAffiliateInvoiceFromCharge(charge);
}
