/**
 * Meridian notification service.
 *
 * Server-only. Delivers in-app notifications (via the `notify_user` RPC) and
 * optional email (via a configured SMTP/transactional provider). Email is
 * only sent when both the provider env is configured and the user's
 * preference for that notification type is enabled. Templates keep message
 * construction in one place and never include PII beyond what the event
 * itself carries.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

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

/** Send a raw email through the configured SMTP provider. Best-effort. */
async function sendEmail(to: string, subject: string, body: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  // Email is opt-in: no provider configured -> silently skip (in-app still fires).
  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();
  const rawPort = env.SMTP_PORT?.trim() || '587';
  const port = Number(rawPort);
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASSWORD;
  const hasUser = Boolean(user);
  const hasPassword = Boolean(pass?.trim());

  // Fail closed on malformed transport settings. Keep the port fallback here
  // identical to readiness so an empty environment value still means 587.
  const invalidHost = /\s/.test(host || '') || Boolean(host && (host.includes('/') || host.includes('\\')));
  if (!host || host.length > 253 || invalidHost
    || !from || /[\r\n]/.test(from)
    || !/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535
    || hasUser !== hasPassword) {
    return false;
  }

  try {
    // Dynamic import keeps the optional dependency out of the client bundle
    // and degrades gracefully when no provider is configured.
    const nodemailer = await import('nodemailer').catch(() => null);
    if (!nodemailer) return false;
    const transport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: hasUser && hasPassword ? { user, pass } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      tls: { minVersion: 'TLSv1.2' },
    });
    try {
      await transport.sendMail({ from, to, subject, text: body });
      return true;
    } finally {
      // A transport is created per message; close it so sockets are not kept
      // alive between jobs or after a best-effort delivery attempt.
      transport.close();
    }
  } catch {
    // Email delivery is best-effort; never throw into the caller's flow.
    return false;
  }
}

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
 * email is sent only when configured and explicitly enabled by the user. Never throws.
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
        result.inApp = !error && data !== null;
      } else {
        const { data, error } = await db.rpc('notify_user', {
          p_user_id: input.userId,
          p_type: input.type,
          p_title: title,
          p_message: message,
          p_dedup_key: input.dedupKey ?? null,
        });
        result.inApp = !error && data !== null;
      }
    } catch {
      result.inApp = false;
    }
  }

  // Email is sent only after the idempotent notification insert created
  // a new row. A duplicate dedup key or failed persistence must never result
  // in a second email for the same event.
  if (prefKey && optedIn && input.email && result.inApp) {
    result.email = await sendEmail(input.email, title, message);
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
