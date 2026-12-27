'use client';

import {useMemo,useState} from 'react';
import {affiliateApplicationSchema,audienceRegions,partnerTypes,promotionMethods,type AffiliateApplicationProfile} from '@/lib/affiliates/application';
import styles from './affiliate-review.module.css';

type Affiliate={
  id:string;
  display_name:string;
  referral_code:string;
  status:string;
  country_code:string|null;
  created_at:string;
  application_profile?:Partial<AffiliateApplicationProfile>|null;
};
type StatusFilter='all'|'pending'|'active'|'suspended'|'rejected';

function safeUrl(value:unknown):string|null{
  if(typeof value!=='string') return null;
  try{const parsed=new URL(value);return parsed.protocol==='https:'||parsed.protocol==='http:'?parsed.toString():null;}catch{return null;}
}
function LinkList({values}:{values:unknown}){
  if(!Array.isArray(values)) return <span className={styles.muted}>None provided</span>;
  const links=values.map(safeUrl).filter((value):value is string=>Boolean(value));
  if(!links.length) return <span className={styles.muted}>None provided</span>;
  return <div className={styles.links}>{links.map((url,index)=><a key={url} href={url} target="_blank" rel="noopener noreferrer">Open link {index+1} ↗</a>)}</div>;
}

export function AffiliateReview({affiliates}:{affiliates:Affiliate[]}){
  const [rows,setRows]=useState(affiliates);
  const [filter,setFilter]=useState<StatusFilter>('pending');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState<string|null>(null);
  const visible=useMemo(()=>filter==='all'?rows:rows.filter(row=>row.status===filter),[filter,rows]);
  const counts=useMemo(()=>({
    all:rows.length,
    pending:rows.filter(row=>row.status==='pending').length,
    active:rows.filter(row=>row.status==='active').length,
    suspended:rows.filter(row=>row.status==='suspended').length,
    rejected:rows.filter(row=>row.status==='rejected').length,
  }),[rows]);

  async function change(id:string,status:'active'|'suspended'|'rejected'){
    setBusy(id);setMessage('');
    try{
      const response=await fetch('/api/admin/affiliates/'+id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status})});
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||'Update failed');
      setRows(old=>old.map(row=>row.id===id?{...row,status}:row));
    }catch(cause){
      setMessage(cause instanceof Error?cause.message:'Update failed');
    }finally{setBusy(null);}
  }

  return <section className={`panel form-section ${styles.container}`}>
    <div className="overline">PARTNER APPLICATIONS</div>
    <div className={styles.heading}><div><h3>Review partner fit</h3><p>Open each application to review the audience, public channels, examples and promotion plan before approving a referral link.</p></div><strong>{counts.pending} pending</strong></div>
    <div className={styles.filters} role="group" aria-label="Filter affiliate applications">
      {(['pending','active','suspended','rejected','all'] as StatusFilter[]).map(status=><button type="button" key={status} className={filter===status?styles.filterActive:styles.filterButton} aria-pressed={filter===status} onClick={()=>setFilter(status)}>{status==='all'?'All':status.charAt(0).toUpperCase()+status.slice(1)} <span>{counts[status]}</span></button>)}
    </div>
    <div className={styles.list}>
      {visible.map(affiliate=>{
        const profile=affiliate.application_profile||{};
        const partnerLabel=partnerTypes.find(item=>item.value===profile.partnerType)?.label||profile.partnerType||'Partner type not supplied';
        const regionLabels=Array.isArray(profile.audienceRegions)?profile.audienceRegions.map(value=>audienceRegions.find(item=>item.value===value)?.label||String(value)):[];
        const methodLabels=Array.isArray(profile.promotionMethods)?profile.promotionMethods.map(value=>promotionMethods.find(item=>item.value===value)?.label||String(value)):[];
        const primaryUrl=safeUrl(profile.primaryChannelUrl);
        const legalName=typeof profile.legalName==='string'?profile.legalName:null;
        const contactEmail=typeof profile.contactEmail==='string'?profile.contactEmail:null;
        const phoneNumber=typeof profile.phoneNumber==='string'?profile.phoneNumber:null;
        const websiteUrl=safeUrl(profile.websiteUrl);
        const exampleLinks=Array.isArray(profile.contentExamples)?profile.contentExamples.filter(value=>safeUrl(value)): [];
        const additionalLinks=Array.isArray(profile.additionalChannelUrls)?profile.additionalChannelUrls.filter(value=>safeUrl(value)):[];
        const planIsValidated=affiliateApplicationSchema.safeParse({...profile,
          partnerType:profile.partnerType,
          organizationName:profile.organizationName??null,
          websiteUrl:profile.websiteUrl??null,
          primaryChannelUrl:profile.primaryChannelUrl,
          additionalChannelUrls:profile.additionalChannelUrls||[],
          audienceDescription:profile.audienceDescription,
          audienceRegions:profile.audienceRegions,
          audienceSize:profile.audienceSize??null,
          monthlyTraffic:profile.monthlyTraffic??null,
          promotionMethods:profile.promotionMethods,
          promotionPlan:profile.promotionPlan,
          contentExamples:profile.contentExamples||[],
          disclosureConfirmed:profile.disclosureConfirmed,
          truthfulClaimsConfirmed:profile.truthfulClaimsConfirmed,
          policyConfirmed:profile.policyConfirmed,
        }).success;
        return <article className={styles.card} key={affiliate.id}>
          <div className={styles.cardHead}>
            <div><span className={styles.id}>APPLICATION / {affiliate.referral_code}</span><h4>{affiliate.display_name}</h4><p>{partnerLabel} · {affiliate.country_code||'Country not supplied'} · Submitted {new Date(affiliate.created_at).toLocaleDateString('en',{year:'numeric',month:'short',day:'numeric'})}</p></div>
            <span className={[styles.status,affiliate.status==='active'?styles.statusActive:affiliate.status==='pending'?styles.statusPending:affiliate.status==='suspended'?styles.statusSuspended:styles.statusRejected].join(' ')}>{affiliate.status}</span>
          </div>
          <div className={styles.section}>
            <span className={styles.label}>Private applicant contact · authorized reviewers only</span>
            <div className={styles.details}>
              <div><span className={styles.label}>Legal name</span><strong>{legalName||'Not supplied'}</strong></div>
              <div><span className={styles.label}>Contact email</span>{contactEmail?<a href={`mailto:${contactEmail}`}>{contactEmail}</a>:'Not supplied'}</div>
              <div><span className={styles.label}>Phone number</span>{phoneNumber?<a href={`tel:${phoneNumber}`}>{phoneNumber}</a>:'Not supplied'}</div>
            </div>
          </div>
          <div className={styles.details}>
            <div><span className={styles.label}>Organization / brand</span><strong>{profile.organizationName||'Not supplied'}</strong></div>
            <div><span className={styles.label}>Audience size (optional)</span><strong>{profile.audienceSize||'Not supplied'}</strong></div>
            <div><span className={styles.label}>Monthly site visits (optional)</span><strong>{profile.monthlyTraffic||'Not supplied'}</strong></div>
            <div><span className={styles.label}>Application completeness</span><strong>{planIsValidated?'Complete':'Needs review'}</strong></div>
          </div>
          <div className={styles.section}><span className={styles.label}>Audience and why Meridian is relevant</span><p>{profile.audienceDescription||'No audience description submitted.'}</p><div className={styles.chips}>{regionLabels.length?regionLabels.map(label=><span className={styles.chip} key={label}>{label}</span>):<small>No audience region specified</small>}</div></div>
          <div className={styles.details}>
            <div><span className={styles.label}>Primary public channel</span>{primaryUrl?<a href={primaryUrl} target="_blank" rel="noopener noreferrer">{primaryUrl} ↗</a>:'Not supplied'}</div>
            <div><span className={styles.label}>Website</span>{websiteUrl?<a href={websiteUrl} target="_blank" rel="noopener noreferrer">{websiteUrl} ↗</a>:'Not supplied'}</div>
          </div>
          <div className={styles.section}><span className={styles.label}>Other public channels</span><LinkList values={additionalLinks}/></div>
          <div className={styles.section}><span className={styles.label}>Promotion formats</span><div className={styles.chips}>{methodLabels.length?methodLabels.map(label=><span className={styles.chip} key={label}>{label}</span>):<small>No formats supplied</small>}</div></div>
          <div className={styles.section}><span className={styles.label}>Promotion plan</span><p>{profile.promotionPlan||'No promotion plan submitted.'}</p></div>
          <div className={styles.section}><span className={styles.label}>Work examples</span><LinkList values={exampleLinks}/></div>
          <div className={styles.commitments}>
            <span className={profile.disclosureConfirmed?styles.confirmed:styles.unconfirmed}>{profile.disclosureConfirmed?'✓':'!'} Affiliate disclosure</span>
            <span className={profile.truthfulClaimsConfirmed?styles.confirmed:styles.unconfirmed}>{profile.truthfulClaimsConfirmed?'✓':'!'} Truthful claims</span>
            <span className={profile.policyConfirmed?styles.confirmed:styles.unconfirmed}>{profile.policyConfirmed?'✓':'!'} Promotion policies</span>
          </div>
          <div className={styles.actions}>
            <span>Referral link stays inactive until approved.</span>
            <div className="button-row">
              <button type="button" className="button button-dark" disabled={busy===affiliate.id||affiliate.status==='active'} onClick={()=>change(affiliate.id,'active')}>{busy===affiliate.id?'Saving…':'Approve partner'}</button>
              <button type="button" className="button button-outline" disabled={busy===affiliate.id||affiliate.status==='suspended'} onClick={()=>change(affiliate.id,'suspended')}>Suspend</button>
              <button type="button" className="button button-outline" disabled={busy===affiliate.id||affiliate.status==='rejected'} onClick={()=>change(affiliate.id,'rejected')}>Reject</button>
            </div>
          </div>
        </article>;
      })}
      {!visible.length&&<div className={styles.empty}><strong>No {filter==='all'?'':filter+' '}applications here.</strong><p>Applications will appear as soon as someone submits the partner form.</p></div>}
    </div>
    {message&&<p role="alert">{message}</p>}
  </section>;
}
