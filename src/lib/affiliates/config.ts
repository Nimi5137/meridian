import 'server-only';
import {z} from 'zod';
import {adminClient} from '@/lib/supabase/admin';

export const programmeSchema=z.object({
 commission_bps:z.number().int().min(0).max(10000),
 commission_duration_months:z.number().int().min(1).max(60),
 attribution_window_days:z.number().int().min(1).max(90),
 payment_unlock_count:z.number().int().min(1).max(12),
 payout_minimum_minor:z.number().int().min(0).max(100000000),
 payout_currency:z.string().regex(/^[a-z]{3}$/),
 refund_hold_days:z.number().int().min(0).max(180),
 recruitment_open:z.boolean(),
 geographic_scope:z.enum(['international','restricted'])
});
export const pricingSchema=z.object({
 currency:z.string().regex(/^[a-z]{3}$/),
 monthly_prices:z.record(z.string(),z.number().int().min(0).max(100000000)),
 annual_prices:z.record(z.string(),z.number().int().min(0).max(100000000)),
 monthly_ai_cost_minor:z.record(z.string(),z.number().int().min(0).max(100000000)),
 payment_processing_bps:z.number().int().min(0).max(5000),
 fixed_monthly_cost_minor:z.number().int().min(0).max(10000000000),
 tax_rate_bps:z.number().int().min(0).max(5000)
});
export function isMeridianAdmin(userId:string){const ids=(process.env.ADMIN_USER_IDS||'').split(',').map(x=>x.trim()).filter(Boolean);return ids.includes(userId);}
export async function activeProgramme(){const db=adminClient();const {data,error}=await db.from('affiliate_program_settings').select('*').eq('active',true).single();if(error||!data)throw new Error('Affiliate programme settings are unavailable');return data;}
export async function activePricingScenario(){const db=adminClient();const {data,error}=await db.from('affiliate_pricing_scenarios').select('*').eq('active',true).single();if(error||!data)throw new Error('Pricing scenario is unavailable');return data;}
