import 'server-only';
import {createHash,randomBytes} from 'node:crypto';
import {adminClient} from '@/lib/supabase/admin';
import {activeProgramme} from './config';

export function hashReferralToken(token:string){return createHash('sha256').update(token).digest('hex');}
export function newReferralCode(){return randomBytes(6).toString('hex').toUpperCase();}
export async function recordReferralClick(code:string,landingPath:string,referrerHost:string|null){
 const db=adminClient();const affiliate=await db.from('affiliates').select('id,status,terms_settings_version').eq('referral_code',code.toUpperCase()).maybeSingle();
 if(affiliate.error||!affiliate.data||affiliate.data.status!=='active')return null;
 const settings=await db.from('affiliate_program_settings').select('attribution_window_days').eq('version',affiliate.data.terms_settings_version).single();if(settings.error||!settings.data)return null;const token=randomBytes(32).toString('base64url');
 const saved=await db.from('affiliate_clicks').insert({affiliate_id:affiliate.data.id,click_token_hash:hashReferralToken(token),landing_path:landingPath.slice(0,500),referrer_host:referrerHost?.slice(0,255)||null,expires_at:new Date(Date.now()+settings.data.attribution_window_days*86400000).toISOString()});
 if(saved.error)throw new Error('Could not record affiliate click');return token;
}
export async function attributeNewCustomer(userId:string,token:string|null,referralCode:string|null){
 const db=adminClient();const existing=await db.from('affiliate_attributions').select('id').eq('referred_user_id',userId).maybeSingle();
 if(existing.data)return {attributed:false,reason:'already_attributed'};
 const customer=await db.from('billing_customers').select('stripe_customer_id').eq('user_id',userId).maybeSingle();
 const subscription=await db.from('billing_subscriptions').select('stripe_subscription_id').eq('user_id',userId).limit(1);
 if(customer.data||subscription.data?.length)return {attributed:false,reason:'existing_customer'};
 let clickId:string|null=null;let affiliateId:string|null=null;let method:'click'|'referral_code'='click';
 if(token){
  const click=await db.from('affiliate_clicks').select('id,affiliate_id,expires_at').eq('click_token_hash',hashReferralToken(token)).maybeSingle();
  if(click.data&&new Date(click.data.expires_at).getTime()>Date.now()){clickId=click.data.id;affiliateId=click.data.affiliate_id;}
 }
 if(!affiliateId&&referralCode){const affiliate=await db.from('affiliates').select('id').eq('referral_code',referralCode.toUpperCase()).eq('status','active').maybeSingle();if(affiliate.data){affiliateId=affiliate.data.id;method='referral_code';}}
 if(!affiliateId)return {attributed:false,reason:'no_valid_referral'};
 const affiliate=await db.from('affiliates').select('user_id,terms_settings_version').eq('id',affiliateId).single();
 if(affiliate.error||affiliate.data.user_id===userId)return {attributed:false,reason:'self_referral'};
 const result=await db.from('affiliate_attributions').insert({referred_user_id:userId,affiliate_id:affiliateId,click_id:clickId,attribution_method:method,locked_terms_version:affiliate.data.terms_settings_version});
 if(result.error)return {attributed:false,reason:'attribution_conflict'};
 return {attributed:true};
}
