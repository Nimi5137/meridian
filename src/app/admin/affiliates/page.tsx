import {redirect} from 'next/navigation';
import {requireUser} from '@/lib/auth';
import {adminClient} from '@/lib/supabase/admin';
import {isMeridianAdmin} from '@/lib/affiliates/config';
import {AffiliateSettingsForm} from './settings-form';
import {AffiliateReview} from './affiliate-review';

export default async function AffiliateAdminPage(){
  const {user}=await requireUser();
  if(!isMeridianAdmin(user.id)) redirect('/dashboard');
  const db=adminClient();
  const [settings,pricing,affiliates]=await Promise.all([
    db.from('affiliate_program_settings').select('*').eq('active',true).single(),
    db.from('affiliate_pricing_scenarios').select('*').eq('active',true).single(),
    db.from('affiliates').select('id,display_name,referral_code,status,country_code,created_at,application_profile').order('created_at',{ascending:false}).limit(100),
  ]);
  if(settings.error||pricing.error) throw new Error('Affiliate configuration is not available');
  if(affiliates.error) throw new Error('Affiliate applications are not available');
  return <main className="shell">
    <div className="page-heading">
      <div className="eyebrow">ADMINISTRATION / COMMERCE</div>
      <h1>Affiliate programme<span>.</span></h1>
      <p>Review partner fit and promotion plans, manage versioned programme rules, and assess the current pricing scenario.</p>
    </div>
    <AffiliateReview affiliates={affiliates.data||[]}/>
    <AffiliateSettingsForm initial={settings.data} pricing={pricing.data}/>
  </main>;
}
