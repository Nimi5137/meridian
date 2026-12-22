'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { adminClient } from '@/lib/supabase/admin';
import { buildCandidateEvidence } from '@/lib/jobs/match';
import { contentHash } from '@/lib/jobs/enrichment';
import { parsePersistedEligibility } from '@/lib/jobs/persisted-eligibility';
import {
  buildMatchResult,
  matchResultSchema,
  DETERMINISTIC_ONLY_ANALYSIS,
} from '@/lib/jobs/match-result';
import { assessEligibility } from '@/lib/jobs/eligibility';
import { profileFromRaw } from '@/lib/jobs/profile-model';
import {
  ensureCentralJobIntelligence,
  readCentralJobIntelligence,
  toEligibilityRequirements,
} from '@/lib/jobs/central-job-intelligence';
import { notifyUser, notificationTemplates } from '@/lib/notifications/notifier';
import { log } from '@/lib/logging';
import { applyProfileFieldProvenance, confirmedProfileFacts, isCandidateConfirmedStatus } from '@/lib/profile/provenance';

/**
 * Personal matching uses the shared, centrally evaluated job intelligence.
 * The AI provider sees the job once at job level; it never receives the
 * candidate profile in this action. This action only compares the saved
 * central requirements with the current user's own evidence using deterministic
 * qualification rules.
 */
export async function analyzeMatch(form: FormData) {
  const { db, user } = await requireUser();
  const id = z.string().uuid().safeParse(form.get('job_id'));
  if (!id.success) redirect('/jobs?error=Invalid%20job');
  const back = `/jobs/${id.data}`;

  const [job, profile, entries, fieldSources] = await Promise.all([
    db.from('jobs')
      .select('id,title,company,location,source,description,last_verified_at,listing_snapshot_hash')
      .eq('id', id.data)
      .eq('active', true)
      .maybeSingle(),
    db.from('profiles')
      .select('full_name,headline,location,summary,skills,desired_roles,work_preferences,languages,licenses,certifications,work_authorization,employment_preferences,salary_expectations,career_goals,additional_qualifications,updated_at')
      .eq('user_id', user.id)
      .maybeSingle(),
    db.from('career_entries')
      .select('kind,title,organization,start_date,start_date_precision,end_date,end_date_precision,description,review_state,verification_level')
      .eq('user_id', user.id)
      .order('start_date', { ascending: false, nullsFirst: false })
      .eq('review_state', 'accepted')
      .limit(51),
    db.from('profile_field_sources')
      .select('field,review_state,verification_level')
      .eq('user_id', user.id),
  ]);

  if (job.error || !job.data) redirect('/jobs?error=Job%20not%20available');
  if (profile.error || entries.error || fieldSources.error || !profile.data) {
    redirect(`${back}?error=Your%20profile%20or%20confirmation%20status%20could%20not%20be%20loaded`);
  }
  const confirmedProfileData = applyProfileFieldProvenance(
    profile.data as Record<string, unknown>,
    fieldSources.data ?? [],
  );
  const confirmedEntries = confirmedProfileFacts(entries.data ?? []);
  if (!String(confirmedProfileData.summary ?? '').trim() && !String(confirmedProfileData.skills ?? '').trim() && !confirmedEntries.length) {
    redirect(`${back}?error=Add%20your%20background%20or%20skills%20to%20your%20profile%20first`);
  }
  if ((entries.data?.length || 0) > 50 || JSON.stringify(entries.data).length > 20000) {
    redirect(`${back}?error=Career%20entries%20exceed%20the%20analysis%20size%20limit`);
  }

  // This is a shared job-level extraction. It receives no user profile data and
  // is cached by job id + description hash for reuse by every user.
  const serverDb = adminClient();
  const central = await ensureCentralJobIntelligence(serverDb, {
    id: job.data.id,
    title: job.data.title,
    company: job.data.company,
    location: job.data.location,
    source: job.data.source,
    description: job.data.description,
  });
  if (central.status !== 'ready') {
    const message = central.status === 'pending'
      ? 'Central%20AI%20job%20evaluation%20is%20running.%20Please%20retry%20shortly'
      : 'Central%20AI%20job%20evaluation%20is%20unavailable.%20Please%20retry%20later';
    redirect(`${back}?error=${message}`);
  }

  if (central.value.requirements.length === 0) {
    redirect(`${back}?error=No%20explicit%2C%20assessable%20requirements%20were%20found.%20No%20personal%20fit%20score%20was%20created`);
  }
  if (central.value.extraction_method === 'deterministic') {
    redirect(`${back}?error=Only%20a%20preliminary%20job%20extraction%20is%20available.%20Meridian%20withholds%20personal%20fit%20scores%20until%20the%20central%20evaluation%20meets%20the%20confidence%20threshold`);
  }

  const description = job.data.description.replace(/<[^>]*>/g, ' ');
  const candidateEvidence = buildCandidateEvidence({
    profile: {
      summary: String(confirmedProfileData.summary ?? ''),
      skills: String(confirmedProfileData.skills ?? ''),
    },
    careerEntries: confirmedEntries,
  });

  const candidateProfile = profileFromRaw({
    ...confirmedProfileData,
    experience: confirmedEntries
      .filter((entry) => entry.kind === 'experience')
      .map((entry) => ({
        kind: 'experience' as const,
        title: entry.title,
        organization: entry.organization,
        start_date: entry.start_date,
        start_date_precision: entry.start_date_precision,
        end_date: entry.end_date,
        end_date_precision: entry.end_date_precision,
        description: entry.description,
        verified: isCandidateConfirmedStatus(entry.review_state, entry.verification_level),
      })),
    education: confirmedEntries
      .filter((entry) => entry.kind === 'education')
      .map((entry) => ({
        kind: 'education' as const,
        title: entry.title,
        organization: entry.organization,
        start_date: entry.start_date,
        start_date_precision: entry.start_date_precision,
        end_date: entry.end_date,
        end_date_precision: entry.end_date_precision,
        description: entry.description,
        verified: isCandidateConfirmedStatus(entry.review_state, entry.verification_level),
      })),
  });
  candidateProfile.certifications = [
    ...candidateProfile.certifications,
    ...confirmedEntries
      .filter((entry) => entry.kind === 'certification')
      .map((entry) => ({
        name: entry.title,
        expires_at: null,
        verified: isCandidateConfirmedStatus(entry.review_state, entry.verification_level),
      })),
  ];

  const requirements = toEligibilityRequirements(central.value);
  const eligibility = {
    ...assessEligibility({
      description,
      candidateEvidence,
      profile: candidateProfile,
      requirements,
      centralExtractionConfidence: central.value.jobCoverageConfidence,
      job: { location: job.data.location, workplace_type: central.value.workplace_arrangement, employment_type: central.value.employment_type },
    }),
    scoringMethod: 'central_ai_personal_v1',
    centralJobEvaluation: {
      status: 'ready',
      requirementCount: central.value.requirements.length,
      confidence: central.value.jobCoverageConfidence,
      jobFamily: central.value.job_family,
      industryTags: central.value.industry_tags,
      seniority: central.value.seniority,
      workplaceArrangement: central.value.workplace_arrangement,
      employmentType: central.value.employment_type,
      skills: central.value.skills,
      provider: central.provider,
      model: central.model,
      contentHash: central.contentHash,
      listingSnapshotHash: job.data.listing_snapshot_hash,
    },
  };

  // Keep the legacy analysis document backwards-compatible. It is explicitly
  // deterministic; the authoritative requirement-by-requirement score is in
  // the eligibility object above.
  const result = buildMatchResult({
    description,
    analysis: DETERMINISTIC_ONLY_ANALYSIS,
    candidateEvidence,
    aiUsed: false,
  });
  const parsed = matchResultSchema.safeParse(result);
  if (!parsed.success) redirect(`${back}?error=Match%20analysis%20could%20not%20be%20validated`);

  // Persist personal assessments through the server-only client. Direct
  // authenticated writes are revoked so clients cannot forge fit scores.
  const { error } = await serverDb.from('job_matches').upsert(
    {
      user_id: user.id,
      job_id: id.data,
      analysis: parsed.data,
      eligibility,
      eligibility_origin: 'server',
      provider: 'central-job-intelligence',
      model: 'deterministic-profile-match-v1',
      profile_updated_at: profile.data.updated_at,
      job_verified_at: job.data.last_verified_at,
      job_snapshot_hash: job.data.listing_snapshot_hash,
      created_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,job_id' },
  );
  if (error) redirect(`${back}?error=Could%20not%20save%20analysis`);

  await log.info(db, 'activation.matching', 'personal_match_saved', {
    eligibility: eligibility.eligibility,
    fit_score: eligibility.fitScore,
    evidence_confidence: eligibility.confidenceScore,
    requirement_count: eligibility.requirements.length,
  });

  try {
    const tpl = notificationTemplates.matchAlert(job.data.title, job.data.company ?? '');
    await notifyUser(db, { userId: user.id, email: user.email ?? undefined, ...tpl });
  } catch {
    await log.warn(db, 'match.notification', 'Match alert notification failed', { job_id: id.data });
  }

  revalidatePath(back);
  revalidatePath('/opportunities');
  redirect(`${back}?analyzed=1`);
}


const matchFeedbackSchema = z.object({
  job_id: z.string().uuid(),
  feedback: z.enum(['accurate', 'inaccurate']),
  return_to: z.string().max(2048).optional(),
});

const OPPORTUNITY_RETURN_QUERY_KEYS = [
  'q', 'sort', 'category', 'page', 'role', 'seniority', 'workplace',
  'employment', 'skill', 'industry', 'location', 'min_fit', 'max_fit',
  'requirement_category', 'requirement', 'requirement_kind', 'company', 'source',
] as const;

/** Only permit a local /opportunities return path and known bounded filters. */
function opportunityReturnPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) return '/opportunities';
  try {
    const url = new URL(value, 'https://meridian.invalid');
    if (url.origin !== 'https://meridian.invalid' || url.pathname !== '/opportunities') {
      return '/opportunities';
    }
    const clean = new URL('https://meridian.invalid/opportunities');
    for (const key of OPPORTUNITY_RETURN_QUERY_KEYS) {
      const current = url.searchParams.get(key);
      if (current && current.length <= 2048) clean.searchParams.set(key, current);
    }
    return `${clean.pathname}${clean.search}`;
  } catch {
    return '/opportunities';
  }
}

function opportunityFeedbackRedirect(returnTo: string, key: 'feedback' | 'error', value: string): never {
  const url = new URL(returnTo, 'https://meridian.invalid');
  url.searchParams.set(key, value);
  redirect(`${url.pathname}${url.search}`);
}

/**
 * Record feedback only against the authenticated user's current, server-created
 * personal assessment. The action rechecks profile version, job snapshot,
 * source verification and current central-intelligence hash; stale scores
 * cannot be rated. Feedback details are deliberately content-free.
 */
export async function recordOpportunityFeedback(form: FormData) {
  const { db, user } = await requireUser();
  const parsed = matchFeedbackSchema.safeParse({
    job_id: form.get('job_id'),
    feedback: form.get('feedback'),
    return_to: form.get('return_to'),
  });
  const returnTo = opportunityReturnPath(form.get('return_to'));
  if (!parsed.success) {
    opportunityFeedbackRedirect(returnTo, 'error', 'Invalid%20match%20feedback');
  }

  const [matchResult, profileResult, jobResult] = await Promise.all([
    db.from('job_matches')
      .select('eligibility,eligibility_origin,profile_updated_at,job_verified_at,job_snapshot_hash')
      .eq('user_id', user.id)
      .eq('job_id', parsed.data.job_id)
      .maybeSingle(),
    db.from('profiles')
      .select('updated_at')
      .eq('user_id', user.id)
      .maybeSingle(),
    db.from('jobs')
      .select('id,description,active,last_verified_at,listing_snapshot_hash')
      .eq('id', parsed.data.job_id)
      .eq('active', true)
      .maybeSingle(),
  ]);

  if (
    matchResult.error || profileResult.error || jobResult.error ||
    !matchResult.data || !profileResult.data || !jobResult.data ||
    typeof jobResult.data.description !== 'string'
  ) {
    opportunityFeedbackRedirect(returnTo, 'error', 'This%20assessment%20is%20not%20available.%20Re-run%20the%20match%20before%20rating%20it');
  }

  const match = matchResult.data as Record<string, unknown>;
  const job = jobResult.data;
  const profile = profileResult.data;
  const currentDescription = job.description.replace(/<[^>]*>/g, ' ').trim();
  const expectedContentHash = contentHash(currentDescription);

  if (
    match.eligibility_origin !== 'server' ||
    match.profile_updated_at !== profile.updated_at ||
    match.job_verified_at !== job.last_verified_at ||
    match.job_snapshot_hash !== job.listing_snapshot_hash
  ) {
    opportunityFeedbackRedirect(returnTo, 'error', 'This%20assessment%20is%20out%20of%20date.%20Re-run%20the%20match%20before%20rating%20it');
  }

  const eligibility = parsePersistedEligibility(match.eligibility, expectedContentHash);
  if (!eligibility) {
    opportunityFeedbackRedirect(returnTo, 'error', 'This%20assessment%20is%20no%20longer%20valid.%20Re-run%20the%20match%20before%20rating%20it');
  }

  // Read only: verify that the centrally evaluated job record still matches
  // the current source description. This does not trigger an AI evaluation.
  const central = await readCentralJobIntelligence(
    adminClient(),
    [job.id],
    new Map([[job.id, job.description]]),
  );
  if (!central.has(job.id)) {
    opportunityFeedbackRedirect(returnTo, 'error', 'The%20job%20evaluation%20changed.%20Re-run%20the%20match%20before%20rating%20it');
  }

  await log.info(db, 'activation.matching', 'personal_match_feedback', {
    feedback: parsed.data.feedback,
    eligibility: eligibility.eligibility,
    fit_score: eligibility.fitScore,
    evidence_confidence: eligibility.confidenceScore,
    requirement_count: eligibility.requirements.length,
  });

  revalidatePath('/opportunities');
  revalidatePath(`/jobs/${parsed.data.job_id}`);
  opportunityFeedbackRedirect(returnTo, 'feedback', 'recorded');
}
