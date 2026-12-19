'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';

export interface ConfirmProfileFieldsState {
  status: 'idle' | 'confirmed' | 'conflict' | 'error';
  message: string;
}

export async function confirmCoreProfileFields(
  _previous: ConfirmProfileFieldsState,
  form: FormData,
): Promise<ConfirmProfileFieldsState> {
  const version = z.string().min(1).max(80).safeParse(String(form.get('version') || ''));
  if (!version.success) {
    return { status: 'error', message: 'Reload your profile before confirming these details.' };
  }

  const { db } = await requireUser();
  const { data, error } = await db.rpc('confirm_core_profile_fields', {
    p_expected: version.data,
  });

  if (error) {
    return { status: 'error', message: 'Could not confirm your profile details. Nothing was changed.' };
  }
  if (data === 'changed') {
    return {
      status: 'conflict',
      message: 'Your profile changed in another session. Reload it, review the latest values, and confirm again.',
    };
  }
  if (data !== 'confirmed') {
    return { status: 'error', message: 'Your profile could not be confirmed. Nothing was changed.' };
  }

  revalidatePath('/profile');
  revalidatePath('/opportunities');
  revalidatePath('/agent');
  revalidatePath('/dashboard');

  return {
    status: 'confirmed',
    message: 'Your populated profile details are now confirmed by you and can be used in matching. They are not independently verified.',
  };
}


export async function confirmStructuredProfileSections(
  _previous: ConfirmProfileFieldsState,
  form: FormData,
): Promise<ConfirmProfileFieldsState> {
  const version = z.string().min(1).max(80).safeParse(String(form.get('version') || ''));
  if (!version.success) {
    return { status: 'error', message: 'Reload your profile before confirming these sections.' };
  }

  const { db } = await requireUser();
  const { data, error } = await db.rpc('confirm_structured_profile_sections', {
    p_expected: version.data,
  });

  if (error) {
    return { status: 'error', message: 'Could not confirm your structured profile sections. Nothing was changed.' };
  }
  if (data === 'changed') {
    return {
      status: 'conflict',
      message: 'Your profile changed in another session. Reload it, review the latest sections, and confirm again.',
    };
  }
  if (data !== 'confirmed') {
    return { status: 'error', message: 'Your structured profile sections could not be confirmed. Nothing was changed.' };
  }

  revalidatePath('/profile');
  revalidatePath('/opportunities');
  revalidatePath('/agent');
  revalidatePath('/dashboard');

  return {
    status: 'confirmed',
    message: 'Your populated structured sections are now confirmed by you and can be used in matching. They are not independently verified.',
  };
}
