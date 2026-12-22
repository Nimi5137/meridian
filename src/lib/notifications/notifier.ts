/**
 * Meridian notification service.
 *
 * Server-only. Delivers in-app notifications (via the `notify_user` RPC) and
 * optional email (via the durable SMTP outbox). Email is only queued when
 * the user has explicitly enabled that notification category. Templates keep message
 * construction in one place and never include PII beyond what the event
 * itself carries.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {adminClient} from '@/lib/supabase/admin';

export type NotificationType = 'match_alert' | 'subscription' | 'security' | 'system' | 'application';

export interface NotificationInput {
  userId: string;
  /** Recipient email address. Required for email delivery; when absent, only
   * the in-app notification fires (no address to send to). */
  email?: string;
  type: NotificationType;
  title: string;
  message: string;
  /** Idempotency key for duplicate event delivery. */
  dedupKey?: string;
  /** When true, the in-app notification also respects the matching preference. */
  respectPreferenceForInApp?: boolean;
  /**
   * Use a server-role table insert instead of the user-scoped RPC. Only
   * background workers using the Supabase service-role client may set this.
   */
  useServiceRolePersistence?: boolean;
}

const VALID_TYPES: ReadonlySet<string> = new Set(['match_alert', 'subscription', 'security', 'system', 'application']);

/** Per-user notification preference flags (keyed by the plural preference). */
export interface NotificationPreferences {
  match_alerts: boolean;
  subscription_reminders: boolean;
  security_alerts: boolean;
  application_updates: boolean;
}

/** Map a notification type to its preference flag key. */
export const EMAIL_PREFERENCE_BY_TYPE: Partial<Record<NotificationType, keyof NotificationPreferences>> = {
  match_alert: 'match_alerts',
  subscription: 'subscription_reminders',
  security: 'security_alerts',
  application: 'application_updates',
};

const DEFAULT_PREFERENCES: NotificationPreferences = {
  // Email is a user-controlled, opt-in channel. Accounts without a saved
  // preference record must never receive unsolicited notification email.
  match_alerts: false,
  subscription_reminders: false,
  security_alerts: false,
  application_updates: false,
};

/** Read a user's notification preferences (defaults off until explicitly enabled). */
export async function getNotificationPreferences(
  db: SupabaseClient,
  userId: string,
): Promise<NotificationPreferences> {
  const { data, error } = await db
    .from('notification_preferences')
    .select('match_alerts,subscription_reminders,security_alerts,application_updates')
    .eq('user_id', userId)
    .single();
  if (error || !data) return { ...DEFAULT_PREFERENCES };
  return {
    match_alerts: Boolean(data.match_alerts),
    subscription_reminders: Boolean(data.subscription_reminders),
    security_alerts: Boolean(data.security_alerts),
    application_updates: Boolean(data.application_updates),
  };
}

/** Persist a user's notification preferences. */
export async function setNotificationPreferences(
  db: SupabaseClient,
  userId: string,
  prefs: Partial<NotificationPreferences>,
): Promise<boolean> {
  const { data: current, error: readError } = await db
    .from('notification_preferences')
    .select('match_alerts,subscription_reminders,security_alerts,application_updates')
    .eq('user_id', userId)
    .maybeSingle();
  if (readError) return false;

  const merged: NotificationPreferences = {
    ...(current ? {
      match_alerts: Boolean(current.match_alerts),
      subscription_reminders: Boolean(current.subscription_reminders),
      security_alerts: Boolean(current.security_alerts),
      application_updates: Boolean(current.application_updates),
    } : DEFAULT_PREFERENCES),
    ...prefs,
  };
  const { error } = await db
    .from('notification_preferences')
    .upsert({
      user_id: userId,
      ...merged,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
  return !error;
}

/**
 * Deliver a notification. In-app delivery can respect the matching preference;
 * email is queued only when explicitly enabled by the user. Never throws.
 */
export async function notifyUser(
  db: SupabaseClient,
  input: NotificationInput,
): Promise<{ inApp: boolean; email: boolean }> {
  const result = { inApp: false, email: false };
  if (!VALID_TYPES.has(input.type)) return result;
  const title = input.title.slice(0, 200);
  const message = input.message.slice(0, 2000);
  if (input.dedupKey && input.dedupKey.length > 200) return result;

  let notificationId: string | null = null;
  const prefKey = EMAIL_PREFERENCE_BY_TYPE[input.type];
  let preferences: NotificationPreferences = { ...DEFAULT_PREFERENCES };
  let preferenceReadSucceeded = true;
  if (prefKey) {
    try {
      const { data, error } = await db
        .from('notification_preferences')
        .select('match_alerts,subscription_reminders,security_alerts,application_updates')
        .eq('user_id', input.userId)
        .maybeSingle();
      if (error) {
        preferenceReadSucceeded = false;
      } else if (data) {
        preferences = {
          match_alerts: Boolean(data.match_alerts),
          subscription_reminders: Boolean(data.subscription_reminders),
          security_alerts: Boolean(data.security_alerts),
          application_updates: Boolean(data.application_updates),
        };
      }
    } catch {
      preferenceReadSucceeded = false;
    }
  }

  const optedIn = preferenceReadSucceeded && (!prefKey || preferences[prefKey]);
  // Existing interactive notifications keep their in-app behavior. Proactive
  // events can opt into strict preference enforcement so disabling match
  // alerts suppresses both in-app and email delivery.
  if (!input.respectPreferenceForInApp || optedIn) {
    try {
      if (input.useServiceRolePersistence) {
        // The scheduled worker runs with the service-role client, not a
        // user JWT. Persist through the protected table API so notification
        // delivery does not depend on execute grants intended for authenticated
        // interactive callers. The unique (user_id, dedup_key) index remains
        // the idempotency boundary; a conflict returns no row and sends no mail.
        const { data, error } = await db.from('notifications').insert({
          user_id: input.userId,
          type: input.type,
          title,
          message,
          dedup_key: input.dedupKey ?? null,
        }).select('notif_id').maybeSingle();
        notificationId = !error && typeof data?.notif_id === 'string' ? data.notif_id : null;
        result.inApp = notificationId !== null;
      } else {
        const { data, error } = await db.rpc('notify_user', {
          p_user_id: input.userId,
          p_type: input.type,
          p_title: title,
          p_message: message,
          p_dedup_key: input.dedupKey ?? null,
        });
        notificationId = !error && typeof data === 'string' ? data : null;
        result.inApp = notificationId !== null;
      }
    } catch {
      result.inApp = false;
    }
  }

  // Email is queued only after a new in-app notification was persisted.
  // The unique notification_id is the durable idempotency boundary.
  if (prefKey && optedIn && input.email && notificationId) {
    try {
      const {data,error} = await adminClient().from('notification_email_outbox').insert({
        notification_id: notificationId,
        user_id: input.userId,
        recipient_email: input.email,
        subject: title,
        body: message,
      }).select('id').maybeSingle();
      result.email = !error && typeof data?.id === 'string';
    } catch { result.email = false; }
  }
  return result;
}

/** Templates for common events. */
export const notificationTemplates = {
  matchAlert: (jobTitle: string, company: string) => ({
    type: 'match_alert' as NotificationType,
    title: 'New match found',
    message: `${company} — ${jobTitle} matches your profile. Review the opportunity in your feed.`,
  }),
  applicationConfirmed: (jobTitle: string) => ({
    type: 'application' as NotificationType,
    title: 'Application submitted',
    message: `Your application for ${jobTitle} was submitted successfully.`,
  }),
  applicationFailed: (jobTitle: string) => ({
    type: 'application' as NotificationType,
    title: 'Submission needs attention',
    message: `The submission for ${jobTitle} could not be completed. Review and try again.`,
  }),
  securityAlert: (summary: string) => ({
    type: 'security' as NotificationType,
    title: 'Security alert',
    message: summary,
  }),
};
