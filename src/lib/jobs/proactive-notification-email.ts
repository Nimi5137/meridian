import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Resolve an email address from Supabase Auth only when the address has been
 * confirmed. Proactive background jobs must never infer a delivery address
 * from user-entered profile fields.
 *
 * A directory/API failure is non-fatal: in-app notification delivery can
 * continue, but email is omitted.
 */
export async function getConfirmedNotificationEmail(
  db: SupabaseClient,
  userId: string,
): Promise<string | undefined> {
  try {
    const { data, error } = await db.auth.admin.getUserById(userId);
    if (error || !data.user?.email || !data.user.email_confirmed_at) return undefined;

    const email = data.user.email.trim();
    if (!email || email.length > 254 || /[\\r\\n\\s]/.test(email)) return undefined;
    return email;
  } catch {
    return undefined;
  }
}
