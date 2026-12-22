/**
 * Meridian notification service.
 *
 * Server-only. Delivers in-app notifications (via the `notify_user` RPC) and
 * optional email (via the durable SMTP outbox). The email result indicates
 * a successful queue insert, not final SMTP delivery. Templates keep message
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

  // One security-definer transaction creates the in-app notification and,
  // when the stored category preference is opted in, its unique email outbox
  // row. The database checks auth.uid() against p_user_id, or permits the
  // scheduled service_role worker. "email" means queued, not yet delivered.
  try {
    const { data, error } = await db.rpc('notify_user_with_email_outbox', {
      p_user_id: input.userId,
      p_type: input.type,
      p_title: title,
      p_message: message,
      p_dedup_key: input.dedupKey ?? null,
      p_email: EMAIL_PREFERENCE_BY_TYPE[input.type] ? (input.email ?? null) : null,
      p_respect_preference_for_in_app: input.respectPreferenceForInApp ?? false,
    });
    if (error || !Array.isArray(data) || data.length !== 1) return result;
    const row = data[0] as { notification_id?: unknown; email_queued?: unknown };
    result.inApp = typeof row?.notification_id === 'string';
    result.email = row?.email_queued === true;
  } catch {
    // Notification delivery is best-effort for the caller. A failed atomic
    // transaction persists neither half, so a later event retry can retry both.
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
