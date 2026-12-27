'use client';

import {useEffect,useState} from 'react';
import Link from 'next/link';
import styles from './partner-resources.module.css';

type Resource={title:string;description:string;copy:(link:string)=>string;button:string};

export function PartnerResources({referralCode}:{referralCode:string}){
  const [copied,setCopied]=useState('');
  const [error,setError]=useState('');
  const [origin,setOrigin]=useState('');
  useEffect(()=>setOrigin(window.location.origin),[]);
  function referralUrl(){
    return origin?`${origin}/r/${encodeURIComponent(referralCode)}`:`/r/${encodeURIComponent(referralCode)}`;
  }
  async function copy(key:string,text:string){
    setError('');
    try{
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(()=>setCopied(current=>current===key?'':current),2200);
    }catch{
      setError('Clipboard access is unavailable in this browser. You can select the text and copy it manually.');
    }
  }
  const link=referralUrl;
  const resources:Resource[]=[
    {
      title:'Short introduction',
      description:'A short, neutral message for social posts or a community thread.',
      copy:url=>`Looking for a more organised way to approach your next career move? Take a look at Meridian, an AI career agent designed to help people discover opportunities and prepare their next steps: ${url}`,
      button:'Copy short message',
    },
    {
      title:'Long-form introduction',
      description:'A more detailed description for newsletters, resource pages or articles.',
      copy:url=>`Meridian is an AI career agent for people who want to find better opportunities and move with less friction. It helps bring career information, opportunity discovery and application preparation into a more considered workflow. Explore Meridian here: ${url}`,
      button:'Copy long message',
    },
    {
      title:'Affiliate disclosure',
      description:'Use a clear disclosure near the recommendation, not hidden in a footer or profile bio.',
      copy:()=> 'Disclosure: This is an affiliate link. I may earn a commission if you choose to become a paying Meridian customer through it, at no additional cost to you.',
      button:'Copy disclosure',
    },
  ];
  return <section className={styles.resources}>
    <div className={styles.heading}><div><p className={styles.kicker}>YOUR PARTNER RESOURCE KIT</p><h2>Share Meridian with context.</h2><p>Use your approved link and adapt the examples to your audience. Keep your recommendation accurate and clearly disclosed.</p></div><Link href="/affiliates/terms">Programme terms ↗</Link></div>
    <div className={styles.linkBox}><div><span>YOUR APPROVED REFERRAL LINK</span><strong>/r/{referralCode}</strong></div><button type="button" onClick={()=>copy('link',link())}>{copied==='link'?'Copied ✓':'Copy full link'}</button></div>
    <div className={styles.resourceGrid}>{resources.map(resource=>{
      const text=resource.copy(link());
      return <article className={styles.resourceCard} key={resource.title}><span className={styles.resourceIcon}>✳</span><h3>{resource.title}</h3><p>{resource.description}</p><div className={styles.preview}>{text}</div><button type="button" onClick={()=>copy(resource.title,text)}>{copied===resource.title?'Copied ✓':resource.button}</button></article>;
    })}</div>
    {error&&<p className={styles.error} role="status">{error}</p>}
    <div className={styles.guidance}><strong>Partner standards</strong><ul><li>Disclose your affiliate relationship clearly and close to each recommendation.</li><li>Do not promise employment, interviews, salary increases or guaranteed outcomes.</li><li>Never use spam, misleading redirects, fake accounts or self-referrals.</li><li>Use genuine examples and explain why Meridian is relevant to your audience.</li></ul></div>
    <p className={styles.consentNote}>Referral visitors are asked whether they allow attribution tracking. They can continue without tracking; don’t describe the referral link as a requirement to access Meridian.</p>
  </section>;
}
