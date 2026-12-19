import Link from 'next/link';
import { Shell } from '@/components/Shell';
import { changePassword } from '@/app/actions';
import { saveNotificationPreferences } from '@/app/settings/notification-actions';
import { requireUser } from '@/lib/auth';
import { isIntegrationAdmin } from '@/lib/readiness';
import { getNotificationPreferences } from '@/lib/notifications/notifier';

const preferenceLabelStyle = {
  display: 'grid',
  gridTemplateColumns: '20px minmax(0, 1fr)',
  alignItems: 'start',
  gap: 12,
  margin: 0,
  fontSize: 12,
  lineHeight: 1.5,
} as const;

const checkboxStyle = {
  width: 17,
  height: 17,
  margin: '2px 0 0',
  padding: 0,
  accentColor: '#438b7c',
} as const;

export default async function Settings({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const { db, user } = await requireUser();
  const params = await searchParams;
  const preferences = await getNotificationPreferences(db, user.id);
  const emailConfigured = Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_FROM?.trim());

  return (
    <Shell active="/settings" email={user.email || ''}>
      <div className="topline">
        YOUR WORKSPACE <span className="slash">/</span> SETTINGS
      </div>
      <div className="page-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR ACCOUNT</div>
        <h1>Make it yours<span>.</span></h1>
        <p>Manage your account, security and Career Agent preferences.</p>
      </div>

      {params.error && <div role="alert" className="alert error">{params.error}</div>}
      {params.saved === '1' && <div role="status" className="alert">Password updated.</div>}
      {params.saved === 'notifications' && (
        <div role="status" className="alert">Notification preferences updated.</div>
      )}

      <div className="profile-main">
        <section className="panel form-section">
          <div className="overline">ACCOUNT DETAILS</div>
          <h3>Your account</h3>
          <p>Signed in as {user.email}</p>
        </section>

        <section className="panel form-section">
          <div className="overline">CAREER AGENT</div>
          <h3>Notification preferences</h3>
          <p>
            Choose which updates Meridian may send. Email notifications are off until
            you explicitly enable each category. Proactive in-app match alerts follow
            your match-alert preference; other in-app notices may still appear.
          </p>
          <form action={saveNotificationPreferences} className="stack-form">
            <div style={{ display: 'grid', gap: 18 }}>
              <label style={preferenceLabelStyle}>
                <input
                  type="checkbox"
                  name="match_alerts"
                  value="on"
                  defaultChecked={preferences.match_alerts}
                  style={checkboxStyle}
                />
                <span>
                  <strong>New opportunity matches</strong>
                  <small style={{ display: 'block', marginTop: 3, color: '#71817f', fontWeight: 400 }}>
                    Enable proactive in-app match alerts and match-alert emails.
                  </small>
                </span>
              </label>
              <label style={preferenceLabelStyle}>
                <input
                  type="checkbox"
                  name="subscription_reminders"
                  value="on"
                  defaultChecked={preferences.subscription_reminders}
                  style={checkboxStyle}
                />
                <span>
                  <strong>Subscription reminders</strong>
                  <small style={{ display: 'block', marginTop: 3, color: '#71817f', fontWeight: 400 }}>
                    Allow email reminders about your Meridian subscription.
                  </small>
                </span>
              </label>
              <label style={preferenceLabelStyle}>
                <input
                  type="checkbox"
                  name="security_alerts"
                  value="on"
                  defaultChecked={preferences.security_alerts}
                  style={checkboxStyle}
                />
                <span>
                  <strong>Security alerts</strong>
                  <small style={{ display: 'block', marginTop: 3, color: '#71817f', fontWeight: 400 }}>
                    Allow email notifications about important account-security events.
                  </small>
                </span>
              </label>
              <label style={preferenceLabelStyle}>
                <input
                  type="checkbox"
                  name="application_updates"
                  value="on"
                  defaultChecked={preferences.application_updates}
                  style={checkboxStyle}
                />
                <span>
                  <strong>Application updates</strong>
                  <small style={{ display: 'block', marginTop: 3, color: '#71817f', fontWeight: 400 }}>
                    Allow email updates about application activity.
                  </small>
                </span>
              </label>
            </div>
            <button type="submit" className="button button-dark">Save notification preferences</button>
          </form>
          {!emailConfigured && (
            <p role="status" className="disclaimer">
              Email delivery is not configured in this environment. Your preferences
              will be saved, but email messages will not be sent until SMTP is configured.
            </p>
          )}
        </section>

        <section className="panel form-section">
          <div className="overline">SECURITY</div>
          <h3>Change password</h3>
          <form action={changePassword} className="stack-form">
            <label>
              New password
              <input
                type="password"
                name="password"
                minLength={8}
                maxLength={1024}
                required
                autoComplete="new-password"
              />
            </label>
            <button className="button button-dark" type="submit">Update password</button>
          </form>
        </section>

        {isIntegrationAdmin(user.id) && (
          <section className="panel form-section">
            <div className="overline">ADMINISTRATION</div>
            <h3>Integration readiness</h3>
            <p>Inspect configuration status without exposing secret values.</p>
            <Link href="/admin/readiness" className="button button-outline">
              Open readiness center ↗
            </Link>
          </section>
        )}

        <section className="panel form-section">
          <div className="overline">CONNECTIONS</div>
          <h3>Mail and calendar</h3>
          <p>Manage optional read-only connections and permissions.</p>
          <Link href="/settings/integrations" className="button button-outline">
            Manage connections ↗
          </Link>
        </section>

        <section className="panel form-section">
          <div className="overline">AI ACTIVITY</div>
          <h3>Provider usage</h3>
          <p>
            Review recent AI calls and provider-reported token counts. This is not an
            authoritative billing record.
          </p>
          <Link href="/account/ai-usage" className="button button-outline">
            View AI activity ↗
          </Link>
        </section>

        <section className="panel form-section">
          <div className="overline">PRIVACY</div>
          <h3>Your data</h3>
          <p>
            Download your profile, career entries, application records, interviews,
            drafts, matches, import records, AI activity and billing status as JSON.
            Original CV files are downloaded separately from your profile. Large exports
            may require support.
          </p>
          <a href="/account/export" className="button button-outline">Download account data ↓</a>
          <p>Account deletion is disabled by default and requires staging review.</p>
          <Link href="/account/delete" className="button button-outline">
            Account deletion ↗
          </Link>
        </section>
      </div>
    </Shell>
  );
}
