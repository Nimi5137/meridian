import {NextResponse} from 'next/server';
import {z} from 'zod';
import {requireUser} from '@/lib/auth';
import {adminClient} from '@/lib/supabase/admin';
import {activeProgramme} from '@/lib/affiliates/config';
import {newReferralCode} from '@/lib/affiliates/attribution';
import {affiliateApplicationSchema} from '@/lib/affiliates/application';
import {isIsoCountryCode} from '@/lib/countries';
import {buildSocialProfileUrl} from '@/lib/affiliates/social-profiles';
import type {SocialPlatform} from '@/lib/affiliates/application';

const input=z.object({
  displayName:z.string().trim().min(2).max(100),
  countryCode:z.string().refine(isIsoCountryCode,{message:'Choose a valid country.'}),
  acceptTerms:z.literal(true),
  applicationProfile:affiliateApplicationSchema,
});

const existingAccountMessage=(status:string)=>({
  active:'Your affiliate account is already approved. Open your partner dashboard to manage it.',
  pending:'Your pending application already exists. You can update it here.',
  rejected:'Your previous application was not approved. Contact Meridian support if you want to discuss a future application.',
  suspended:'Your affiliate account is suspended. Contact Meridian support for a review.',
}[status]||'An affiliate account already exists. Open your partner dashboard for its status.');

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

    const profile=parsed.data.applicationProfile;
    const canonicalPrimaryUrl=buildSocialProfileUrl(profile.primaryChannelPlatform as SocialPlatform,profile.primaryChannelHandle);
    if(!canonicalPrimaryUrl){
      return NextResponse.json({error:'Your primary profile could not be resolved. Check the selected platform and handle.'},{status:400});
    }
    const contactEmail=user.email?.trim().toLowerCase();
    if(!contactEmail){
      return NextResponse.json({error:'A contact email is required on your Meridian account before you can apply.'},{status:400});
    }
    const applicationProfile={...profile,contactEmail,primaryChannelUrl:canonicalPrimaryUrl};

    const db=adminClient();
    const applicationRow={
      display_name:parsed.data.displayName,
      country_code:parsed.data.countryCode,
      application_profile:applicationProfile,
      terms_version:'affiliate-terms-v'+settings.version,
      terms_settings_version:settings.version,
      terms_accepted_at:new Date().toISOString(),
      updated_at:new Date().toISOString(),
    };

    async function updatePending(id:string){
      const updated=await db.from('affiliates').update(applicationRow)
        .eq('id',id).eq('status','pending')
        .select('id,referral_code,status').maybeSingle();
      if(updated.error) throw updated.error;
      return updated.data;
    }

    const existing=await db.from('affiliates').select('id,status,referral_code')
      .eq('user_id',user.id).maybeSingle();
    if(existing.error) throw existing.error;
    if(existing.data){
      if(existing.data.status!=='pending'){
        return NextResponse.json({error:existingAccountMessage(existing.data.status),status:existing.data.status},{status:409});
      }
      const updated=await updatePending(existing.data.id);
      if(!updated){
        return NextResponse.json({error:'Your application status changed while you were submitting. Refresh your partner dashboard and try again.'},{status:409});
      }
      return NextResponse.json({affiliate:updated,updated:true},{status:200});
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
      ...applicationRow,
    }).select('id,referral_code,status').single();

    if(inserted.error||!inserted.data){
      if(inserted.error?.code==='23505'){
        const concurrent=await db.from('affiliates').select('id,status')
          .eq('user_id',user.id).maybeSingle();
        if(concurrent.error) throw concurrent.error;
        if(concurrent.data?.status==='pending'){
          const updated=await updatePending(concurrent.data.id);
          if(updated) return NextResponse.json({affiliate:updated,updated:true},{status:200});
        }
        if(concurrent.data){
          return NextResponse.json({error:existingAccountMessage(concurrent.data.status),status:concurrent.data.status},{status:409});
        }
      }
      throw inserted.error||new Error('Affiliate registration failed');
    }

    return NextResponse.json({affiliate:inserted.data,updated:false},{status:201});
  }catch{
    return NextResponse.json({error:'Could not complete affiliate registration. Please try again or contact support.'},{status:500});
  }
}
