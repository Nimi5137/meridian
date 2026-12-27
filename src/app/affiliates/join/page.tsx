import Link from 'next/link';
import {requireUser} from '@/lib/auth';
import {AffiliateApplicationForm} from './application-form';

export const metadata={
  title:'Apply to become a Meridian affiliate',
  description:'Tell us about your audience and how you plan to introduce them to Meridian.'
};

export default async function AffiliateJoinPage(){
  const {user}=await requireUser();
  return <main className="shell">
    <div className="page-heading" style={{maxWidth:1180,margin:'28px auto 0',padding:'0 28px'}}>
      <div className="eyebrow">MERIDIAN PARTNERS / APPLICATION</div>
      <h1>Become a partner<span>.</span></h1>
      <p>Applications are reviewed before referral links are activated. You can apply without an audience-size minimum.</p>
      <p style={{marginTop:10}}>You need a Meridian account to apply. <Link href="/signup">Create an account</Link> or <Link href="/login">sign in</Link>.</p>
    </div>
    <AffiliateApplicationForm initialContactEmail={user.email||''}/>
  </main>;
}
