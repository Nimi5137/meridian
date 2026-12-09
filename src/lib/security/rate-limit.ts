/**
 * Meridian rate limiting.
 *
 * Server-only. Two layers:
 *  - AI request quota: delegates to the existing `consume_ai_request()` RPC
 *    (the 10/hour AI rate window). When it returns false, the caller must
 *    respond with a 429.
 *  - Per-user cooldown for sensitive actions (approve/submit/extract): a
 *    simple in-memory sliding-window keyed by user+action, good enough for a
 *    single process and backed by the DB window for AI.
 *
 * The helpers return a structured result so callers can map to HTTP status
 * codes without re-parsing strings.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds to wait before retrying (0 when allowed). */
  retryAfterSeconds: number;
  /** Remaining requests in the window (best-effort). */
  remaining: number;
}

const ALLOWED: RateLimitResult = { allowed: true, retryAfterSeconds: 0, remaining: 10 };

/** Consume one AI request from the DB rate window. */
export async function consumeAiRequest(db: SupabaseClient): Promise<RateLimitResult> {
  const { data, error } = await db.rpc('consume_ai_request');
  if (error) return { allowed: false, retryAfterSeconds: 3600, remaining: 0 };
  return data === true ? ALLOWED : { allowed: false, retryAfterSeconds: 3600, remaining: 0 };
}

// ---- Per-user action cooldown (in-memory, single process) -------------------

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

/**
 * Apply a per-user sliding/fixed-window cooldown for an action.
 * @param windowMs duration of the window (default 60s)
 * @param max max allowed actions within the window (default 10)
 */
export function cooldown(userId: string, action: string, windowMs = 60_000, max = 10): RateLimitResult {
  if (!userId || !action) return { allowed: false, retryAfterSeconds: Math.ceil(windowMs / 1000), remaining: 0 };
  const key = `${userId}:${action}`;
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_BUCKETS) {
      // Bound memory: drop the oldest bucket when full.
      const oldest = buckets.keys().next();
      if (!oldest.done) buckets.delete(oldest.value);
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0, remaining: max - 1 };
  }
  bucket.count += 1;
  if (bucket.count > max) {
    return { allowed: false, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000), remaining: 0 };
  }
  return { allowed: true, retryAfterSeconds: 0, remaining: Math.max(0, max - bucket.count) };
}

/** Reset a user+action cooldown (e.g. after a successful action). */
export function resetCooldown(userId: string, action: string): void {
  buckets.delete(`${userId}:${action}`);
}

/** Test helper: clear all in-memory cooldowns. */
export function _resetAllCooldowns(): void {
  buckets.clear();
}
