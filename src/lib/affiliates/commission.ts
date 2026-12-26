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
 if(!charge.payment_intent)return null;
 const intentId=typeof charge.payment_intent==='string'?charge.payment_intent:charge.payment_intent.id;
 const payments=await stripeClient().invoicePayments.list({payment:{type:'payment_intent',payment_intent:intentId},limit:10});
 const payment=payments.data.find(item=>item.status==='paid'&&Boolean(item.invoice));
 if(!payment)return null;
 return typeof payment.invoice==='string'?payment.invoice:payment.invoice.id;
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
