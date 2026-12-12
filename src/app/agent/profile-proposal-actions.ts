'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { profileFromRaw } from '@/lib/jobs/profile-model';

export interface ApplyLanguageProposalState {
  status: 'idle' | 'saved' | 'error';
  message: string;
}

const proposalSchema = z.object({
  language: z.string().min(1).max(80),
  level: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
});

/**
 * Applies one explicitly confirmed language-level proposal. The action reloads
 * the latest profile and uses the existing version-guarded profile RPC, so it
 * cannot overwrite concurrent edits to other profile sections.
 */
export async function applyLanguageProposal(
  _previous: ApplyLanguageProposalState,
  form: FormData,
): Promise<ApplyLanguageProposalState> {
  const parsed = proposalSchema.safeParse({
    language: String(form.get('language') || '').trim(),
    level: String(form.get('level') || '').trim().toUpperCase(),
  });
  if (!parsed.success) {
    return { status: 'error', message: 'This profile suggestion is invalid. Please ask Meridian to prepare it again.' };
  }

  const { db } = await requireUser();
  const { data: row, error: loadError } = await db
    .from('profiles')
    .select('languages,licenses,certifications,work_authorization,employment_preferences,salary_expectations,career_goals,additional_qualifications,updated_at')
    .maybeSingle();

  if (loadError) {
    return { status: 'error', message: 'Could not load your latest profile. Nothing was changed.' };
  }

  const profile = profileFromRaw((row ?? null) as Record<string, unknown> | null);
  const existing = profile.languages.find(
    (item) => item.language.trim().toLowerCase() === parsed.data.language.toLowerCase(),
  );
  const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  if (existing && levels.indexOf(existing.level) >= levels.indexOf(parsed.data.level)) {
    return {
      status: 'saved',
      message: `Your profile already records ${existing.language} at ${existing.level} or higher. No change was needed.`,
    };
  }

  const languages = [
    ...profile.languages.filter(
      (item) => item.language.trim().toLowerCase() !== parsed.data.language.toLowerCase(),
    ),
    { language: parsed.data.language, level: parsed.data.level, verified: true },
  ];

  const { data, error } = await db.rpc('save_profile_sections', {
    p_expected: row?.updated_at ?? null,
    p_languages: languages,
    p_licenses: profile.licenses,
    p_certifications: profile.certifications,
    p_work_authorization: profile.work_authorization,
    p_employment_preferences: profile.employment_preferences,
    p_salary_expectations: profile.salary_expectations,
    p_career_goals: profile.career_goals,
    p_additional_qualifications: profile.additional_qualifications,
  });

  if (error || !data || typeof data !== 'object') {
    return { status: 'error', message: 'Meridian could not save this change. Your profile was not confirmed as updated.' };
  }
  const outcome = (data as { outcome?: string }).outcome;
  if (outcome === 'changed') {
    return {
      status: 'error',
      message: 'Your profile changed in another session. Nothing was overwritten; reload your profile and try again.',
    };
  }
  if (outcome !== 'saved') {
    return { status: 'error', message: 'The profile rejected this change. Nothing was saved.' };
  }

  revalidatePath('/profile');
  revalidatePath('/agent');
  revalidatePath('/opportunities');
  revalidatePath('/dashboard');
  return {
    status: 'saved',
    message: `Saved: ${parsed.data.language} — ${parsed.data.level} in your career profile.`,
  };
}
