'use client';

import {useMemo, useRef, useState} from 'react';
import Link from 'next/link';
import styles from './application-form.module.css';
import {countryOptions} from '@/lib/countries';
import {buildSocialProfileUrl,parseAdditionalChannelLines} from '@/lib/affiliates/social-profiles';
import {
  audienceRegions,
  audienceSizeRanges,
  partnerTypes,
  promotionMethods,
  trafficRanges,
} from '@/lib/affiliates/application';

type FormState={
  displayName:string;
  legalName:string;
  contactEmail:string;
  phoneNumber:string;
  countryCode:string;
  partnerType:string;
  organizationName:string;
  websiteUrl:string;
  primaryChannelPlatform:string;
  primaryChannelHandle:string;
  additionalChannelUrlsText:string;
  audienceDescription:string;
  audienceRegions:string[];
  audienceSize:string;
  monthlyTraffic:string;
  promotionMethods:string[];
  promotionPlan:string;
  contentExamplesText:string;
  disclosureConfirmed:boolean;
  truthfulClaimsConfirmed:boolean;
  policyConfirmed:boolean;
  acceptedTerms:boolean;
};

const initialState:FormState={
  displayName:'',
  legalName:'',
  contactEmail:'',
  phoneNumber:'',
  countryCode:'',
  partnerType:'',
  organizationName:'',
  websiteUrl:'',
  primaryChannelPlatform:'instagram',
  primaryChannelHandle:'',
  additionalChannelUrlsText:'',
  audienceDescription:'',
  audienceRegions:[],
  audienceSize:'',
  monthlyTraffic:'',
  promotionMethods:[],
  promotionPlan:'',
  contentExamplesText:'',
  disclosureConfirmed:false,
  truthfulClaimsConfirmed:false,
  policyConfirmed:false,
  acceptedTerms:false,
};

const splitLinks=(value:string)=>value.split(/\r?\n/).map(item=>item.trim()).filter(Boolean);

export function AffiliateApplicationForm({initialContactEmail}:{initialContactEmail:string}){
  const [form,setForm]=useState<FormState>(()=>({...initialState,contactEmail:initialContactEmail}));
  const [step,setStep]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [done,setDone]=useState(false);
  const formRef=useRef<HTMLFormElement>(null);

  const progress=useMemo(()=>['About you','Your audience','Promotion plan'],[]);
  function update<K extends keyof FormState>(key:K,value:FormState[K]){
    setForm(old=>({...old,[key]:value}));
  }
  function toggleList(key:'audienceRegions'|'promotionMethods',value:string){
    setForm(old=>{
      const current=old[key] as string[];
      return {...old,[key]:(current.includes(value)?current.filter(x=>x!==value):[...current,value])} as FormState;
    });
  }
  function advance(){
    if(step===1&&!form.audienceRegions.length){setError('Select at least one audience region to continue.');return;}
    if(!formRef.current?.reportValidity()) return;
    setError('');
    setStep(value=>Math.min(2,value+1));
  }
  function back(){
    setError('');
    setStep(value=>Math.max(0,value-1));
  }
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(step<2){advance();return;}
    if(!form.promotionMethods.length){setError('Select at least one promotion format before submitting.');return;}
    if(!formRef.current?.reportValidity()) return;
    const primaryChannelUrl=buildSocialProfileUrl(form.primaryChannelPlatform as import('@/lib/affiliates/application').SocialPlatform,form.primaryChannelHandle);
    const additionalChannelUrls=parseAdditionalChannelLines(form.additionalChannelUrlsText);
    if(!primaryChannelUrl){
      setError(form.primaryChannelPlatform==='website'?'Paste a complete HTTPS link for your website or other public channel.':'Enter a valid public profile handle or paste its HTTPS profile link.');
      return;
    }
    if(additionalChannelUrls===null){
      setError('Check your other public channels. Use one HTTPS link or “Platform: @handle” per line (up to 8).');
      return;
    }
    setBusy(true);
    setError('');
    const applicationProfile={
      partnerType:form.partnerType,
      legalName:form.legalName.trim(),
      contactEmail:form.contactEmail.trim().toLowerCase(),
      phoneNumber:form.phoneNumber,
      primaryChannelPlatform:form.primaryChannelPlatform,
      primaryChannelHandle:form.primaryChannelHandle.trim(),
      organizationName:form.organizationName.trim()||null,
      websiteUrl:form.websiteUrl.trim()||null,
      primaryChannelUrl,
      additionalChannelUrls,
      audienceDescription:form.audienceDescription.trim(),
      audienceRegions:form.audienceRegions,
      audienceSize:form.audienceSize||null,
      monthlyTraffic:form.monthlyTraffic||null,
      promotionMethods:form.promotionMethods,
      promotionPlan:form.promotionPlan.trim(),
      contentExamples:splitLinks(form.contentExamplesText),
      disclosureConfirmed:form.disclosureConfirmed,
      truthfulClaimsConfirmed:form.truthfulClaimsConfirmed,
      policyConfirmed:form.policyConfirmed,
    };
    try{
      const response=await fetch('/api/affiliates/register',{
        method:'POST',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          displayName:form.displayName.trim(),
          countryCode:form.countryCode.trim().toUpperCase(),
          acceptTerms:form.acceptedTerms,
          applicationProfile,
        }),
      });
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||'We could not submit your application.');
      setDone(true);
    }catch(cause){
      setError(cause instanceof Error?cause.message:'We could not submit your application. Please try again.');
    }finally{
      setBusy(false);
    }
  }

  if(done){
    return <section className={styles.success} aria-live="polite">
      <div className={styles.successMark}>✓</div>
      <p className={styles.kicker}>APPLICATION RECEIVED</p>
      <h2>Thank you for your interest.</h2>
      <p>Your application is now in review. Your referral link will become active only after approval. We’ll show the application status in your Meridian partner dashboard.</p>
      <Link href="/affiliates" className={styles.primaryButton}>Go to partner dashboard <span>↗</span></Link>
    </section>;
  }

  return <div className={styles.layout}>
    <aside className={styles.aside}>
      <p className={styles.kicker}>THE MERIDIAN PARTNER PROGRAMME</p>
      <h2>A partnership built on <em>trust.</em></h2>
      <p>Tell us who you reach, where your audience finds you and how you plan to introduce Meridian. We review every application before activating referral links.</p>
      <div className={styles.checkpoints}>
        <div><span>01</span><p><strong>Share the context</strong><small>Who you are and where you publish.</small></p></div>
        <div><span>02</span><p><strong>Describe your audience</strong><small>Who you help and where they are.</small></p></div>
        <div><span>03</span><p><strong>Show your approach</strong><small>How you&apos;ll recommend Meridian responsibly.</small></p></div>
      </div>
      <div className={styles.privacyNote}><span>⌑</span><p><strong>Private details stay private.</strong><br/>Your legal name, account email and phone number are available only to authorized Meridian programme reviewers. We do not collect bank details, card numbers or tax IDs at application.</p></div>
    </aside>

    <section className={styles.formCard}>
      <div className={styles.formHeader}>
        <div><p className={styles.kicker}>PARTNER APPLICATION</p><h1>Tell us about your work<span>.</span></h1></div>
        <span className={styles.stepCount}>STEP {step+1} OF 3</span>
      </div>
      <div className={styles.progress} aria-label="Application progress">
        {progress.map((label,index)=><div key={label} className={index<=step?styles.progressActive:styles.progressItem}><span>{index+1}</span><small>{label}</small></div>)}
      </div>
      <form ref={formRef} onSubmit={submit} noValidate>
        {step===0&&<div className={styles.fields} key="about">
          <div className={styles.sectionIntro}><span>01 — ABOUT YOU</span><h2>Who will we be partnering with?</h2><p>We use this information to understand your work and how you connect with your audience.</p></div>
          <div className={styles.twoColumns}>
            <label className={styles.field}>Public partner name<input required minLength={2} maxLength={100} value={form.displayName} onChange={e=>update('displayName',e.target.value)} placeholder="How should your name or brand appear?"/><small>This is the name shown in the partner programme.</small></label>
            <label className={styles.field}>Country of residence<select autoComplete="country" required value={form.countryCode} onChange={e=>update('countryCode',e.target.value)}><option value="">Choose your country</option>{countryOptions.map(country=><option key={country.value} value={country.value}>{country.label}</option>)}</select><small>Select the country where you currently live.</small></label>
          </div>
          <label className={styles.field}>Your legal full name<input autoComplete="name" required minLength={2} maxLength={120} value={form.legalName} onChange={e=>update('legalName',e.target.value)} placeholder="First and last name"/><small>Private application information, visible only to authorized Meridian programme reviewers.</small></label>
          <div className={styles.twoColumns}>
            <label className={styles.field}>Contact email<input type="email" autoComplete="email" required readOnly value={form.contactEmail}/><small>From your signed-in Meridian account.</small></label>
            <label className={styles.field}>Phone number<input type="tel" autoComplete="tel" required maxLength={25} value={form.phoneNumber} onChange={e=>update('phoneNumber',e.target.value)} placeholder="+36 30 123 4567"/><small>Include + and your international calling code.</small></label>
          </div>
          <label className={styles.field}>Which best describes your work?<select required value={form.partnerType} onChange={e=>update('partnerType',e.target.value)}><option value="">Choose your partner type</option>{partnerTypes.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          <label className={styles.field}>Organization or brand name <span>OPTIONAL</span><input maxLength={120} value={form.organizationName} onChange={e=>update('organizationName',e.target.value)} placeholder="Company, publication or creator brand"/></label>
          <label className={styles.field}>Your website <span>OPTIONAL</span><input type="url" value={form.websiteUrl} onChange={e=>update('websiteUrl',e.target.value)} placeholder="https://example.com"/><small>A website is helpful, but not required when you publish elsewhere.</small></label>
          <div className={styles.twoColumns}>
            <label className={styles.field}>Primary channel platform<select required value={form.primaryChannelPlatform} onChange={e=>update('primaryChannelPlatform',e.target.value)}><option value="instagram">Instagram</option><option value="youtube">YouTube</option><option value="tiktok">TikTok</option><option value="linkedin">LinkedIn</option><option value="x">X</option><option value="facebook">Facebook</option><option value="reddit">Reddit</option><option value="twitch">Twitch</option><option value="github">GitHub</option><option value="threads">Threads</option><option value="pinterest">Pinterest</option><option value="website">Website or other</option></select></label>
            <label className={styles.field}>Profile tag / handle<input required maxLength={500} value={form.primaryChannelHandle} onChange={e=>update('primaryChannelHandle',e.target.value)} placeholder={form.primaryChannelPlatform==='website'?'https://example.com/your-page':'@yourhandle'}/></label>
          </div>
          <p className={styles.footnote}>Choose the platform and enter your @tag or handle. Meridian creates the public HTTPS profile link automatically. For Website or other, paste the complete HTTPS link.</p>
        </div>}

        {step===1&&<div className={styles.fields} key="audience">
          <div className={styles.sectionIntro}><span>02 — YOUR AUDIENCE</span><h2>Who do you help?</h2><p>We care more about audience relevance and trust than raw follower counts. Estimated reach is optional.</p></div>
          <label className={styles.field}>Describe your audience <textarea required minLength={40} maxLength={1200} rows={5} value={form.audienceDescription} onChange={e=>update('audienceDescription',e.target.value)} placeholder="What are their interests, career stages or challenges? Why might Meridian be useful to them?"/><small>{form.audienceDescription.length}/1,200 characters · At least 40 characters.</small></label>
          <fieldset className={styles.choiceField}><legend>Where is your audience based? <span>SELECT ALL THAT APPLY</span></legend><div className={styles.choiceGrid}>{audienceRegions.map(item=><label key={item.value} className={form.audienceRegions.includes(item.value)?styles.choiceSelected:styles.choice}><input type="checkbox" checked={form.audienceRegions.includes(item.value)} onChange={()=>toggleList('audienceRegions',item.value)}/><span>{item.label}</span></label>)}</div><input className={styles.validityInput} tabIndex={-1} aria-hidden="true" required value={form.audienceRegions.length?'selected':''} onChange={()=>{}} /></fieldset>
          <div className={styles.twoColumns}>
            <label className={styles.field}>Approximate audience size <span>OPTIONAL</span><select value={form.audienceSize} onChange={e=>update('audienceSize',e.target.value)}><option value="">Choose a range</option>{audienceSizeRanges.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
            <label className={styles.field}>Monthly website visits <span>OPTIONAL</span><select value={form.monthlyTraffic} onChange={e=>update('monthlyTraffic',e.target.value)}><option value="">Choose a range</option>{trafficRanges.map(item=><option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
          </div>
          <label className={styles.field}>Other public channels <span>OPTIONAL · ONE LINK PER LINE</span><textarea rows={3} value={form.additionalChannelUrlsText} onChange={e=>update('additionalChannelUrlsText',e.target.value)} placeholder={'Instagram: @yourprofile\nLinkedIn: your-profile\nYouTube: @yourchannel'}/><small>Up to 8 channels. Enter one per line as “Platform: @handle” or paste a complete HTTPS link. Handles are converted into secure profile links automatically.</small></label>
        </div>}

        {step===2&&<div className={styles.fields} key="promotion">
          <div className={styles.sectionIntro}><span>03 — PROMOTION PLAN</span><h2>How will you share Meridian?</h2><p>Help us understand the content and context in which your recommendation will appear.</p></div>
          <fieldset className={styles.choiceField}><legend>Which formats will you use? <span>SELECT ALL THAT APPLY</span></legend><div className={styles.choiceGrid}>{promotionMethods.map(item=><label key={item.value} className={form.promotionMethods.includes(item.value)?styles.choiceSelected:styles.choice}><input type="checkbox" checked={form.promotionMethods.includes(item.value)} onChange={()=>toggleList('promotionMethods',item.value)}/><span>{item.label}</span></label>)}</div><input className={styles.validityInput} tabIndex={-1} aria-hidden="true" required value={form.promotionMethods.length?'selected':''} onChange={()=>{}}/></fieldset>
          <label className={styles.field}>Your promotion plan <textarea required minLength={50} maxLength={1800} rows={5} value={form.promotionPlan} onChange={e=>update('promotionPlan',e.target.value)} placeholder="What would you publish or share? How does Meridian fit your audience? Where will people discover your recommendation?"/><small>{form.promotionPlan.length}/1,800 characters · At least 50 characters.</small></label>
          <label className={styles.field}>Examples of your work <span>OPTIONAL · ONE LINK PER LINE</span><textarea rows={3} value={form.contentExamplesText} onChange={e=>update('contentExamplesText',e.target.value)} placeholder={'https://example.com/article\nhttps://youtube.com/watch?v=example'}/><small>Up to 5 examples: articles, videos, newsletters, courses or relevant community pages.</small></label>
          <div className={styles.commitments}>
            <label><input type="checkbox" required checked={form.disclosureConfirmed} onChange={e=>update('disclosureConfirmed',e.target.checked)}/><span>I will clearly disclose my affiliate relationship and any material connection when I promote Meridian.</span></label>
            <label><input type="checkbox" required checked={form.truthfulClaimsConfirmed} onChange={e=>update('truthfulClaimsConfirmed',e.target.checked)}/><span>I will use truthful, supportable claims and will not promise jobs, interviews, salary increases or guaranteed outcomes.</span></label>
            <label><input type="checkbox" required checked={form.policyConfirmed} onChange={e=>update('policyConfirmed',e.target.checked)}/><span>I will follow applicable advertising, privacy and consumer-protection laws, and will not use spam, fake referrals or misleading promotion.</span></label>
          </div>
          <label className={styles.termsCheck}><input type="checkbox" required checked={form.acceptedTerms} onChange={e=>update('acceptedTerms',e.target.checked)}/><span>I have read and accept the <Link href="/affiliates/terms" target="_blank">current Affiliate Programme Terms</Link>.</span></label>
        </div>}

        {error&&<p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          {step>0?<button type="button" className={styles.backButton} onClick={back}>← Back</button>:<Link href="/affiliate-program" className={styles.backButton}>← Programme details</Link>}
          <button type="submit" className={styles.primaryButton} disabled={busy}>{busy?'Submitting…':step===2?'Submit application':'Continue'} <span>→</span></button>
        </div>
      </form>
      <p className={styles.footnote}>You must be signed in to apply. <Link href="/login">Sign in</Link> or <Link href="/signup">create a Meridian account</Link>. An application does not activate a referral link; approval is required.</p>
    </section>
  </div>;
}
