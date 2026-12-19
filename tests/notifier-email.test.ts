/**
 * Priority 10 — Notification delivery tests.
 *
 * Covers the notifier's in-app delivery, email opt-in, and the critical fix:
 * email must be sent to the user's actual address, not their UUID. Also
 * verifies that a missing email address skips email without breaking the
 * in-app notification.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));

// Mock nodemailer so email delivery is controllable without a real SMTP server.
const transport = vi.hoisted(() => ({
  sendMail: vi.fn(),
  close: vi.fn(),
  options: [] as Array<Record<string, unknown>>,
}));
vi.mock('nodemailer', () => {
  const createTransport = (options: Record<string, unknown>) => {
    transport.options.push(options);
    return { sendMail: transport.sendMail, close: transport.close };
  };
  return {
    createTransport,
    default: { createTransport },
  };
});

import { notifyUser, getNotificationPreferences } from '../src/lib/notifications/notifier';

const UID = '00000000-0000-4000-8000-000000000333';
const EMAIL = 'candidate@example.org';

function dbWith(opts: {
  notifyUserRpc?: (...args: unknown[]) => Promise<{ data: unknown; error: unknown }>;
  prefs?: Record<string, boolean> | null;
  notificationInsertResult?: { data: unknown; error: unknown };
}) {
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    if (name === 'notify_user') {
      return opts.notifyUserRpc
        ? await opts.notifyUserRpc(args)
        : { data: 'n1', error: null };
    }
    return { data: null, error: null };
  });
  const from = vi.fn((table: string) => {
    if (table === 'notifications') {
      const builder = {
        insert: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue(
          opts.notificationInsertResult ?? { data: { notif_id: 'n1' }, error: null },
        ),
      };
      return builder;
    }

    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: opts.prefs ?? null, error: null }),
      single: vi.fn().mockResolvedValue({
        data: opts.prefs ?? null,
        error: opts.prefs ? null : { code: 'PGRST116' },
      }),
    };
    return builder;
  });
  return { rpc, from } as unknown as import('@supabase/supabase-js').SupabaseClient;
}

// SMTP env that makes sendEmail attempt delivery.
const SMTP_ENV = {
  SMTP_HOST: 'smtp.example.org',
  SMTP_FROM: 'noreply@meridian.test',
  SMTP_PORT: '587',
};

beforeEach(() => {
  vi.clearAllMocks();
  transport.options.length = 0;
  // Configure SMTP so sendEmail attempts delivery.
  process.env.SMTP_HOST = SMTP_ENV.SMTP_HOST;
  process.env.SMTP_FROM = SMTP_ENV.SMTP_FROM;
  process.env.SMTP_PORT = SMTP_ENV.SMTP_PORT;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASSWORD;
});

describe('notifier — email recipient (Priority 10)', () => {
  it('sends email to the provided address, not the user id', async () => {
    transport.sendMail.mockResolvedValue({ messageId: 'mid' });
    const db = dbWith({ prefs: { match_alerts: true } });
    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });
    expect(result.inApp).toBe(true);
    expect(result.email).toBe(true);
    // The recipient must be the email address, never the UUID.
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    const mail = transport.sendMail.mock.calls[0][0];
    expect(mail.to).toBe(EMAIL);
    expect(mail.to).not.toBe(UID);
    expect(transport.options[0]).toMatchObject({
      host: SMTP_ENV.SMTP_HOST,
      port: 587,
      secure: false,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      tls: { minVersion: 'TLSv1.2' },
    });
    expect(transport.close).toHaveBeenCalledTimes(1);
  });

  it('uses the service-role notification insert for background workers', async () => {
    transport.sendMail.mockResolvedValue({ messageId: 'mid' });
    const db = dbWith({ prefs: { match_alerts: true } });
    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
      dedupKey: 'proactive-match:job-3:profile-1:snapshot-3',
      respectPreferenceForInApp: true,
      useServiceRolePersistence: true,
    });

    expect(result.inApp).toBe(true);
    expect(result.email).toBe(true);
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    expect((db.from as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith('notifications');
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('does not send email when a service-role insert hits a deduplication conflict', async () => {
    const db = dbWith({
      prefs: { match_alerts: true },
      notificationInsertResult: { data: null, error: { code: '23505' } },
    });

    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
      dedupKey: 'proactive-match:job-4:profile-1:snapshot-4',
      respectPreferenceForInApp: true,
      useServiceRolePersistence: true,
    });

    expect(result.inApp).toBe(false);
    expect(result.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('does not send duplicate email when the notification deduplication key already exists', async () => {
    const notifyRpc = vi.fn().mockResolvedValue({ data: null, error: null });
    const db = dbWith({ prefs: { match_alerts: true }, notifyUserRpc: notifyRpc });

    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
      dedupKey: 'proactive-match:job-1:profile-1:snapshot-1',
    });

    expect(result.inApp).toBe(false);
    expect(result.email).toBe(false);
    expect(notifyRpc).toHaveBeenCalledTimes(1);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('does not send email when notification persistence fails', async () => {
    const notifyRpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'database unavailable' },
    });
    const db = dbWith({ prefs: { match_alerts: true }, notifyUserRpc: notifyRpc });

    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
      dedupKey: 'proactive-match:job-2:profile-1:snapshot-2',
    });

    expect(result.inApp).toBe(false);
    expect(result.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('uses port 587 when SMTP_PORT is empty', async () => {
    process.env.SMTP_PORT = '';
    transport.sendMail.mockResolvedValue({ messageId: 'mid' });
    const db = dbWith({ prefs: { match_alerts: true } });

    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });

    expect(result.email).toBe(true);
    expect(transport.options[0]?.port).toBe(587);
  });

  it('fails closed on partial SMTP authentication or unsafe transport values', async () => {
    process.env.SMTP_USER = 'smtp-user';
    process.env.SMTP_PASSWORD = '   ';
    const db = dbWith({ prefs: { match_alerts: true } });
    const authResult = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });
    expect(authResult.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
    expect(transport.options).toHaveLength(0);

    process.env.SMTP_USER = '';
    process.env.SMTP_PASSWORD = '';
    process.env.SMTP_FROM = 'noreply@example.org' + String.fromCharCode(13, 10) + 'Bcc: attacker@example.org';
    const senderResult = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });
    expect(senderResult.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
    expect(transport.options).toHaveLength(0);

    process.env.SMTP_FROM = 'noreply@example.org';
    process.env.SMTP_HOST = 'smtp example.org';
    const hostResult = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });
    expect(hostResult.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
    expect(transport.options).toHaveLength(0);
  });

  it('closes the SMTP transport after a failed send', async () => {
    transport.sendMail.mockRejectedValue(new Error('connection failed'));
    const db = dbWith({ prefs: { match_alerts: true } });

    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });

    expect(result.email).toBe(false);
    expect(transport.close).toHaveBeenCalledTimes(1);
  });

  it('skips email when no address is provided, but still writes in-app', async () => {
    const db = dbWith({ prefs: { match_alerts: true } });
    const result = await notifyUser(db, {
      userId: UID,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });
    expect(result.inApp).toBe(true);
    expect(result.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('does not send email when the preference is disabled', async () => {
    transport.sendMail.mockResolvedValue({ messageId: 'mid' });
    const db = dbWith({ prefs: { match_alerts: false } });
    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });
    expect(result.inApp).toBe(true);
    expect(result.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('does not send email when the account has never saved a preference row', async () => {
    transport.sendMail.mockResolvedValue({ messageId: 'mid' });
    const db = dbWith({ prefs: null });
    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'match_alert',
      title: 'Match',
      message: 'Found a match',
    });
    expect(result.inApp).toBe(true);
    expect(result.email).toBe(false);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });
});

describe('notifier — in-app delivery', () => {
  it('always writes the in-app row even when email is skipped', async () => {
    const notifyRpc = vi.fn().mockResolvedValue({ data: 'n1', error: null });
    const db = dbWith({ notifyUserRpc: notifyRpc, prefs: { match_alerts: false } });
    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      type: 'security',
      title: 'Alert',
      message: 'Suspicious activity',
    });
    expect(result.inApp).toBe(true);
    expect(notifyRpc).toHaveBeenCalledTimes(1);
    const args = notifyRpc.mock.calls[0][0];
    expect(args.p_user_id).toBe(UID);
    expect(args.p_type).toBe('security');
  });

  it('rejects unknown notification types without writing', async () => {
    const db = dbWith({});
    const result = await notifyUser(db, {
      userId: UID,
      email: EMAIL,
      // type is cast through as to simulate a bad input at the boundary
      type: 'unknown_type' as never,
      title: 'X',
      message: 'Y',
    });
    expect(result.inApp).toBe(false);
    expect(result.email).toBe(false);
  });
});

describe('notifier — preferences', () => {
  it('defaults every email category to disabled when no preference row exists', async () => {
    const db = dbWith({ prefs: null });
    const prefs = await getNotificationPreferences(db, UID);
    expect(prefs).toEqual({
      match_alerts: false,
      subscription_reminders: false,
      security_alerts: false,
      application_updates: false,
    });
  });
});
