import Link from 'next/link';
import type {Metadata} from 'next';
import {activeProgramme} from '@/lib/affiliates/config';
import styles from './affiliate-program.module.css';

export const dynamic='force-dynamic';
export const metadata:Metadata={
  title:'Meridian Partner Programme',
  description:'Introduce Meridian to people building their next career move. Apply to become a partner and earn commission on eligible subscriptions.'
};

function money(minor:number,currency:string){
  return new Intl.NumberFormat('en',{style:'currency',currency:currency.toUpperCase(),maximumFractionDigits:2}).format(minor/100);
}

export default async function AffiliateProgrammePage(){
  const programme=await activeProgramme();
  const commission=(programme.commission_bps/100).toLocaleString('en',{maximumFractionDigits:2});
  const currency=programme.payout_currency||'eur';
  return <main className={styles.page}>
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label="Meridian home"><span>✳</span> meridian<span className={styles.brandDot}>.</span></Link>
      <nav className={styles.nav} aria-label="Affiliate programme"><a href="#who">Who it suits</a><a href="#how">How it works</a><a href="#commission">Commission</a><Link href="/affiliates/terms">Terms</Link></nav>
      <div className={styles.headerActions}><Link href="/login">Sign in</Link><Link href="/affiliates/join" className={styles.headerButton}>Apply to partner <span>↗</span></Link></div>
    </header>

    <section className={styles.hero}>
      <div className={styles.heroCopy}>
        <p className={styles.eyebrow}><span/> THE MERIDIAN PARTNER PROGRAMME</p>
        <h1>Help people make<br/>their next career move.<br/><em>Grow with them.</em></h1>
        <p className={styles.heroLead}>Introduce your audience to a more considered way to discover opportunities and move their careers forward. Build a trusted partnership with Meridian and earn recurring commission from eligible subscriptions.</p>
        <div className={styles.heroActions}>{programme.recruitment_open?<Link href="/affiliates/join" className={styles.primaryButton}>Apply to become a partner <span>↗</span></Link>:<span className={styles.closedButton}>Applications are currently paused</span>}<a className={styles.secondaryLink} href="#how">See how it works <span>↓</span></a></div>
        <div className={styles.heroFacts}><div><strong>{programme.recruitment_open?"Applications open":"Applications paused"}</strong><small>{programme.geographic_scope==="international"?"International applicants welcome":"Review country eligibility"}</small></div><i/><div><strong>Reviewed partnerships</strong><small>Links activate after approval</small></div></div>
      </div>
      <div className={styles.heroVisual}>
        <div className={styles.visualOrb}/><div className={styles.visualOrbTwo}/>
        <div className={styles.visualLabel}>MERIDIAN / PARTNER SPACE <span>01 — 04</span></div>
        <div className={styles.dashboard}>
          <div className={styles.dashboardTop}><div className={styles.dashboardBrand}><span>✳</span><strong>MERIDIAN PARTNERS</strong></div><span className={styles.dashboardTag}>PARTNER VIEW</span></div>
          <div className={styles.dashboardTitle}>Your work.<br/><em>Shared well.</em></div>
          <p className={styles.dashboardSub}>A clear place to manage your partnership.</p>
          <div className={styles.dashboardRows}>
            <div className={styles.dashboardRow}><span className={styles.rowIcon}>↗</span><div><strong>Referral link</strong><small>Your approved link and tracking status</small></div><span className={styles.rowArrow}>→</span></div>
            <div className={styles.dashboardRow}><span className={`${styles.rowIcon} ${styles.rowPeach}`}>◎</span><div><strong>Performance</strong><small>Clicks, attributed customers and commissions</small></div><span className={styles.rowArrow}>→</span></div>
            <div className={styles.dashboardRow}><span className={`${styles.rowIcon} ${styles.rowBlue}`}>▤</span><div><strong>Programme resources</strong><small>Brand guidance, links and terms</small></div><span className={styles.rowArrow}>→</span></div>
          </div>
          <div className={styles.dashboardFoot}><span>PARTNER EXPERIENCE</span><span>✳ MERIDIAN</span></div>
        </div>
        <div className={styles.visualNote}><span>✳</span><div><strong>Built around trust.</strong><small>Clear rules. Consent-led referrals.</small></div></div>
        <div className={styles.visualCaption}>A CAREER TOOL FOR REAL WORKING LIVES</div>
      </div>
    </section>

    <div className={styles.trustStrip}><span>MADE FOR PEOPLE WHO HELP PEOPLE GROW</span><i>✳</i><span>CREATORS</span><i>✳</i><span>EDUCATORS</span><i>✳</i><span>COMMUNITIES</span><i>✳</i><span>PUBLISHERS</span></div>

    <section id="who" className={styles.section}>
      <div className={styles.sectionHead}><div><p className={styles.eyebrow}>WHO WE WANT TO WORK WITH</p><h2>Relevance matters<br/>more than <em>reach.</em></h2></div><p>We’re looking for people and organizations who already help others navigate work, skills and career decisions. You don’t need a massive audience. We care about a genuine connection and a thoughtful reason to recommend Meridian.</p></div>
      <div className={styles.partnerGrid}>
        <article><span>01 / CREATE</span><div className={styles.partnerIcon}>✳</div><h3>Creators and voices</h3><p>People publishing trusted career, work, productivity, learning or professional-growth content.</p></article>
        <article><span>02 / TEACH</span><div className={`${styles.partnerIcon} ${styles.partnerPeach}`}>▤</div><h3>Educators and coaches</h3><p>Career educators, coaches and trainers helping people build skills and make informed moves.</p></article>
        <article><span>03 / CONNECT</span><div className={`${styles.partnerIcon} ${styles.partnerBlue}`}>◎</div><h3>Communities and networks</h3><p>Professional groups, alumni networks and communities supporting people through career change.</p></article>
        <article><span>04 / PUBLISH</span><div className={`${styles.partnerIcon} ${styles.partnerGold}`}>↗</div><h3>Publishers and specialists</h3><p>Newsletters, publications, review sites, agencies and services reaching relevant audiences.</p></article>
      </div>
    </section>

    <section className={styles.darkBand}>
      <div className={styles.darkBandLeft}><p className={styles.eyebrowLight}>WHAT MAKES A STRONG APPLICATION</p><h2>Show us the<br/><em>connection.</em></h2><p>Strong partners can explain who they reach, why Meridian fits, and how they’ll introduce it honestly.</p></div>
      <div className={styles.criteriaList}>
        <div><span>01</span><p><strong>A real, public presence</strong><small>A website, publication, creator profile, professional page or community link we can review.</small></p></div>
        <div><span>02</span><p><strong>A relevant audience</strong><small>People interested in work, job searching, professional development or career transitions.</small></p></div>
        <div><span>03</span><p><strong>A clear promotion plan</strong><small>Specific channels and useful formats — not just a promise to share a link.</small></p></div>
        <div><span>04</span><p><strong>Responsible promotion</strong><small>Transparent affiliate disclosures, accurate claims and respect for privacy and consent.</small></p></div>
      </div>
    </section>

    <section id="how" className={styles.section}>
      <div className={styles.sectionHead}><div><p className={styles.eyebrow}>FROM APPLICATION TO PARTNERSHIP</p><h2>Four steps.<br/><em>One clear process.</em></h2></div><p>There’s no hidden shortcut. You apply, we review the fit, approved partners share a unique referral link, and eligible results appear in their partner dashboard.</p></div>
      <div className={styles.steps}>
        <article><span>01</span><h3>Apply</h3><p>Tell us about your work, your public channels, your audience and how you plan to promote Meridian. No bank or card details are requested.</p></article>
        <article><span>02</span><h3>Review</h3><p>We review the information and your public examples. You’ll see your application status in your Meridian account.</p></article>
        <article><span>03</span><h3>Share</h3><p>After approval, your referral link becomes available. Visitors decide whether to allow referral tracking before attribution is recorded.</p></article>
        <article><span>04</span><h3>Track</h3><p>See referred customers and commission activity in your dashboard. Eligible commissions unlock under the published payment rules.</p></article>
      </div>
      <div className={styles.privacyCallout}><span>⌑</span><p><strong>Referral tracking respects choice.</strong> Meridian asks visitors for consent before setting referral attribution. If they decline, they can continue to Meridian without referral tracking.</p></div>
    </section>

    <section id="commission" className={styles.commissionSection}>
      <div className={styles.commissionIntro}><p className={styles.eyebrow}>THE CURRENT PROGRAMME TERMS</p><h2>Rewarded for<br/>lasting <em>value.</em></h2><p>Earn commission when people you introduce become paying Meridian customers. The current programme rules are shown here and in the full terms before you apply.</p><Link href="/affiliates/terms" className={styles.inlineLink}>Read the full programme terms <span>↗</span></Link></div>
      <div className={styles.rateCard}>
        <div className={styles.rateCardTop}><span>CURRENT STANDARD COMMISSION</span><span className={styles.rateBadge}>VERSION {programme.version}</span></div>
        <div className={styles.rate}>{commission}<small>%</small></div>
        <p className={styles.rateCaption}>of eligible subscription revenue</p>
        <div className={styles.rateDivider}/>
        <div className={styles.ruleRow}><span>Commission period</span><strong>Up to {programme.commission_duration_months} months</strong></div>
        <div className={styles.ruleRow}><span>Commission unlock</span><strong>{programme.payment_unlock_count} successful paid invoices</strong></div>
        <div className={styles.ruleRow}><span>Attribution window</span><strong>{programme.attribution_window_days} days</strong></div>
        <div className={styles.ruleRow}><span>Minimum payout threshold</span><strong>{money(programme.payout_minimum_minor,currency)}</strong></div>
        <div className={styles.ruleRow}><span>Review hold after unlock</span><strong>{programme.refund_hold_days} days</strong></div>
        <div className={styles.rateFoot}>These terms are versioned. New settings apply prospectively; existing referred customers retain their locked terms.</div>
      </div>
      <div className={styles.commissionNotes}>
        <div><strong>What counts?</strong><p>Qualifying non-zero recurring subscription payments. Eligible revenue excludes VAT/sales tax, discounts, promotional credits, refunds and chargebacks.</p></div>
        <div><strong>When does it unlock?</strong><p>Commission accrues on eligible invoices and remains locked until the referred customer reaches the required successful paid invoice count. Annual billing can mean a longer wait.</p></div>
        <div><strong>What about payouts?</strong><p>Commissions are subject to review and verification. International applications are open, but payout availability depends on provider coverage, identity/tax checks, local requirements and supported currencies. Payout onboarding is not yet available in every country.</p></div>
      </div>
    </section>

    <section className={styles.faqSection}>
      <div className={styles.sectionHead}><div><p className={styles.eyebrow}>THE PRACTICAL DETAILS</p><h2>Questions worth<br/><em>asking.</em></h2></div><p>We prefer to be clear about what the programme does — and what it doesn’t promise.</p></div>
      <div className={styles.faqList}>
        <details><summary>Is there a minimum audience size?</summary><p>No minimum follower or visitor count is set for applications. We review audience relevance, your public presence and the quality of your promotion plan.</p></details>
        <details><summary>Can I apply from outside Europe?</summary><p>Yes. Applications are open internationally. However, a supported payout method may not be available in every country. Country eligibility and verification requirements are checked separately before any payout.</p></details>
        <details><summary>Do I need to pay to join?</summary><p>There is no programme application fee. You do need a Meridian account to submit an application. Do not buy traffic or pay a third party claiming to guarantee admission.</p></details>
        <details><summary>When will my referral link be available?</summary><p>Only after your application is approved. A pending application does not create an active referral link.</p></details>
        <details><summary>How is referral attribution handled?</summary><p>Meridian uses the published attribution window and last eligible recorded click. Visitors are asked for consent before referral tracking is set. Declining tracking does not block access to Meridian.</p></details>
        <details><summary>Can I promise someone a job or interview?</summary><p>No. Affiliates must not promise employment, interviews, salary increases or guaranteed outcomes. Describe Meridian accurately and disclose the affiliate relationship clearly.</p></details>
        <details><summary>Are payouts automated today?</summary><p>No. Payout requests require a verified provider and account reference. The current programme does not automatically transfer money, and no bank or card details are collected in the application form.</p></details>
      </div>
    </section>

    <section className={styles.finalCta}><div><p className={styles.eyebrowLight}>PARTNER WITH MERIDIAN</p><h2>Make your recommendation<br/><em>mean something.</em></h2><p>Tell us who you reach and how Meridian can help them move forward.</p>{programme.recruitment_open?<Link href="/affiliates/join" className={styles.lightButton}>Start your application <span>↗</span></Link>:<span className={styles.closedButton}>Applications are currently paused</span>}</div><div className={styles.ctaMark}>✳</div></section>

    <footer className={styles.footer}><Link href="/" className={styles.brand}><span>✳</span> meridian<span className={styles.brandDot}>.</span></Link><p>© {new Date().getFullYear()} Meridian. All rights reserved.</p><div><Link href="/affiliates/terms">Affiliate terms</Link><Link href="/login">Sign in</Link></div></footer>
  </main>;
}
