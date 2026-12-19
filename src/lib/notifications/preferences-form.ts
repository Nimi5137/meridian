import type { NotificationPreferences } from './notifier';

/**
 * Convert an HTML checkbox form into a complete preference object.
 * Only one canonical checked value ("on") enables a preference; missing,
 * repeated, or unexpected values are treated as disabled.
 */
export function notificationPreferencesFromFormData(
  formData: Pick<FormData, 'getAll'>,
): NotificationPreferences {
  const isChecked = (name: keyof NotificationPreferences) => {
    const values = formData.getAll(name);
    return values.length === 1 && values[0] === 'on';
  };

  return {
    match_alerts: isChecked('match_alerts'),
    subscription_reminders: isChecked('subscription_reminders'),
    security_alerts: isChecked('security_alerts'),
    application_updates: isChecked('application_updates'),
  };
}
