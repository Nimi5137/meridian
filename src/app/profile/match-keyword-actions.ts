'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { adminClient } from '@/lib/supabase/admin';
import { runAiStructuredTask, AiSpendCapError } from '@/lib/ai/task-runner';
import { wrapAsData } from '@/lib/security/prompt-injection';
import {
  PROFILE_MATCH_KEYWORD_SYSTEM_PROMPT,
  profileMatchKeywordExtractionSchema,
  validateProfileMatchKeywordProposals,
  type ProfileKeywordSource,
} from '@/lib/profile/match-keywords';
import { isCandidateConfirmedStatus } from '@/lib/profile/provenance';

const epoch = new Date(0).toISOString();
const idSchema = z.string().uuid();

type ProfileFieldStatus = {
  field: string;
  review_state?: unknown;
  verification_level?: unknown;
  recorded_at?: string | null;
};

type CareerEntry = {
  id: string;
  kind: string;
  title: string;
  description: string | null;
  updated_at: string;
  review_state: string;
  verification_level: string;
};

const keywordFields = [
  'headline',
  'summary',
  'skills',
  'desired_roles',
  'additional_qualifications',
  'career_goals',
] as const;

/**
 * Generate candidate keyword suggestions from already reviewed profile facts.
 * This is deliberately user-initiated: it sends a bounded selection of confirmed
 * career text, without the separate name/contact/location fields or CV files.
 * Free-text descriptions may themselves contain personal details and are
 * disclosed as such in the confirmation shown before submission.
 * Every returned keyword remains pending until the candidate accepts it.
 */
export async function generateProfileMatchKeywords(form: FormData): Promise<never> {
  const { db, user } = await requireUser();
  if (form.get('ai_processing_consent') !== 'yes') {
    redirect('/profile?keyword_status=consent_required');
  }

  const [
    profileResult,
    sourceResult,
    entryResult,
  ] = await Promise.all([
    db.from('profiles')
      .select('updated_at,headline,summary,skills,desired_roles,additional_qualifications,career_goals')
      .eq('user_id', user.id)
      .maybeSingle(),
    db.from('profile_field_sources')
      .select('field,review_state,verification_level,recorded_at')
      .eq('user_id', user.id),
    db.from('career_entries')
      .select('id,kind,title,description,updated_at,review_state,verification_level')
      .eq('user_id', user.id)
      .order('updated_at', { ascending: false })
      .limit(50),
  ]);

  if (profileResult.error || !profileResult.data || sourceResult.error || entryResult.error) {
    redirect('/profile?keyword_status=source_unavailable');
  }

  const profile = profileResult.data as Record<string, unknown> & { updated_at: string };
  const sources = (sourceResult.data ?? []) as ProfileFieldStatus[];
  const sourceByField = new Map(sources.map((source) => [source.field, source]));
  const careerEntries = (entryResult.data ?? []) as CareerEntry[];

  const careerEntriesUpdatedAt = careerEntries[0]?.updated_at ?? epoch;
  const provenanceRecordedAt = sources
    .map((source) => source.recorded_at)
    .filter((value): value is string => typeof value === 'string')
    .sort()
    .at(-1) ?? epoch;

  // One AI generation per exact profile/career/provenance revision. When
  // source facts change, the new revision naturally allows a new suggestion set.
  const existing = await db.from('profile_match_keywords')
    .select('id')
    .eq('user_id', user.id)
    .eq('profile_updated_at', profile.updated_at)
    .eq('career_entries_updated_at', careerEntriesUpdatedAt)
    .eq('provenance_recorded_at', provenanceRecordedAt)
    .limit(1)
    .maybeSingle();

  if (existing.error) {
    redirect('/profile?keyword_status=source_unavailable');
  }
  if (existing.data) {
    redirect('/profile?keyword_status=already_generated');
  }

  const confirmedFields = keywordFields
    .filter((field) => {
      const status = sourceByField.get(field);
      return isCandidateConfirmedStatus(status?.review_state, status?.verification_level);
    })
    .map((field) => ({
      source_ref: `profile.${field}`,
      source_kind: 'profile_field' as const,
      kind: field,
      text: String(profile[field] ?? '').trim(),
    }))
    .filter((source) => source.text.length >= 12);

  const confirmedEntries = careerEntries.filter((entry) =>
    isCandidateConfirmedStatus(entry.review_state, entry.verification_level),
  );

  const careerSources: ProfileKeywordSource[] = [];
  for (const entry of confirmedEntries) {
    const title = entry.title.trim();
    if (title) {
      careerSources.push({
        source_ref: `career_entry:${entry.id}:title`,
        source_kind: 'career_entry',
        kind: 'title',
        text: title,
      });
    }
    const description = String(entry.description ?? '').trim();
    if (description.length >= 12) {
      careerSources.push({
        source_ref: `career_entry:${entry.id}:description`,
        source_kind: 'career_entry',
        kind: 'description',
        text: description.slice(0, 2_000),
      });
    }
  }

  // Keep the prompt bounded. It excludes names, email, phone, street address,
  // employer names, full CV files, and any unconfirmed profile/career facts.
  const sourcesForAi: ProfileKeywordSource[] = [];
  let remaining = 16_000;
  for (const source of [...confirmedFields, ...careerSources]) {
    if (remaining < 40) break;
    const text = source.text.slice(0, remaining);
    if (text.length < 12) continue;
    sourcesForAi.push({ ...source, text });
    remaining -= text.length;
  }

  if (sourcesForAi.length === 0) {
    redirect('/profile?keyword_status=no_confirmed_facts');
  }

  let outcome;
  try {
    outcome = await runAiStructuredTask(
      db,
      user.id,
      'matching',
      {
        system: PROFILE_MATCH_KEYWORD_SYSTEM_PROMPT,
        prompt: [
          'Create an evidence-linked keyword profile for matching jobs.',
          'Only use the supplied fragments. The source_ref is a stable identifier and must be copied exactly.',
          wrapAsData('Confirmed candidate profile fragments', JSON.stringify(sourcesForAi)),
        ].join('\n\n'),
        maxTokens: 1_800,
        maxAttempts: 1,
        retryBaseMs: 1_000,
      },
      profileMatchKeywordExtractionSchema,
    );
  } catch (error) {
    if (error instanceof AiSpendCapError) {
      redirect('/profile?keyword_status=ai_spend_cap');
    }
    if ((error as { name?: string } | null)?.name === 'AiAccessError') {
      redirect('/billing?error=An%20active%20subscription%20is%20required%20for%20AI%20matching%20keywords');
    }
    redirect('/profile?keyword_status=ai_unavailable');
  }

  const validated = validateProfileMatchKeywordProposals(outcome.value, sourcesForAi);
  if (validated.length === 0) {
    redirect('/profile?keyword_status=no_grounded_suggestions');
  }

  const rows = validated.map((keyword) => ({
    user_id: user.id,
    keyword: keyword.keyword,
    keyword_key: keyword.keyword_key,
    category: keyword.category,
    source_ref: keyword.source_ref,
    evidence_quote: keyword.evidence_quote,
    confidence: keyword.confidence,
    provider: outcome.provider,
    model: outcome.model,
    profile_updated_at: profile.updated_at,
    career_entries_updated_at: careerEntriesUpdatedAt,
    provenance_recorded_at: provenanceRecordedAt,
    review_state: 'pending',
  }));

  const { error: saveError } = await adminClient()
    .from('profile_match_keywords')
    .insert(rows);

  if (saveError) {
    redirect('/profile?keyword_status=save_failed');
  }

  revalidatePath('/profile');
  revalidatePath('/opportunities');
  redirect('/profile?keyword_status=generated');
}

export async function reviewProfileMatchKeyword(form: FormData): Promise<never> {
  const id = idSchema.safeParse(String(form.get('keyword_id') ?? ''));
  const decision = form.get('decision');
  if (!id.success || (decision !== 'accept' && decision !== 'reject')) {
    redirect('/profile?keyword_status=invalid_review');
  }

  const { db } = await requireUser();
  const { data, error } = await db.rpc('review_profile_match_keyword', {
    p_keyword_id: id.data,
    p_accept: decision === 'accept',
  });

  if (error || data === 'not_found' || data === 'invalid') {
    redirect('/profile?keyword_status=review_failed');
  }
  if (data === 'stale') {
    redirect('/profile?keyword_status=stale');
  }
  if (data !== 'reviewed') {
    redirect('/profile?keyword_status=review_failed');
  }

  revalidatePath('/profile');
  revalidatePath('/opportunities');
  redirect('/profile?keyword_status=reviewed');
}
