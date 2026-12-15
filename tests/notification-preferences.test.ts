import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  notifyUser,
  notificationTemplates,
  setNotificationPreferences,
  type NotificationPreferences,
} from '../src/lib/notifications/notifier';

function makeDb(preferences: NotificationPreferences | null) {
  const maybeSingle = vi.fn().mockResolvedValue({ data: preferences, error: null });
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle,
    upsert,
  };
  const rpc = vi.fn().mockResolvedValue({ data: 'notification-id', error: null });
  const db = {
    from: vi.fn(() => query),
    rpc,
  };
  return { db: db as never, query, rpc, maybeSingle, upsert };
}

describe('preference-aware idempotent notifications', () => {
  it('suppresses proactive in-app match alerts when the user opted out', async () => {
    const mock = makeDb({
      match_alerts: false,
      subscription_reminders: true,
      security_alerts: true,
      application_updates: true,
    });
    const result = await notifyUser(mock.db, {
      userId: '11111111-1111-4111-8111-111111111111',
      ...notificationTemplates.matchAlert('Engineer', 'Example Co'),
      dedupKey: 'proactive-match:job:profile:snapshot',
      respectPreferenceForInApp: true,
    });
    expect(result).toEqual({ inApp: false, email: false });
    expect(mock.rpc).not.toHaveBeenCalled();
  });

  it('passes the deduplication key to the notification RPC for opted-in users', async () => {
    const mock = makeDb({
      match_alerts: true,
      subscription_reminders: true,
      security_alerts: true,
      application_updates: true,
    });
    const result = await notifyUser(mock.db, {
      userId: '11111111-1111-4111-8111-111111111111',
      ...notificationTemplates.matchAlert('Engineer', 'Example Co'),
      dedupKey: 'proactive-match:job:profile:snapshot',
      respectPreferenceForInApp: true,
    });
    expect(result.inApp).toBe(true);
    expect(mock.rpc).toHaveBeenCalledWith('notify_user', expect.objectContaining({
      p_dedup_key: 'proactive-match:job:profile:snapshot',
    }));
  });

  it('preserves all existing preference values during a partial update', async () => {
    const mock = makeDb({
      match_alerts: false,
      subscription_reminders: false,
      security_alerts: true,
      application_updates: false,
    });
    const saved = await setNotificationPreferences(mock.db, '11111111-1111-4111-8111-111111111111', {
      application_updates: true,
    });
    expect(saved).toBe(true);
    expect(mock.upsert).toHaveBeenCalledWith(expect.objectContaining({
      match_alerts: false,
      subscription_reminders: false,
      security_alerts: true,
      application_updates: true,
    }), { onConflict: 'user_id' });
  });
});
