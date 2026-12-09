/**
 * Meridian structured logging.
 *
 * Server-only. Emits structured, PII-safe log events to the `app_logs` table.
 * Callers must NOT pass raw PII (emails, names, document contents) in the
 * detail object; the RPC sanitizer drops PII-like keys. This module is a thin,
 * typed wrapper so log calls are consistent and never reach the client.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Detail values are strings/numbers; PII-like keys are stripped server-side. */
export type LogDetail = Record<string, string | number | boolean | null>;

/**
 * Emit a structured log event. Best-effort: never throws into the caller's
 * flow, so logging cannot break the operation it describes.
 */
export async function logEvent(
  db: SupabaseClient | null,
  level: LogLevel,
  module: string,
  event: string,
  detail: LogDetail = {},
): Promise<void> {
  if (!db) return;
  try {
    await db.rpc('log_event', {
      p_level: level,
      p_module: module.slice(0, 60),
      p_event: event.slice(0, 120),
      p_detail: detail,
    });
  } catch {
    // Logging is best-effort; swallow to avoid breaking the flow.
  }
}

export const log = {
  info: (db: SupabaseClient | null, module: string, event: string, detail: LogDetail = {}) =>
    logEvent(db, 'info', module, event, detail),
  warn: (db: SupabaseClient | null, module: string, event: string, detail: LogDetail = {}) =>
    logEvent(db, 'warn', module, event, detail),
  error: (db: SupabaseClient | null, module: string, event: string, detail: LogDetail = {}) =>
    logEvent(db, 'error', module, event, detail),
  debug: (db: SupabaseClient | null, module: string, event: string, detail: LogDetail = {}) =>
    logEvent(db, 'debug', module, event, detail),
};
