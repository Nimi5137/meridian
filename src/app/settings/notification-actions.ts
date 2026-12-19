'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { setNotificationPreferences } from '@/lib/notifications/notifier';
import { notificationPreferencesFromFormData } from '@/lib/notifications/preferences-form';

/**
 * Save the signed-in user's complete notification preference set.
 * Unchecked checkboxes are deliberately persisted as false.
 */
export async function saveNotificationPreferences(formData: FormData) {
  const { db, user } = await requireUser();
  const preferences = notificationPreferencesFromFormData(formData);
  const saved = await setNotificationPreferences(db, user.id, preferences);

  if (!saved) {
    redirect('/settings?error=Could%20not%20save%20notification%20preferences');
  }

  revalidatePath('/settings');
  redirect('/settings?saved=notifications');
}
