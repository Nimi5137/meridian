'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';

export interface ApplyLanguageProposalState {
  status: 'idle' | 'saved' | 'error';
  message: string;
}

const proposalSchema = z.object({
  language: z.string().trim().min(1).max(80),
  level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
});

/**
 * Applies one explicitly accepted Career Agent language proposal.
 *
 * The database RPC re-checks the profile version, refuses to promote a
 * non-empty unreviewed language section, preserves the conversation source,
 * and updates both profile representations in one transaction.
 */
export async function applyLanguageProposal(
  _previous: ApplyLanguageProposalState,
  form: FormData,
): Promise<ApplyLanguageProposalState> {
  const parsed = proposalSchema.safeParse({
    language: String(form.get('language') || ''),
    level: String(form.get('level') || '').trim().toUpperCase(),
  });
  if (!parsed.success) {
    return { status: 'error', message: 'This profile suggestion is invalid. Please ask Meridian to prepare it again.' };
  }

  const { db } = await requireUser();
  const { data: row, error: loadError } = await db
    .from('profiles')
    .select('updated_at')
    .maybeSingle();

  if (loadError) {
    return { status: 'error', message: 'Could not load your latest profile. Nothing was changed.' };
  }

  const { data, error } = await db.rpc('accept_language_profile_proposal', {
    p_expected: row?.updated_at ?? null,
    p_language: parsed.data.language,
    p_level: parsed.data.level,
  });

  if (error || typeof data !== 'string') {
    return { status: 'error', message: 'Meridian could not save this suggestion. Your profile was not changed.' };
  }
  if (data === 'changed') {
    return {
      status: 'error',
      message: 'Your profile changed in another session. Nothing was overwritten; reload your profile and try again.',
    };
  }
  if (data === 'needs_review') {
    return {
      status: 'error',
      message: 'Review and confirm your existing language section on your profile page before accepting an additional language suggestion. This prevents unreviewed entries from being confirmed accidentally.',
    };
  }
  if (data === 'unchanged') {
    return {
      status: 'saved',
      message: 'Your profile already records ' + parsed.data.language + ' at that level or higher. No change was needed.',
    };
  }
  if (data !== 'saved') {
    return { status: 'error', message: 'The profile rejected this suggestion. Nothing was saved.' };
  }

  revalidatePath('/profile');
  revalidatePath('/agent');
  revalidatePath('/opportunities');
  revalidatePath('/dashboard');
  return {
    status: 'saved',
    message: 'Saved: ' + parsed.data.language + ' — ' + parsed.data.level + '. This is confirmed by you, not independently verified.',
  };
}
