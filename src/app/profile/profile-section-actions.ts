'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import {
  normalizeLanguages,
  normalizeLicenses,
  parseCountryList,
} from '@/lib/jobs/profile-model';

/**
 * Persists the structured sections of the comprehensive professional profile
 * (languages, licenses, certifications, work authorization, employment
 * preferences, salary expectations, career goals) through the version-guarded
 * `save_profile_sections` RPC. The client submits flat form fields; this
 * action assembles the structured JSONB sections and validates them before
 * they reach the database, so malformed client data is rejected here.
 */
export interface ProfileSectionsFormState {
  kind: 'idle' | 'saved' | 'error' | 'conflict';
  message: string;
  version?: string | null;
  current?: Record<string, unknown> | null;
}

const languagesSchema = z.array(
  z.object({
    language: z.string().min(1).max(80),
    level: z.string().min(1).max(8),
    verified: z.boolean().optional(),
  }),
).max(200);

const licenseSchema = z.object({
  name: z.string().min(1).max(200),
  expires_at: z.string().nullable().optional(),
  verified: z.boolean().optional(),
});

/** Parse a structured section from a flat, repeated form field. */
function parseRepeatedSection(
  form: FormData,
  field: string,
  schema: z.ZodTypeAny,
): unknown {
  const values = form.getAll(field);
  if (values.length === 0) return [];
  const parsed = z
    .array(schema)
    .max(200)
    .safeParse(
      values.map((raw) => {
        try {
          return JSON.parse(String(raw));
        } catch {
          return null;
        }
      }),
    );
  if (!parsed.success) return null;
  return parsed.data;
}

export async function saveProfileSections(
  previous: ProfileSectionsFormState,
  form: FormData,
): Promise<ProfileSectionsFormState> {
  const { db } = await requireUser();
  const fail = (message: string): ProfileSectionsFormState => ({
    ...previous,
    kind: previous.kind === 'conflict' ? 'conflict' : 'error',
    message,
  });

  // parseRepeatedSection returns a validated array (or [] for malformed
  // input); normalizeLanguages/Licenses below drop invalid items.
  const languages = parseRepeatedSection(form, 'languages', languagesSchema);
  const licenses = parseRepeatedSection(form, 'licenses', licenseSchema);
  const certifications = parseRepeatedSection(form, 'certifications', licenseSchema);
  if (languages === null || licenses === null || certifications === null) {
    return fail('One or more language, license or certification entries are invalid. Nothing was saved.');
  }

  const expected = String(form.get('version') || '');
  if (expected.length > 80) return fail('Invalid profile version. Please reload the page.');

  const authText = String(form.get('work_authorization_text') || '').slice(0, 400);
  const authCountries = parseCountryList(String(form.get('work_authorization_countries') || ''));
  const workAuthorization =
    authText.trim() || authCountries.length > 0
      ? { text: authText, countries: authCountries, verified: false }
      : null;

  const normalizedLanguages = normalizeLanguages(languages);
  const normalizedLicenses = normalizeLicenses(licenses);
  const normalizedCertifications = normalizeLicenses(certifications);
  const normalizedPreferences = {
    workplace_type: String(form.get('workplace_type') || '').slice(0, 200).trim(),
    employment_type: String(form.get('employment_type') || '').slice(0, 200).trim(),
    preferred_countries: parseCountryList(String(form.get('preferred_countries') || '')),
    relocation: form.get('relocation') === 'on',
  };

  if (previous.kind === 'conflict' && form.get('overwrite') !== 'yes') {
    return { ...previous, message: 'Review the differences and confirm before replacing the current profile.' };
  }

  const { data, error } = await db.rpc('save_profile_sections', {
    p_expected: expected || null,
    p_languages: normalizedLanguages,
    p_licenses: normalizedLicenses,
    p_certifications: normalizedCertifications,
    p_work_authorization: workAuthorization,
    p_employment_preferences: normalizedPreferences,
    p_salary_expectations: String(form.get('salary_expectations') || '').slice(0, 2000),
    p_career_goals: String(form.get('career_goals') || '').slice(0, 4000),
    p_additional_qualifications: String(form.get('additional_qualifications') || '').slice(0, 6000),
  });

  if (error || !data || typeof data !== 'object') {
    return fail('Could not save the profile sections. Your edits remain in the form.');
  }
  if ((data as { outcome?: string }).outcome === 'changed') {
    const current = data.profile ?? null;
    const version =
      typeof (data as { profile?: Record<string, unknown> }).profile?.updated_at === 'string'
        ? String((data as { profile?: Record<string, unknown> }).profile?.updated_at)
        : null;
    return {
      kind: 'conflict',
      message: 'Your profile changed while you were editing. Nothing was saved.',
      version,
      current,
    };
  }
  if ((data as { outcome?: string }).outcome !== 'saved' || typeof (data as { version?: unknown }).version !== 'string') {
    return fail('Could not save the profile sections. Your edits remain in the form.');
  }

  revalidatePath('/profile');
  revalidatePath('/opportunities');
  return { kind: 'saved', message: 'Your profile sections have been saved.', version: (data as { version: string }).version };
}
