import {NextResponse} from 'next/server';
import {z} from 'zod';
import {requireUser} from '@/lib/auth';
import {adminClient} from '@/lib/supabase/admin';
import {activeProgramme} from '@/lib/affiliates/config';
import {attributeNewCustomer,newReferralCode} from '@/lib/affiliates/attribution';
const input=z.object({displayName:z.string().trim().min(2).max(100),countryCode:z.string().regex(/^[A-Z]{2}$/),acceptTerms:z.literal(true),referralCode:z.string().max(20).optional()});
export async function POST(request:Request){
 const parsed=input.safeParse(await request.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:'Please complete the required fields.'},{status:400});
 try{
  const {user}=await requireUser();const settings=await activeProgramme();if(!settings.recruitment_open)return NextResponse.json({error:'Affiliate registration is currently closed.'},{status:403});
  const db=adminClient();const existing=await db.from('affiliates').select('id').eq('user_id',user.id).maybeSingle();if(existing.data)return NextResponse.json({error:'An affiliate account already exists.'},{status:409});
  let code=newReferralCode();for(let attempt=0;attempt<5;attempt++){const taken=await db.from('affiliates').select('id').eq('referral_code',code).maybeSingle();if(!taken.data)break;code=newReferralCode();}
  const inserted=await db.from('affiliates').insert({user_id:user.id,referral_code:code,status:'pending',display_name:parsed.data.displayName,country_code:parsed.data.countryCode,terms_version:'affiliate-terms-v1'}).select('id,referral_code,status').single();
  if(inserted.error||!inserted.data)throw new Error('Affiliate registration failed');
  const cookie=request.headers.get('cookie')||'';const token=cookie.match(/(?:^|;\\s*)meridian_referral=([^;]+)/)?.[1]||null;
  const attribution=await attributeNewCustomer(user.id,token,parsed.data.referralCode||null);
  return NextResponse.json({affiliate:inserted.data,attribution},{status:201});
 }catch{return NextResponse.json({error:'Could not complete affiliate registration.'},{status:500});}
}
