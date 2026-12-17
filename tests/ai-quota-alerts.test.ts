import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  logWarn: vi.fn(),
  logInfo: vi.fn(),
  notifyUser: vi.fn(),
}));

vi.mock('@/lib/logging', () => ({
  log: { warn: mocks.logWarn, info: mocks.logInfo },
}));
vi.mock('@/lib/notifications/notifier', () => ({
  notifyUser: mocks.notifyUser,
}));

import { checkAndAlertQuota } from '../src/lib/ai/quota';

type SpendRow = { spent_usd: number; cap_usd: number };

function dbWithStatuses(...statuses: SpendRow[]) {
  const remaining = [...statuses];
  const rpc = vi.fn(async () => ({
    data: remaining.shift() ?? { spent_usd: 0, cap_usd: 100 },
    error: null,
  }));
  return { rpc } as unknown as SupabaseClient;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.logWarn.mockResolvedValue(undefined);
  mocks.logInfo.mockResolvedValue(undefined);
  mocks.notifyUser.mockResolvedValue({ inApp: true, email: false });
});

describe('AI quota threshold alerts', () => {
  it('does not consume the alert key before the warning threshold is reached', async () => {
    const db = dbWithStatuses(
      { spent_usd: 60, cap_usd: 100 },
      { spent_usd: 85, cap_usd: 100 },
    );
    await checkAndAlertQuota(db, 'quota-below-then-warning-user');
    await checkAndAlertQuota(db, 'quota-below-then-warning-user');

    expect(mocks.notifyUser).toHaveBeenCalledOnce();
    expect(mocks.notifyUser).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ title: 'AI usage approaching cap', dedupKey: expect.stringMatching(/^ai-quota:\\d{4}-\\d{1,2}:warning$/) }),
    );
  });

  it('deduplicates independently for each user even when requests are interleaved', async () => {
    const db = dbWithStatuses(
      { spent_usd: 85, cap_usd: 100 },
      { spent_usd: 90, cap_usd: 100 },
      { spent_usd: 95, cap_usd: 100 },
    );
    await checkAndAlertQuota(db, 'quota-interleaved-user-a');
    await checkAndAlertQuota(db, 'quota-interleaved-user-b');
    await checkAndAlertQuota(db, 'quota-interleaved-user-a');

    expect(mocks.notifyUser).toHaveBeenCalledTimes(2);
    expect(mocks.notifyUser.mock.calls.map((call) => call[1].userId)).toEqual([
      'quota-interleaved-user-a',
      'quota-interleaved-user-b',
    ]);
  });

  it('sends one warning and one separate cap alert, without repeating either', async () => {
    const db = dbWithStatuses(
      { spent_usd: 85, cap_usd: 100 },
      { spent_usd: 101, cap_usd: 100 },
      { spent_usd: 110, cap_usd: 100 },
    );
    await checkAndAlertQuota(db, 'quota-warning-to-cap-user');
    await checkAndAlertQuota(db, 'quota-warning-to-cap-user');
    await checkAndAlertQuota(db, 'quota-warning-to-cap-user');

    expect(mocks.notifyUser).toHaveBeenCalledTimes(2);
    expect(mocks.notifyUser.mock.calls.map((call) => call[1].title)).toEqual([
      'AI usage approaching cap',
      'AI usage cap reached',
    ]);
  });

  it('retries an alert after notification delivery reports failure', async () => {
    const db = dbWithStatuses(
      { spent_usd: 85, cap_usd: 100 },
      { spent_usd: 86, cap_usd: 100 },
    );
    mocks.notifyUser.mockResolvedValueOnce({ inApp: false, email: false })
      .mockResolvedValueOnce({ inApp: true, email: false });

    await checkAndAlertQuota(db, 'quota-notifier-retry-user');
    await checkAndAlertQuota(db, 'quota-notifier-retry-user');

    expect(mocks.notifyUser).toHaveBeenCalledTimes(2);
  });
});
