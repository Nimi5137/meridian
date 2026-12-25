import Link from 'next/link';
import {
  ArrowUpRight,
  Bell,
  BriefcaseBusiness,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Settings,
  Search,
  Sparkles,
  Compass,
  UserRound,
} from 'lucide-react';
import { Logo } from './Logo';
import { signOut } from '@/app/actions';
import { brand } from '@/config/brand';
import { FloatingCareerAgent } from './FloatingCareerAgent';

const workspaceLinks = [
  { label: 'Dashboard', href: '/dashboard', Icon: LayoutDashboard },
  { label: 'Jobs', href: '/jobs', Icon: Search },
  { label: 'Opportunities', href: '/opportunities', Icon: Compass },
  { label: 'Career Agent', href: '/agent', Icon: Sparkles },
  { label: 'Activity', href: '/notifications', Icon: Bell },
  { label: 'Applications', href: '/applications', Icon: BriefcaseBusiness },
  { label: 'Career profile', href: '/profile', Icon: UserRound },
] as const;

const preferenceLinks = [
  { label: 'Settings', href: '/settings', Icon: Settings },
  { label: 'Subscription', href: '/billing', Icon: CreditCard },
] as const;

function NavigationLink({
  label,
  href,
  Icon,
  active,
}: {
  label: string;
  href: string;
  Icon: typeof LayoutDashboard;
  active: string;
}) {
  const selected = active === href;
  return (
    <Link
      href={href}
      className={selected ? 'workspace-nav-link active' : 'workspace-nav-link'}
      aria-current={selected ? 'page' : undefined}
    >
      <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
      <span>{label}</span>
      {selected && <span className="workspace-nav-indicator" aria-hidden="true" />}
    </Link>
  );
}

export function Shell({
  children,
  active,
  email,
}: {
  children: React.ReactNode;
  active: string;
  email: string;
}) {
  const initial = email.trim().charAt(0).toUpperCase() || 'M';

  return (
    <div className="app-shell workspace-shell">
      <a className="skip-link" href="#workspace-main">Skip to main content</a>
      <aside className="sidebar workspace-sidebar">
        <div className="workspace-brand"><Logo href="/dashboard" /></div>

        <Link href="/agent" className="ask-meridian-link">
          <span className="ask-meridian-icon"><Sparkles size={17} /></span>
          <span>Ask Meridian</span>
          <ArrowUpRight size={16} className="ask-meridian-arrow" />
        </Link>

        <div className="workspace-nav-label">WORKSPACE</div>
        <nav className="side-nav workspace-nav" aria-label="Workspace">
          {workspaceLinks.map((item) => (
            <NavigationLink key={item.href} {...item} active={active} />
          ))}
        </nav>

        <div className="workspace-nav-label preferences-label">PREFERENCES</div>
        <nav className="side-nav workspace-nav" aria-label="Preferences">
          {preferenceLinks.map((item) => (
            <NavigationLink key={item.href} {...item} active={active} />
          ))}
        </nav>

        <div className="workspace-sidebar-bottom">
          <section className="agent-sidebar-card">
            <div className="agent-sidebar-status">
              <span className="agent-status-dot" />
              <strong>Career Agent</strong>
            </div>
            <p>Your profile and opportunity assessments, brought together in one place.</p>
            <Link href="/agent">Open your agent <ArrowUpRight size={14} /></Link>
          </section>

          <div className="workspace-account">
            <div className="workspace-avatar" aria-hidden="true">{initial}</div>
            <div className="workspace-account-copy">
              <strong>Your account</strong>
              <span title={email}>{email}</span>
            </div>
            <form action={signOut}>
              <button className="workspace-signout" type="submit" title="Sign out" aria-label="Sign out">
                <LogOut size={17} />
              </button>
            </form>
          </div>
        </div>
      </aside>

      <div className="workspace-mobile-header">
        <Logo href="/dashboard" />
        <Link href="/agent" className="mobile-ask-link"><Sparkles size={16} /> Ask Meridian</Link>
      </div>
      <nav className="workspace-mobile-nav" aria-label="Workspace">
        {workspaceLinks.map(({ label, href, Icon }) => (
          <Link key={href} href={href} className={active === href ? 'active' : ''} aria-current={active === href ? 'page' : undefined}>
            <Icon size={17} aria-hidden="true" />
            <span>{label === 'Career profile' ? 'Profile' : label}</span>
          </Link>
        ))}
      </nav>

      <main id="workspace-main" tabIndex={-1} className="app-main workspace-main">
        {children}
        <footer className="app-footer workspace-footer">
          <span>© {new Date().getFullYear()} {brand.name}</span>
          <span>Career, in motion.</span>
        </footer>
      </main>
      {active !== '/agent' && <FloatingCareerAgent />}
    </div>
  );
}
