import { describe, expect, it } from 'vitest';
import { notificationPreferencesFromFormData } from '../src/lib/notifications/preferences-form';

describe('notification preference form parsing', () => {
  it('treats omitted checkboxes as disabled and accepts only the canonical checked value', () => {
    const form = new FormData();
    form.set('match_alerts', 'on');
    form.set('subscription_reminders', 'true');
    form.set('security_alerts', 'yes');
    form.append('match_alerts', 'off');

    expect(notificationPreferencesFromFormData(form)).toEqual({
      match_alerts: true,
      subscription_reminders: false,
      security_alerts: false,
      application_updates: false,
    });
  });

  it('disables every category when the form contains no checked boxes', () => {
    expect(notificationPreferencesFromFormData(new FormData())).toEqual({
      match_alerts: false,
      subscription_reminders: false,
      security_alerts: false,
      application_updates: false,
    });
  });
});
