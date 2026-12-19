import { Bell, Check, Circle } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { Shell } from '@/components/Shell';
import { markAllNotificationsRead, markNotificationRead } from './actions';

type NotificationRow = {
  notif_id: string;
  type: string;
  title: string;
  message: string;
  read_flag: boolean;
  created_at: string;
};

function notificationLabel(type: string): string {
  switch (type) {
    case 'match_alert': return 'Opportunity match';
    case 'subscription': return 'Subscription';
    case 'security': return 'Security';
    case 'application': return 'Application';
    case 'system': return 'Account update';
    default: return 'Update';
  }
}

function formattedDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date) + ' UTC';
}

export default async function Notifications({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; updated?: string }>;
}) {
  const { db, user } = await requireUser();
  const params = await searchParams;
  const { data, error } = await db
    .from('notifications')
    .select('notif_id,type,title,message,read_flag,created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .order('notif_id', { ascending: false })
    .limit(50);

  const notifications = (data ?? []) as NotificationRow[];
  const unreadCount = notifications.filter((item) => !item.read_flag).length;

  return (
    <Shell active="/notifications" email={user.email || ''}>
      <div className="topline">
        YOUR WORKSPACE <span className="slash">/</span> ACTIVITY
      </div>

      <div className="page-heading">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR CAREER AGENT</div>
        <h1>Stay in the loop<span>.</span></h1>
        <p>Important updates and opportunity alerts from Meridian, all in one place.</p>
      </div>

      {params.error === 'invalid' && (
        <div role="alert" className="alert error">That notification could not be updated.</div>
      )}
      {params.error === 'update' && (
        <div role="alert" className="alert error">We could not update your notifications. Please try again.</div>
      )}
      {params.updated === '1' && (
        <div role="status" className="alert">Notification marked as read.</div>
      )}
      {params.updated === 'all' && (
        <div role="status" className="alert">Unread notifications marked as read.</div>
      )}
      {error && (
        <div role="alert" className="alert error">Your activity could not be loaded. Please try again.</div>
      )}

      <section className="profile-main" aria-label="Recent notifications">
        <div className="panel form-section">
          <div className="panel-title">
            <div>
              <div className="overline">RECENT ACTIVITY</div>
              <h3>Your notifications</h3>
            </div>
            <Bell size={22} aria-hidden="true" />
          </div>
          <p>
            {unreadCount} unread in your latest {notifications.length} notifications.
            We show up to 50 recent updates.
          </p>
          {unreadCount > 0 && (
            <form action={markAllNotificationsRead}>
              <button type="submit" className="button button-outline">
                <Check size={15} aria-hidden="true" />
                Mark all as read
              </button>
            </form>
          )}
        </div>

        {!error && notifications.length === 0 && (
          <div className="panel empty-state big-empty">
            <div className="empty-orbit"><Bell size={19} aria-hidden="true" /></div>
            <h3>You’re all caught up<span>.</span></h3>
            <p>When Meridian has an important update or a new opportunity alert, it will appear here.</p>
          </div>
        )}

        {!error && notifications.map((item) => (
          <article
            className="panel form-section"
            key={item.notif_id}
            aria-labelledby={`notification-${item.notif_id}`}
          >
            <div className="application-heading">
              <div>
                <div className="overline">{notificationLabel(item.type)}</div>
                <h3 id={`notification-${item.notif_id}`}>{item.title}</h3>
                <small>
                  <time dateTime={item.created_at}>{formattedDate(item.created_at)}</time>
                </small>
              </div>
              <span className="status-pill" aria-label={item.read_flag ? 'Read' : 'Unread'}>
                {item.read_flag ? 'Read' : 'Unread'}
              </span>
            </div>
            <p style={{ marginTop: 16, whiteSpace: 'pre-wrap' }}>{item.message}</p>
            {!item.read_flag && (
              <form action={markNotificationRead}>
                <input type="hidden" name="notification_id" value={item.notif_id} />
                <button type="submit" className="button button-outline">
                  <Check size={15} aria-hidden="true" />
                  Mark as read
                </button>
              </form>
            )}
          </article>
        ))}
      </section>
    </Shell>
  );
}
