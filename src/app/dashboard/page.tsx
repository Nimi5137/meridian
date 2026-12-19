import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Compass,
  Sparkles,
  Target,
} from 'lucide-react';
import { OnboardingSteps } from '@/components/OnboardingSteps';
import { onboardingSteps } from '@/lib/onboarding';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';

function MetricCard({
  label,
  value,
  note,
  Icon,
}: {
  label: string;
  value: string | number;
  note: string;
  Icon: typeof Compass;
}) {
  return (
    <article className="overview-metric">
      <div className="overview-metric-top">
        <span>{label}</span>
        <span className="overview-metric-icon"><Icon size={18} /></span>
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

export default async function Dashboard() {
  const { db, user } = await requireUser();
  const [profile, apps, jobs, career, cv, matches] = await Promise.all([
    db.from('profiles')
      .select('full_name,headline,location,summary,skills,desired_roles,work_preferences')
      .eq('user_id', user.id)
      .maybeSingle(),
    db.from('applications')
      .select('id,status,created_at,jobs(title,company)', { count: 'exact' })
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(5),
    db.from('jobs')
      .select('id', { count: 'exact', head: true })
      .eq('active', true),
    db.from('career_entries')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id),
    db.from('original_cvs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id),
    db.from('job_matches')
      .select('job_id', { count: 'exact', head: true })
      .eq('user_id', user.id),
  ]);

  const steps = onboardingSteps({ profile, career, cv, applications: apps });
  const firstName = profile.data?.full_name?.trim().split(/\s+/)[0];
  const profileStatus = steps[0].state === 'unknown'
    ? 'Unavailable'
    : steps[0].state === 'done'
      ? 'Started'
      : 'Not started';

  return (
    <Shell active="/dashboard" email={user.email || ''}>
      <div className="topline workspace-topline">
        <span>WORKSPACE <span className="slash">/</span> DASHBOARD</span>
        <span className="workspace-topline-note"><span className="workspace-live-dot" /> YOUR CAREER, IN MOTION</span>
      </div>

      <section className="overview-heading">
        <div>
          <div className="overview-eyebrow"><span /> YOUR CAREER WORKSPACE</div>
          <h1>{firstName ? `Welcome back, ${firstName}.` : 'Welcome to Meridian.'}</h1>
          <p>Bring your experience, opportunities and next steps into focus.</p>
        </div>
        <Link href="/profile" className="overview-secondary-action">
          Career profile <ArrowUpRight size={16} />
        </Link>
      </section>

      <section className="overview-hero">
        <div className="overview-hero-content">
          <div className="overview-hero-eyebrow"><Sparkles size={15} /> YOUR CAREER AGENT</div>
          <h2>Make your next move<br /><span>with more clarity.</span></h2>
          <p>Tell Meridian what you want to achieve. Your agent can help you understand your profile, assess opportunities and decide what to do next.</p>
          <div className="overview-hero-actions">
            <Link href="/agent" className="overview-primary-action">Ask Meridian <ArrowRight size={16} /></Link>
            <Link href="/opportunities" className="overview-hero-text-link">Explore opportunities <ArrowUpRight size={15} /></Link>
          </div>
        </div>
        <div className="overview-hero-art" aria-hidden="true">
          <div className="overview-orbit overview-orbit-one" />
          <div className="overview-orbit overview-orbit-two" />
          <div className="overview-orbit-core"><Sparkles size={34} /></div>
          <span className="overview-art-caption">A MORE CONSIDERED<br />WAY FORWARD</span>
        </div>
      </section>

      <section className="overview-metrics" aria-label="Workspace summary">
        <MetricCard
          label="ACTIVE LISTINGS"
          value={jobs.error || jobs.count === null ? '—' : jobs.count}
          note="Available in the job database"
          Icon={Compass}
        />
        <MetricCard
          label="SAVED ASSESSMENTS"
          value={matches.error || matches.count === null ? '—' : matches.count}
          note="Stored results; some may need re-analysis"
          Icon={Target}
        />
        <MetricCard
          label="OPPORTUNITIES TRACKED"
          value={apps.error || apps.count === null ? '—' : apps.count}
          note="Saved in your applications"
          Icon={BriefcaseBusiness}
        />
      </section>

      {(apps.error || jobs.error || profile.error || matches.error) && (
        <div className="alert error">Some workspace data could not be loaded. Please try again later.</div>
      )}

      <section className="overview-content-grid">
        <div className="overview-steps-panel">
          <div className="overview-section-heading">
            <div>
              <span className="overview-section-kicker">BUILD YOUR FOUNDATION</span>
              <h2>Your next steps</h2>
            </div>
            <span className="overview-profile-status">{profileStatus}</span>
          </div>
          <OnboardingSteps steps={steps} />
        </div>

        <section className="overview-activity-panel">
          <div className="overview-section-heading">
            <div>
              <span className="overview-section-kicker">KEEP YOUR MOMENTUM</span>
              <h2>Recent activity</h2>
            </div>
            <Link href="/applications" aria-label="View all applications">View all <ArrowUpRight size={15} /></Link>
          </div>

          {apps.error ? (
            <div className="overview-empty-state">Recent activity could not be loaded.</div>
          ) : apps.data?.length ? (
            <div className="overview-activity-list">
              {apps.data.map((app) => {
                const job = Array.isArray(app.jobs) ? app.jobs[0] : app.jobs;
                return (
                  <Link href="/applications" className="overview-activity-item" key={app.id}>
                    <span className="overview-activity-icon"><BriefcaseBusiness size={17} /></span>
                    <span className="overview-activity-copy">
                      <strong>{job?.title || 'Saved opportunity'}</strong>
                      <small>{job?.company || 'Company unavailable'} · {app.status.replaceAll('_', ' ')}</small>
                    </span>
                    <ArrowUpRight size={15} className="overview-activity-arrow" />
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="overview-empty-state">
              <span className="overview-empty-icon"><BriefcaseBusiness size={20} /></span>
              <strong>Your next opportunity starts here.</strong>
              <p>Save a role that interests you and it will appear in this space.</p>
              <Link href="/opportunities">Browse opportunities <ArrowRight size={15} /></Link>
            </div>
          )}

          <div className="overview-trust-note">
            <span><Sparkles size={16} /></span>
            <p>Meridian helps you prepare and make informed decisions. You stay in control of every application submission.</p>
          </div>
        </section>
      </section>
    </Shell>
  );
}
