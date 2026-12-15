/**
 * Meridian AI spend quotas and alerts.
 *
 * Server-only. Reads the database-managed spend policy and includes active
 * reservations as well as completed provider usage. The database is the
 * enforcement source of truth; this preflight is for UX and alerts.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { log } from '@/lib/logging';
import { notifyUser } from '@/lib/notifications/notifier';

/** Default policy seed; the active cap is returned by the database. */
export const DEFAULT_MONTHLY_CAP_USD = 15;

/** Default alert threshold ratio (warn at 80% of cap). */
export const DEFAULT_WARN_RATIO = 0.8;

/** Raised when the spend ledger cannot be read safely. AI generation must stop. */
export class AiQuotaUnavailableError extends Error {
  constructor() {
    super('AI usage accounting is unavailable. Generation is blocked until it recovers.');
    this.name = 'AiQuotaUnavailableError';
  }
}

export interface QuotaStatus {
  spentUsd: number;
  capUsd: number;
  ratio: number;
  /** Whether the user is at/over the cap. */
  exceeded: boolean;
  /** Whether the user is at/over the warn threshold. */
  warned: boolean;
}

/** Legacy environment parser retained for compatibility; it is not the enforced cap. */
export function resolveMonthlyCapUsd(env: Record<string, string | undefined> = process.env): number {
  const raw = env.AI_MONTHLY_SPEND_CAP_USD;
  if (raw == null || raw.trim() === '') return DEFAULT_MONTHLY_CAP_USD;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_MONTHLY_CAP_USD;
  return value;
}

/** Compute the current spend ratio and thresholds for a user this month. */
export async function getQuotaStatus(
  db: SupabaseClient,
  userId: string,
): Promise<QuotaStatus> {
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const { data, error } = await db.rpc('user_ai_quota_status', {
    p_user_id: userId,
    p_since: since,
  });
  if (error || !data || typeof data !== 'object') throw new AiQuotaUnavailableError();

  const row = data as Record<string, unknown>;
  const spent = Number(row.spent_usd);
  const cap = Number(row.cap_usd);
  if (!Number.isFinite(spent) || spent < 0 || !Number.isFinite(cap) || cap <= 0) {
    throw new AiQuotaUnavailableError();
  }
  const ratio = spent / cap;
  return { spentUsd: spent, capUsd: cap, ratio, exceeded: ratio >= 1, warned: ratio >= DEFAULT_WARN_RATIO };
}

let alertedKey = '';

/**
 * Check a user's AI spend and emit an alert when they cross the warn or cap
 * threshold. Alerts are deduplicated per user+month so a burst of calls does
 * not spam notifications. A ledger failure is propagated so generation fails closed.
 */
export async function checkAndAlertQuota(
  db: SupabaseClient,
  userId: string,
): Promise<QuotaStatus> {
  const status = await getQuotaStatus(db, userId);
  const month = `${new Date().getFullYear()}-${new Date().getMonth()}`;
  const key = `${userId}:${month}`;
  if (key === alertedKey) return status;
  alertedKey = key;

  if (status.exceeded) {
    await log.warn(db, 'ai.quota', 'AI spend cap exceeded', {
      userId,
      spentUsd: Number(status.spentUsd.toFixed(4)),
      capUsd: status.capUsd,
    });
    await notifyUser(db, {
      userId,
      type: 'system',
      title: 'AI usage cap reached',
      message: `Your monthly AI usage has reached its ${status.capUsd.toFixed(2)} USD cap. Additional AI features will be limited until next month.`,
    });
  } else if (status.warned) {
    await log.info(db, 'ai.quota', 'AI spend warning threshold', {
      userId,
      spentUsd: Number(status.spentUsd.toFixed(4)),
      capUsd: status.capUsd,
    });
    await notifyUser(db, {
      userId,
      type: 'system',
      title: 'AI usage approaching cap',
      message: `You have used ${Math.round(status.ratio * 100)}% of your monthly AI allowance (${status.spentUsd.toFixed(2)} / ${status.capUsd.toFixed(2)} USD).`,
    });
  }
  return status;
}
