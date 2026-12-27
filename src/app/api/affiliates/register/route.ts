import {NextResponse} from 'next/server';
import {z} from 'zod';
import {requireUser} from '@/lib/auth';
import {adminClient} from '@/lib/supabase/admin';
import {activeProgramme} from '@/lib/affiliates/config';
import {newReferralCode} from '@/lib/affiliates/attribution';
import {affiliateApplicationSchema} from '@/lib/affiliates/application';
import {isIsoCountryCode} from '@/lib/countries';

const input=z.object({
  displayName:z.string().trim().min(2).max(100),
  countryCode:z.string().refine(isIsoCountryCode,{message:'Choose a valid country.'}),
  acceptTerms:z.literal(true),
  applicationProfile:affiliateApplicationSchema,
});

export async function POST(request:Request){
  const {user}=await requireUser();
  const parsed=input.safeParse(await request.json().catch(()=>null));
  if(!parsed.success){
    return NextResponse.json({error:'Please complete the required application fields and check the links.',issues:parsed.error.flatten()},{status:400});
  }

  try{
    const settings=await activeProgramme();
    if(!settings.recruitment_open){
      return NextResponse.json({error:'Affiliate registration is currently closed.'},{status:403});
    }

    const db=adminClient();
    const existing=await db.from('affiliates').select('id').eq('user_id',user.id).maybeSingle();
    if(existing.data){
      return NextResponse.json({error:'An affiliate account already exists.'},{status:409});
    }

    let code=newReferralCode();
    let available=false;
    for(let attempt=0;attempt<8;attempt++){
      const taken=await db.from('affiliates').select('id').eq('referral_code',code).maybeSingle();
      if(taken.error) throw taken.error;
      if(!taken.data){available=true;break;}
      code=newReferralCode();
    }
    if(!available) throw new Error('Could not allocate a unique referral code');

    const inserted=await db.from('affiliates').insert({
      user_id:user.id,
      referral_code:code,
      status:'pending',
      display_name:parsed.data.displayName,
      country_code:parsed.data.countryCode,
      application_profile:parsed.data.applicationProfile,
      terms_version:'affiliate-terms-v'+settings.version,
      terms_settings_version:settings.version,
    }).select('id,referral_code,status').single();

    if(inserted.error||!inserted.data) throw new Error('Affiliate registration failed');
    return NextResponse.json({affiliate:inserted.data},{status:201});
  }catch{
    return NextResponse.json({error:'Could not complete affiliate registration.'},{status:500});
  }
}
