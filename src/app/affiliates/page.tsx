import Link from 'next/link';
import {requireUser} from '@/lib/auth';
import {Shell} from '@/components/Shell';
import {activeProgramme} from '@/lib/affiliates/config';
import {AcceptUpdatedTerms} from './accept-terms';
import {PartnerResources} from './partner-resources';

type Commission={id:string;currency:string;commission_minor:number;status:string;created_at:string};

function totalsByCurrency(rows:Commission[]){
  const totals=new Map<string,number>();
  for(const row of rows) totals.set(row.currency,(totals.get(row.currency)||0)+row.commission_minor);
  return [...totals.entries()];
}
function formatMoney(minor:number,currency:string){
  try{return new Intl.NumberFormat('en',{style:'currency',currency:currency.toUpperCase(),maximumFractionDigits:2}).format(minor/100);}
  catch{return `${(minor/100).toFixed(2)} ${currency.toUpperCase()}`;}
}

export default async function AffiliatesPage(){
  const {db,user}=await requireUser();
  const [{data:affiliate},currentProgramme]=await Promise.all([
    db.from('affiliates').select('id,referral_code,status,display_name,created_at,terms_settings_version').eq('user_id',user.id).maybeSingle(),
    activeProgramme(),
  ]);
  let commissions:Commission[]=[];
  let attributionCount=0;
  if(affiliate){
    const [commissionResult,attributionResult]=await Promise.all([
      db.from('affiliate_commissions').select('id,currency,commission_minor,status,created_at').eq('affiliate_id',affiliate.id).order('created_at',{ascending:false}).limit(50),
      db.from('affiliate_attributions').select('id',{count:'exact',head:true}).eq('affiliate_id',affiliate.id),
    ]);
    commissions=(commissionResult.data||[]) as Commission[];
    attributionCount=attributionResult.count||0;
  }
  const paid=commissions.filter(item=>item.status==='paid');
  const unpaid=commissions.filter(item=>item.status!=='paid'&&item.status!=='reversed');
  const recent=commissions.slice(0,12);

  return <Shell active="/affiliates" email={user.email||''}>
    <div className="topline">MERIDIAN <span className="slash">/</span> PARTNER SPACE</div>
    <div className="page-heading">
      <div className="eyebrow"><span className="eyebrow-dot"/> MERIDIAN PARTNER PROGRAMME</div>
      <h1>Your partnership<span>.</span></h1>
      <p>Manage your referral link, understand your commission activity and access practical resources for sharing Meridian responsibly.</p>
    </div>

    {!affiliate?<section className="panel form-section">
      <div className="overline">JOIN THE PROGRAMME</div>
      <h3>Become a Meridian partner</h3>
      <p>Tell us about your audience, public channels and promotion plan. Applications are reviewed before a referral link is activated.</p>
      <Link className="button button-dark" href="/affiliates/join">Start partner application ↗</Link>
    </section>:<>
      {affiliate.terms_settings_version!==currentProgramme.version&&<AcceptUpdatedTerms version={currentProgramme.version}/>}
      {affiliate.status==='pending'&&<section className="panel form-section">
        <div className="overline">APPLICATION STATUS</div><h3>Your application is under review.</h3>
        <p>Thank you for applying. Your details are available to the Meridian partner team for review. Your referral link remains inactive until approval. You do not need to submit another application.</p>
        <p><strong>Submitted as:</strong> {affiliate.display_name} · <strong>Reference:</strong> {affiliate.referral_code}</p>
        <Link className="button button-outline" href="/affiliates/join">Update your application ↗</Link>
      </section>}
      {affiliate.status==='active'&&<>
        <div className="agent-stat-strip">
          <div className="agent-stat"><div className="agent-stat-label">ATTRIBUTED CUSTOMERS</div><div className="agent-stat-value">{attributionCount}</div><div className="agent-stat-label">Recorded referrals</div></div>
          <div className="agent-stat"><div className="agent-stat-label">COMMISSION RECORDED</div>{totalsByCurrency(commissions).length?totalsByCurrency(commissions).map(([currency,amount])=><div className="agent-stat-value" key={currency}>{formatMoney(amount,currency)}</div>):<div className="agent-stat-value">—</div>}<div className="agent-stat-label">Latest 50 ledger entries</div></div>
          <div className="agent-stat"><div className="agent-stat-label">PAID COMMISSION</div>{totalsByCurrency(paid).length?totalsByCurrency(paid).map(([currency,amount])=><div className="agent-stat-value" key={currency}>{formatMoney(amount,currency)}</div>):<div className="agent-stat-value">—</div>}<div className="agent-stat-label">Marked as paid</div></div>
          <div className="agent-stat"><div className="agent-stat-label">AWAITING PAYOUT OR REVIEW</div>{totalsByCurrency(unpaid).length?totalsByCurrency(unpaid).map(([currency,amount])=><div className="agent-stat-value" key={currency}>{formatMoney(amount,currency)}</div>):<div className="agent-stat-value">—</div>}<div className="agent-stat-label">Not yet paid or reversed</div></div>
        </div>
        <PartnerResources referralCode={affiliate.referral_code}/>
      </>}
      {affiliate.status==='suspended'&&<section className="panel form-section"><div className="overline">PARTNER STATUS</div><h3>Your partner account is suspended.</h3><p>Referral links are not active while an account is suspended. Contact Meridian support if you believe this status needs review.</p></section>}
      {affiliate.status==='rejected'&&<section className="panel form-section"><div className="overline">APPLICATION STATUS</div><h3>This application was not approved.</h3><p>Your referral link is not active. Contact Meridian support if you would like to ask about the decision or a future application.</p></section>}

      <section className="panel form-section">
        <div className="overline">COMMISSION LEDGER</div><h3>Recent commission activity</h3>
        {recent.length?recent.map(item=><div key={item.id} className="form-grid">
          <div><strong>{formatMoney(item.commission_minor,item.currency)}</strong><p>{new Date(item.created_at).toLocaleDateString('en',{year:'numeric',month:'short',day:'numeric'})}</p></div>
          <div><span className="status-pill">{item.status.replaceAll('_',' ')}</span></div>
        </div>):<p>No commission activity yet. Eligible commissions will appear here after referred customers make qualifying payments.</p>}
        <p style={{marginTop:16}}>Commissions unlock only after the required successful paid subscription invoices and a subsequent review hold. The current programme also excludes taxes, discounts, credits, refunds and chargebacks.</p>
        <Link href="/affiliates/terms" className="inline-link">Review current commission and payout terms ↗</Link>
      </section>
    </>}
  </Shell>;
}
