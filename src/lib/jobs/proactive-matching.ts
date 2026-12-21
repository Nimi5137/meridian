import type { SupabaseClient } from '@supabase/supabase-js';
import { buildFeedProfileEvidence } from './feed-profile';
import { assessEligibility } from './eligibility';
import { readCentralJobIntelligence, toEligibilityRequirements } from './central-job-intelligence';
import { buildMatchResult, DETERMINISTIC_ONLY_ANALYSIS, matchResultSchema } from './match-result';
import { notifyUser, notificationTemplates } from '../notifications/notifier';
import { contentHash } from './enrichment';

type ClaimedCursor = {
  user_id: string;
  last_job_discovered_at: string | null;
  last_job_id: string | null;
  last_profile_updated_at: string | null;
  lease_token: string;
};

type ProactiveJob = {
  id: string;
  title: string;
  company: string;
  location: string;
  source: string;
  description: string;
  discovered_at: string;
  last_verified_at: string;
  listing_snapshot_hash: string;
};

export interface ProactiveMatchingOptions {
  /** Preview only: calculate matches but do not write matches, notify, or advance cursors. */
  dryRun?: boolean;
  limitUsers?: number;
  limitJobsPerUser?: number;
  minimumFitScore?: number;
  minimumConfidence?: number;
}

export interface ProactiveMatchingSummary {
  claimed: number;
  processedUsers: number;
  /** Number of valid candidate/job assessments completed (legacy matched alias retained). */
  assessed: number;
  matched: number;
  qualified: number;
  notQualified: number;
  needsReview: number;
  lowExtractionConfidence: number;
  incompleteExtraction: number;
  noExtractedRequirements: number;
  assessmentsWithUnknownMandatory: number;
  assessmentsWithUnassessedMandatory: number;
  assessmentsWithUnsatisfiedMandatory: number;
  notified: number;
  wouldNotify: number;
  skipped: number;
  failed: number;
  dryRun: boolean;
}

import {
  resolveProactiveMatchingFlags,
  shouldNotifyForProactiveMatch,
  hasMatchAlertOptIn,
  summarizeProactiveAssessment,
} from './proactive-matching-policy';
import { getConfirmedNotificationEmail } from './proactive-notification-email';
export { resolveProactiveMatchingFlags, shouldNotifyForProactiveMatch } from './proactive-matching-policy';
async function finishCursor(
  db: SupabaseClient,
  cursor: ClaimedCursor,
  args: {
    lastJobAt: string | null;
    lastJobId: string | null;
    profileUpdatedAt: string | null;
    success: boolean;
    advance: boolean;
  },
): Promise<void> {
  const { data, error } = await db.rpc('finish_proactive_match_user', {
    p_user_id: cursor.user_id,
    p_lease_token: cursor.lease_token,
    p_last_job_discovered_at: args.lastJobAt,
    p_last_job_id: args.lastJobId,
    p_profile_updated_at: args.profileUpdatedAt,
    p_success: args.success,
    p_advance_cursor: args.advance,
  });
  if (error || data !== true) throw new Error('Proactive matching lease could not be completed.');
}

/**
 * Durable, incremental per-user matching. Job requirements are shared central
 * intelligence; candidate comparison is deterministic and uses only confirmed
 * profile evidence. No candidate profile is sent to an AI provider.
 */
export async function runProactiveMatching(
  db: SupabaseClient,
  options: ProactiveMatchingOptions = {},
): Promise<ProactiveMatchingSummary> {
  const dryRun = options.dryRun ?? true;
  const limitUsers = Math.max(1, Math.min(options.limitUsers ?? 10, 20));
  const limitJobsPerUser = Math.max(1, Math.min(options.limitJobsPerUser ?? 100, 200));
  const minimumFitScore = options.minimumFitScore ?? 70;
  const minimumConfidence = options.minimumConfidence ?? 0.6;
  const summary: ProactiveMatchingSummary = {
    claimed: 0,
    processedUsers: 0,
    assessed: 0,
    matched: 0,
    qualified: 0,
    notQualified: 0,
    needsReview: 0,
    lowExtractionConfidence: 0,
    incompleteExtraction: 0,
    noExtractedRequirements: 0,
    assessmentsWithUnknownMandatory: 0,
    assessmentsWithUnassessedMandatory: 0,
    assessmentsWithUnsatisfiedMandatory: 0,
    notified: 0,
    wouldNotify: 0,
    skipped: 0,
    failed: 0,
    dryRun,
  };

  const { data: claimedData, error: claimError } = await db.rpc('claim_proactive_match_users', {
    p_limit: limitUsers,
    p_lease_seconds: 600,
  });
  if (claimError || !Array.isArray(claimedData)) {
    summary.failed += 1;
    return summary;
  }

  const claimed = claimedData as ClaimedCursor[];
  summary.claimed = claimed.length;

  for (const cursor of claimed) {
    let confirmedEmail: string | undefined;
    let emailLookupComplete = false;
    let failureStage = 'load_candidate_profile_and_preferences';
    try {
      const [profileResult, entriesResult, sourcesResult, preferenceResult] = await Promise.all([
        db.from('profiles')
          .select('full_name,headline,location,summary,skills,desired_roles,work_preferences,languages,licenses,certifications,work_authorization,employment_preferences,salary_expectations,career_goals,additional_qualifications,updated_at')
          .eq('user_id', cursor.user_id)
          .maybeSingle(),
        db.from('career_entries')
          .select('kind,title,organization,start_date,end_date,description,review_state,verification_level')
          .eq('user_id', cursor.user_id)
          .eq('review_state', 'accepted')
          .order('start_date', { ascending: false, nullsFirst: false })
          .limit(50),
        db.from('profile_field_sources')
          .select('field,review_state,verification_level')
          .eq('user_id', cursor.user_id),
        db.from('notification_preferences')
          .select('match_alerts')
          .eq('user_id', cursor.user_id)
          .maybeSingle(),
      ]);

      failureStage = 'validate_candidate_profile_and_preferences';
      if (profileResult.error || !profileResult.data || entriesResult.error || sourcesResult.error || preferenceResult.error) {
        throw new Error('Candidate profile or notification preference could not be loaded.');
      }
      if (preferenceResult.data && preferenceResult.data.match_alerts === false) {
        await finishCursor(db, cursor, {
          lastJobAt: null,
          lastJobId: null,
          profileUpdatedAt: null,
          success: true,
          advance: false,
        });
        summary.skipped += 1;
        summary.processedUsers += 1;
        continue;
      }

      const profile = profileResult.data as Record<string, unknown>;
      const profileUpdatedAt = String(profile.updated_at ?? '');
      if (!profileUpdatedAt) throw new Error('Candidate profile timestamp is missing.');

      const profileChanged = !cursor.last_profile_updated_at
        || cursor.last_profile_updated_at !== profileUpdatedAt;
      const scanStartedAt = new Date().toISOString();
      const since = profileChanged
        ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
        : String(cursor.last_job_discovered_at ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString());
      const lastJobId = profileChanged ? null : cursor.last_job_id;

      failureStage = 'load_recent_verified_jobs';
      const { data: jobData, error: jobsError } = await db.rpc('get_proactive_matching_jobs', {
        p_since: since,
        p_last_job_id: lastJobId,
        p_limit: limitJobsPerUser,
      });
      if (jobsError || !Array.isArray(jobData)) throw new Error('Recent verified jobs could not be loaded.');
      const jobs = jobData as ProactiveJob[];

      if (jobs.length === 0) {
        await finishCursor(db, cursor, {
          lastJobAt: scanStartedAt,
          lastJobId: null,
          profileUpdatedAt,
          success: true,
          advance: !dryRun,
        });
        summary.processedUsers += 1;
        continue;
      }

      failureStage = 'build_candidate_evidence';
      const { candidateProfile, candidateEvidence } = buildFeedProfileEvidence(
        profile,
        (sourcesResult.data ?? []) as Array<{ field: string; review_state?: unknown; verification_level?: unknown }>,
        (entriesResult.data ?? []) as Array<{
          kind: string;
          title: string;
          organization: string | null;
          start_date: string | null;
          end_date: string | null;
          description: string | null;
          review_state?: unknown;
          verification_level?: unknown;
        }>,
      );

      failureStage = 'read_central_job_intelligence';
      const descriptions = new Map(jobs.map((job) => [job.id, job.description ?? '']));
      const centralByJob = await readCentralJobIntelligence(
        db,
        jobs.map((job) => job.id),
        descriptions,
      );

      let lastJobAt = cursor.last_job_discovered_at;
      let lastJobIdProcessed = cursor.last_job_id;
      let centralPending = false;

      failureStage = 'assess_verified_jobs';
      for (const job of jobs) {
        const central = centralByJob.get(job.id);
        if (!central) {
          // Do not advance beyond a listing whose shared extraction is not
          // ready; the central worker can finish it before the next retry.
          centralPending = true;
          break;
        }

        const description = String(job.description ?? '').replace(/<[^>]*>/g, ' ');
        if (description.trim().length < 40) {
          summary.skipped += 1;
          lastJobAt = job.discovered_at;
          lastJobIdProcessed = job.id;
          continue;
        }

        const eligibility = assessEligibility({
          description,
          candidateEvidence,
          profile: candidateProfile,
          requirements: toEligibilityRequirements(central),
          centralExtractionConfidence: central.jobCoverageConfidence,
          job: {
            location: job.location,
            workplace_type: central.workplace_arrangement,
            employment_type: central.employment_type,
          },
        });

        const storedEligibility = {
          ...eligibility,
          scoringMethod: 'central_ai_personal_v1',
          centralJobEvaluation: {
            status: 'ready',
            requirementCount: central.requirements.length,
            confidence: central.jobCoverageConfidence,
            jobFamily: central.job_family,
            industryTags: central.industry_tags,
            seniority: central.seniority,
            workplaceArrangement: central.workplace_arrangement,
            employmentType: central.employment_type,
            skills: central.skills,
            listingSnapshotHash: job.listing_snapshot_hash,
            contentHash: contentHash(job.description.replace(/<[^>]*>/g, ' ').trim()),
          },
        };

        const analysis = buildMatchResult({
          description,
          analysis: DETERMINISTIC_ONLY_ANALYSIS,
          candidateEvidence,
          aiUsed: false,
        });
        const parsed = matchResultSchema.safeParse(analysis);
        if (!parsed.success) {
          summary.skipped += 1;
          lastJobAt = job.discovered_at;
          lastJobIdProcessed = job.id;
          continue;
        }

        if (!dryRun) {
          const { error } = await db.from('job_matches').upsert({
            user_id: cursor.user_id,
            job_id: job.id,
            analysis: parsed.data,
            eligibility: storedEligibility,
            eligibility_origin: 'server',
            provider: 'central-job-intelligence',
            model: 'deterministic-profile-match-v1',
            profile_updated_at: profileUpdatedAt,
            job_verified_at: job.last_verified_at,
            job_snapshot_hash: job.listing_snapshot_hash,
            created_at: new Date().toISOString(),
          }, { onConflict: 'user_id,job_id' });
          if (error) throw new Error('Deterministic job match could not be saved.');
        }

        const assessmentDiagnostics = summarizeProactiveAssessment({
          eligibility: eligibility.eligibility,
          extractionConfidence: central.jobCoverageConfidence,
          extractionComplete: eligibility.extractionComplete,
          requirementCount: central.requirements.length,
          mandatoryStates: eligibility.requirements
            .filter((requirement) => requirement.kind !== 'preferred')
            .map((requirement) => requirement.state),
        });
        summary.assessed += 1;
        summary.matched += 1;
        if (assessmentDiagnostics.qualified) summary.qualified += 1;
        if (assessmentDiagnostics.notQualified) summary.notQualified += 1;
        if (assessmentDiagnostics.needsReview) summary.needsReview += 1;
        if (assessmentDiagnostics.lowExtractionConfidence) summary.lowExtractionConfidence += 1;
        if (assessmentDiagnostics.incompleteExtraction) summary.incompleteExtraction += 1;
        if (assessmentDiagnostics.noExtractedRequirements) summary.noExtractedRequirements += 1;
        if (assessmentDiagnostics.hasUnknownMandatory) summary.assessmentsWithUnknownMandatory += 1;
        if (assessmentDiagnostics.hasUnassessedMandatory) summary.assessmentsWithUnassessedMandatory += 1;
        if (assessmentDiagnostics.hasUnsatisfiedMandatory) summary.assessmentsWithUnsatisfiedMandatory += 1;

        if (
          shouldNotifyForProactiveMatch(eligibility, minimumFitScore, minimumConfidence)
          && hasMatchAlertOptIn(preferenceResult.data)
        ) {
          if (!dryRun) {
            if (!emailLookupComplete) {
              emailLookupComplete = true;
              confirmedEmail = await getConfirmedNotificationEmail(db, cursor.user_id);
            }
            const template = notificationTemplates.matchAlert(job.title, job.company ?? '');
            const notification = await notifyUser(db, {
              userId: cursor.user_id,
              email: confirmedEmail,
              ...template,
              dedupKey: `proactive-match:${job.id}:${profileUpdatedAt}:${job.listing_snapshot_hash}`,
              respectPreferenceForInApp: true,
              useServiceRolePersistence: true,
            });
            if (notification.inApp) summary.notified += 1;
          } else {
            summary.wouldNotify += 1;
          }
        }

        lastJobAt = job.discovered_at;
        lastJobIdProcessed = job.id;
      }

      const advance = !dryRun && !centralPending;
      failureStage = 'finish_cursor';
      await finishCursor(db, cursor, {
        lastJobAt: advance ? lastJobAt : null,
        lastJobId: advance ? lastJobIdProcessed : null,
        profileUpdatedAt: advance ? profileUpdatedAt : null,
        success: !centralPending,
        advance,
      });
      summary.processedUsers += 1;
    } catch {
      console.error(`Proactive matching failed during ${failureStage}; cursor will be retried.`);
      try {
        await finishCursor(db, cursor, {
          lastJobAt: null,
          lastJobId: null,
          profileUpdatedAt: null,
          success: false,
          advance: false,
        });
      } catch {
        // Lease expiry is the final recovery path if completion also fails.
      }
      summary.failed += 1;
    }
  }

  return summary;
}
