import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import type { SupabaseClient } from '@supabase/supabase-js';
import { getConfirmedNotificationEmail } from '../src/lib/jobs/proactive-notification-email';

function dbWithLookup(
  response: { data?: { user?: { email?: string | null; email_confirmed_at?: string | null } | null }; error?: unknown },
) {
  const getUserById = vi.fn().mockResolvedValue({
    data: response.data ?? { user: null },
    error: response.error ?? null,
  });
  const db = {
    auth: { admin: { getUserById } },
  } as unknown as SupabaseClient;
  return { db, getUserById };
}

describe('confirmed proactive notification email', () => {
  it('uses the confirmed Supabase Auth email address', async () => {
    const { db, getUserById } = dbWithLookup({
      data: {
        user: {
          email: 'candidate@example.org',
          email_confirmed_at: '2026-12-01T10:00:00.000Z',
        },
      },
    });

    await expect(getConfirmedNotificationEmail(db, 'user-1')).resolves.toBe('candidate@example.org');
    expect(getUserById).toHaveBeenCalledWith('user-1');
  });

  it('does not send to missing or unconfirmed addresses', async () => {
    const missing = dbWithLookup({ data: { user: { email: null, email_confirmed_at: null } } });
    const unconfirmed = dbWithLookup({ data: { user: { email: 'candidate@example.org', email_confirmed_at: null } } });

    await expect(getConfirmedNotificationEmail(missing.db, 'user-1')).resolves.toBeUndefined();
    await expect(getConfirmedNotificationEmail(unconfirmed.db, 'user-1')).resolves.toBeUndefined();
  });

  it('fails closed on a malformed account email', async () => {
    const { db } = dbWithLookup({
      data: {
        user: {
          email: 'candidate@example.org' + String.fromCharCode(13, 10) + 'Bcc: other@example.org',
          email_confirmed_at: '2026-12-01T10:00:00.000Z',
        },
      },
    });

    await expect(getConfirmedNotificationEmail(db, 'user-1')).resolves.toBeUndefined();
  });

  it('fails closed when the Auth user lookup returns an error or throws', async () => {
    const failed = dbWithLookup({ error: new Error('Auth unavailable') });
    const throwingDb = {
      auth: { admin: { getUserById: vi.fn().mockRejectedValue(new Error('network unavailable')) } },
    } as unknown as SupabaseClient;

    await expect(getConfirmedNotificationEmail(failed.db, 'user-1')).resolves.toBeUndefined();
    await expect(getConfirmedNotificationEmail(throwingDb, 'user-1')).resolves.toBeUndefined();
  });
});
