'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';

const notificationIdSchema = z.string().uuid();

/**
 * Mark one notification as read. The user ID is always taken from the
 * authenticated session and included in the update filter; never trust a
 * submitted owner ID.
 */
export async function markNotificationRead(formData: FormData) {
  const parsed = notificationIdSchema.safeParse(formData.get('notification_id'));
  if (!parsed.success) redirect('/notifications?error=invalid');

  const { db, user } = await requireUser();
  const { error } = await db
    .from('notifications')
    .update({ read_flag: true })
    .eq('notif_id', parsed.data)
    .eq('user_id', user.id)
    .eq('read_flag', false);

  if (error) redirect('/notifications?error=update');

  revalidatePath('/notifications');
  redirect('/notifications?updated=1');
}

/** Mark every unread notification belonging to the signed-in user as read. */
export async function markAllNotificationsRead() {
  const { db, user } = await requireUser();
  const { error } = await db
    .from('notifications')
    .update({ read_flag: true })
    .eq('user_id', user.id)
    .eq('read_flag', false);

  if (error) redirect('/notifications?error=update');

  revalidatePath('/notifications');
  redirect('/notifications?updated=all');
}
