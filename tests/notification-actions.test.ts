import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@/lib/auth', () => ({ requireUser: mocks.requireUser }));

import { markAllNotificationsRead, markNotificationRead } from '../src/app/notifications/actions';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const NOTIFICATION_ID = '22222222-2222-4222-8222-222222222222';

function dbWith(error: unknown = null) {
  const eq = vi.fn().mockReturnThis();
  const update = vi.fn().mockReturnValue({ eq });
  const db = { from: vi.fn(() => ({ update })) };
  mocks.requireUser.mockResolvedValue({ db, user: { id: USER_ID } });
  return { db, update, eq };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('notification read actions', () => {
  it('marks one notification read only for the authenticated owner', async () => {
    const mock = dbWith();
    const form = new FormData();
    form.set('notification_id', NOTIFICATION_ID);

    await expect(markNotificationRead(form)).rejects.toThrow('NEXT_REDIRECT:/notifications?updated=1');

    expect(mock.db.from).toHaveBeenCalledWith('notifications');
    expect(mock.update).toHaveBeenCalledWith({ read_flag: true });
    expect(mock.eq).toHaveBeenNthCalledWith(1, 'notif_id', NOTIFICATION_ID);
    expect(mock.eq).toHaveBeenNthCalledWith(2, 'user_id', USER_ID);
    expect(mock.eq).toHaveBeenNthCalledWith(3, 'read_flag', false);
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/notifications');
  });

  it('rejects malformed notification IDs before requesting the user session', async () => {
    const form = new FormData();
    form.set('notification_id', 'not-a-uuid');

    await expect(markNotificationRead(form)).rejects.toThrow('NEXT_REDIRECT:/notifications?error=invalid');
    expect(mocks.requireUser).not.toHaveBeenCalled();
  });

  it('marks all unread notifications only for the authenticated owner', async () => {
    const mock = dbWith();

    await expect(markAllNotificationsRead()).rejects.toThrow('NEXT_REDIRECT:/notifications?updated=all');

    expect(mock.db.from).toHaveBeenCalledWith('notifications');
    expect(mock.update).toHaveBeenCalledWith({ read_flag: true });
    expect(mock.eq).toHaveBeenNthCalledWith(1, 'user_id', USER_ID);
    expect(mock.eq).toHaveBeenNthCalledWith(2, 'read_flag', false);
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/notifications');
  });

  it('does not report success when the database update fails', async () => {
    const error = { message: 'database unavailable' };
    const query = { eq: vi.fn().mockReturnThis(), error };
    const update = vi.fn().mockReturnValue(query);
    const db = { from: vi.fn(() => ({ update })) };
    mocks.requireUser.mockResolvedValue({ db, user: { id: USER_ID } });
    const form = new FormData();
    form.set('notification_id', NOTIFICATION_ID);

    await expect(markNotificationRead(form)).rejects.toThrow('NEXT_REDIRECT:/notifications?error=update');
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
