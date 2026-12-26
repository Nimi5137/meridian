import Link from 'next/link';
import type {Metadata} from 'next';

export const metadata:Metadata={
  title:'Affiliate programme',
  description:'Partner with Meridian. Share a more considered way to move careers forward and earn recurring commissions on eligible subscriptions.'
};

export default function AffiliateProgrammePage(){
  return <main className="landing">
    <header className="landing-header">
      <Link href="/" className="logo" aria-label="Meridian home"><span className="logo-mark">✳</span> meridian<span style={{color:'#6ab2a0'}}>.</span></Link>
      <nav aria-label="Affiliate programme"><a href="#how-it-works">How it works</a><a href="#commission">Commission</a><a href="#faq">FAQ</a></nav>
      <div className="header-actions"><Link href="/login">Sign in</Link><Link href="/affiliates/join" className="button button-dark">Become a partner <span aria-hidden="true">↗</span></Link></div>
    </header>

    <section className="hero" style={{minHeight:560}}>
      <div className="hero-copy">
        <div className="eyebrow"><span className="eyebrow-dot"/> MERIDIAN PARTNER PROGRAMME</div>
        <h1>Good work deserves<br/>a wider <em>network.</em></h1>
        <p>Introduce your audience to a more considered way to move their careers forward. Join the Meridian affiliate programme and earn recurring commission when people you refer become paying customers.</p>
        <div className="hero-actions"><Link href="/affiliates/join" className="button button-dark button-large">Apply to become an affiliate <span aria-hidden="true">↗</span></Link><a className="link-arrow" href="#commission">Explore the programme <span>↓</span></a></div>
        <div className="hero-foot"><span className="mini-orbit">✳</span><span><strong>Open international recruitment.</strong><br/>No audience-size threshold to apply. All applications are reviewed.</span></div>
      </div>
      <div className="hero-art" aria-label="Illustration of the Meridian partner programme">
        <div className="art-grid"/><div className="art-circle"/><div className="art-circle circle-two"/>
        <div className="floating-label"><span>MERIDIAN / PARTNERS</span><span>01 — 03</span></div>
        <div className="preview-window">
          <div className="preview-top"><div className="preview-brand"><span>✳</span> MERIDIAN PARTNERS</div><div className="preview-dots">•••</div></div>
          <div className="preview-greeting">Grow together<span>.</span></div>
          <p>Build meaningful connections. Share opportunities.</p><div className="preview-line"/>
          <div className="preview-card"><div className="preview-icon">↗</div><div><strong>Recurring rewards</strong><small>Earn on eligible subscriptions</small></div></div>
          <div className="preview-card"><div className="preview-icon peach">◎</div><div><strong>Clear attribution</strong><small>Consent-led referral tracking</small></div></div>
          <div className="preview-card"><div className="preview-icon">✳</div><div><strong>Partner dashboard</strong><small>Review referrals and commissions</small></div></div>
          <div className="preview-bottom"><span>PARTNER OVERVIEW</span><span><i/><i/><i/></span></div>
        </div>
        <div className="floating-card"><div className="floating-icon">✳</div><div><strong>Built for long-term value</strong><span>Transparent programme rules</span></div></div>
        <div className="art-index">A BETTER WAY FORWARD / MERIDIAN</div>
      </div>
    </section>

    <div className="ticker"><span>OPEN RECRUITMENT</span><i>✳</i><span>RECURRING COMMISSION</span><i>✳</i><span>INTERNATIONAL APPLICATIONS</span><i>✳</i><span>TRANSPARENT TERMS</span></div>

    <section id="how-it-works" className="approach">
      <div className="section-heading"><div><div className="eyebrow">A SIMPLE PARTNERSHIP</div><h2>Share something useful.<br/><em>Grow together.</em></h2></div><p>We want partners who help people discover tools that genuinely support their next career move. The programme is open to creators, communities, publishers and independent advocates.</p></div>
      <div className="feature-grid">
        <article><div className="feature-number"><span>01 / APPLY</span><span>✳</span></div><div className="feature-icon green">↗</div><h3>Apply to join</h3><p>Create or sign in to a Meridian account, submit your partner details and accept the current programme terms. Applications are reviewed before referral links are activated.</p></article>
        <article><div className="feature-number"><span>02 / SHARE</span><span>✳</span></div><div className="feature-icon peach">◎</div><h3>Share your link</h3><p>Once approved, use your unique referral link. Visitors choose whether to allow referral tracking; attribution is not set before consent.</p></article>
        <article><div className="feature-number"><span>03 / EARN</span><span>✳</span></div><div className="feature-icon">✳</div><h3>Track your progress</h3><p>Review attributed customers and eligible commissions in your separate affiliate dashboard. Payouts follow verification and provider eligibility checks.</p></article>
      </div>
    </section>

    <section id="commission" style={{background:'#f4f7f2',padding:'90px 6.2%'}}>
      <div style={{maxWidth:1250,margin:'0 auto'}}>
        <div className="eyebrow">THE CURRENT COMMISSION STRUCTURE</div>
        <div style={{display:'grid',gridTemplateColumns:'minmax(0,1.1fr) minmax(280px,.9fr)',gap:55,alignItems:'center',marginTop:25}}>
          <div><h2 style={{fontSize:'clamp(42px,5vw,64px)',lineHeight:1.12,marginBottom:20}}>A share in the<br/><em>long-term value.</em></h2><p style={{maxWidth:530}}>The current programme pays commission on eligible subscription revenue from customers you refer, for a defined period. The exact terms are versioned and shown before you accept them.</p><Link href="/affiliates/terms" className="link-arrow">Read the full affiliate terms <span>↗</span></Link></div>
          <div style={{background:'#fff',padding:34,border:'1px solid #e3ebe5'}}>
            <div className="overline">CURRENT STANDARD RATE</div>
            <div style={{fontFamily:'var(--serif)',fontSize:76,letterSpacing:'-.06em',lineHeight:1.1,margin:'15px 0 4px'}}>25<span style={{fontSize:38,color:'#6ca99a'}}>%</span></div>
            <p style={{fontSize:12,marginBottom:22}}>of eligible subscription revenue</p>
            <div style={{height:1,background:'#e7eee8',marginBottom:18}}/>
            <div style={{display:'flex',justifyContent:'space-between',gap:15,fontSize:12,marginBottom:13}}><strong>Commission period</strong><span>Up to 12 months</span></div>
            <div style={{display:'flex',justifyContent:'space-between',gap:15,fontSize:12,marginBottom:13}}><strong>Unlock condition</strong><span>2nd successful paid invoice</span></div>
            <div style={{display:'flex',justifyContent:'space-between',gap:15,fontSize:12,marginBottom:13}}><strong>Attribution window</strong><span>30 days</span></div>
            <div style={{display:'flex',justifyContent:'space-between',gap:15,fontSize:12}}><strong>Current minimum payout</strong><span>€50</span></div>
          </div>
        </div>
        <p style={{fontSize:11,maxWidth:850,marginTop:22}}>Commissions are calculated on eligible subscription revenue, excluding VAT/sales tax, discounts, credits, refunds and chargebacks. Accrued commissions remain locked until the referred customer completes the second successful paid subscription invoice. A 30-day review hold applies after unlock. Rates and programme settings may change prospectively; accepted terms remain versioned.</p>
      </div>
    </section>

    <section className="approach" id="faq">
      <div className="section-heading"><div><div className="eyebrow">GOOD TO KNOW</div><h2>Clear terms.<br/><em>No surprises.</em></h2></div><p>A few practical details before you apply. The full, current terms are available to review before registration.</p></div>
      <div style={{maxWidth:920,borderTop:'1px solid #e5ebe7'}}>
        <details style={{padding:'22px 0',borderBottom:'1px solid #e5ebe7'}}><summary style={{cursor:'pointer',fontWeight:700}}>Who can apply?</summary><p style={{margin:'13px 0 0'}}>Recruitment is open internationally. Applications are reviewed, and referral links become active only after approval. Applicants must follow applicable laws and Meridian’s affiliate terms.</p></details>
        <details style={{padding:'22px 0',borderBottom:'1px solid #e5ebe7'}}><summary style={{cursor:'pointer',fontWeight:700}}>When do commissions become payable?</summary><p style={{margin:'13px 0 0'}}>Eligible commissions accrue on qualifying paid recurring subscription invoices. They unlock after the referred customer’s second successful paid subscription invoice, then go through a 30-day review hold and any required verification.</p></details>
        <details style={{padding:'22px 0',borderBottom:'1px solid #e5ebe7'}}><summary style={{cursor:'pointer',fontWeight:700}}>Can affiliates receive payouts in every country?</summary><p style={{margin:'13px 0 0'}}>No. Applications are international, but payout availability depends on the selected provider’s country coverage, identity and tax checks, local requirements and currency support. Payout onboarding is not yet enabled for every country.</p></details>
        <details style={{padding:'22px 0',borderBottom:'1px solid #e5ebe7'}}><summary style={{cursor:'pointer',fontWeight:700}}>Do I need a Meridian account?</summary><p style={{margin:'13px 0 0'}}>Yes. You can review this public page without signing in, but you need a Meridian account to submit an application and access the separate affiliate dashboard.</p></details>
        <details style={{padding:'22px 0',borderBottom:'1px solid #e5ebe7'}}><summary style={{cursor:'pointer',fontWeight:700}}>Does Meridian guarantee referrals or earnings?</summary><p style={{margin:'13px 0 0'}}>No. Earnings depend on genuine customer referrals, eligible paid subscriptions, attribution, verification, refunds and programme rules. No employment, interview or career outcome is guaranteed by Meridian or its affiliates.</p></details>
      </div>
    </section>

    <section className="closing"><div><div className="eyebrow" style={{color:'#9dc7b8'}}>YOUR NEXT CHAPTER, SHARED</div><h2>Let’s make the next move<br/><em>count.</em></h2><p>Apply to become a Meridian affiliate.</p><Link href="/affiliates/join" className="button button-light button-large">Become a partner <span aria-hidden="true">↗</span></Link></div><div className="closing-star" aria-hidden="true">✳</div></section>

    <footer className="landing-footer"><Link href="/" className="logo"><span className="logo-mark">✳</span> meridian<span style={{color:'#6ab2a0'}}>.</span></Link><span>© {new Date().getFullYear()} Meridian. All rights reserved.</span><div style={{display:'flex',gap:22}}><Link href="/affiliates/terms">Affiliate terms</Link><Link href="/login">Sign in</Link></div></footer>
  </main>;
}
