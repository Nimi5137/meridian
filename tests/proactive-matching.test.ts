import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  hasMatchAlertOptIn,
  resolveProactiveMatchingFlags,
  shouldNotifyForProactiveMatch,
  summarizeProactiveAssessment,
} from '../src/lib/jobs/proactive-matching-policy';

describe('proactive matching assessment diagnostics', () => {
  it('distinguishes qualified, not-qualified, and needs-review outcomes', () => {
    const base = {
      extractionConfidence: 0.9,
      extractionComplete: true,
      requirementCount: 4,
      mandatoryStates: ['SATISFIED'],
    };
    expect(summarizeProactiveAssessment({ ...base, eligibility: 'QUALIFIED' })).toMatchObject({
      qualified: true, notQualified: false, needsReview: false,
    });
    expect(summarizeProactiveAssessment({ ...base, eligibility: 'NOT_QUALIFIED' })).toMatchObject({
      qualified: false, notQualified: true, needsReview: false,
    });
    expect(summarizeProactiveAssessment({ ...base, eligibility: 'NEEDS_REVIEW' })).toMatchObject({
      qualified: false, notQualified: false, needsReview: true,
    });
  });

  it('reports low confidence, missing requirements, and unresolved mandatory evidence', () => {
    expect(summarizeProactiveAssessment({
      eligibility: 'NEEDS_REVIEW',
      extractionConfidence: 0.65,
      extractionComplete: false,
      requirementCount: 0,
      mandatoryStates: ['UNKNOWN', 'UNASSESSED', 'NOT_SATISFIED'],
    })).toEqual({
      qualified: false,
      notQualified: false,
      needsReview: true,
      lowExtractionConfidence: true,
      incompleteExtraction: true,
      noExtractedRequirements: true,
      hasUnknownMandatory: true,
      hasUnassessedMandatory: true,
      hasUnsatisfiedMandatory: true,
    });
  });

  it('treats a non-finite extraction confidence as low confidence', () => {
    expect(summarizeProactiveAssessment({
      eligibility: 'NEEDS_REVIEW',
      extractionConfidence: Number.NaN,
      extractionComplete: false,
      requirementCount: 2,
      mandatoryStates: [],
    }).lowExtractionConfidence).toBe(true);
  });
});

describe('proactive matching launch controls', () => {
  it('is disabled by default and remains in dry-run mode', () => {
    expect(resolveProactiveMatchingFlags({})).toEqual({ enabled: false, dryRun: true });
  });

  it('requires an explicit enable flag and a separate live-mode flag', () => {
    expect(resolveProactiveMatchingFlags({ PROACTIVE_MATCHING_ENABLED: '1' })).toEqual({
      enabled: true,
      dryRun: true,
    });
    expect(resolveProactiveMatchingFlags({
      PROACTIVE_MATCHING_ENABLED: '1',
      PROACTIVE_MATCHING_DRY_RUN: '0',
    })).toEqual({ enabled: true, dryRun: false });
    expect(resolveProactiveMatchingFlags({
      PROACTIVE_MATCHING_ENABLED: 'true',
      PROACTIVE_MATCHING_DRY_RUN: '0',
    })).toEqual({ enabled: false, dryRun: false });
  });

  it('alerts only on complete, high-confidence qualified matches', () => {
    const qualified = {
      eligibility: 'QUALIFIED' as const,
      fitScore: 82,
      confidenceScore: 0.91,
      extractionComplete: true,
    };
    expect(shouldNotifyForProactiveMatch(qualified)).toBe(true);
    expect(shouldNotifyForProactiveMatch({ ...qualified, fitScore: 69 })).toBe(false);
    expect(shouldNotifyForProactiveMatch({ ...qualified, confidenceScore: 0.59 })).toBe(false);
    expect(shouldNotifyForProactiveMatch({ ...qualified, extractionComplete: false })).toBe(false);
    expect(shouldNotifyForProactiveMatch({ ...qualified, eligibility: 'NEEDS_REVIEW' })).toBe(false);
  });
});

describe('proactive match alert preferences', () => {
  it('requires an explicitly saved true preference for in-app or email alerts', () => {
    expect(hasMatchAlertOptIn({ match_alerts: true })).toBe(true);
    expect(hasMatchAlertOptIn({ match_alerts: false })).toBe(false);
    expect(hasMatchAlertOptIn({ match_alerts: null })).toBe(false);
    expect(hasMatchAlertOptIn(null)).toBe(false);
    expect(hasMatchAlertOptIn(undefined)).toBe(false);
  });

  it('resolves confirmed account email and applies the explicit preference in the worker', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/jobs/proactive-matching.ts'), 'utf8');
    expect(source).toContain('hasMatchAlertOptIn(preferenceResult.data)');
    expect(source).toContain('getConfirmedNotificationEmail(db, cursor.user_id)');
    expect(source).toContain('email: confirmedEmail');
  });
});

describe('scheduled worker integration', () => {
  const worker = readFileSync(join(process.cwd(), 'scripts/ingestion-worker.ts'), 'utf8');

  it('keeps proactive matching disabled by default and behind the dry-run/live double gate', () => {
    expect(worker).toContain('resolveProactiveMatchingFlags(process.env)');
    expect(worker).toContain('if (!flags.enabled) return');
    expect(worker).toContain('dryRun: flags.dryRun');
    expect(worker.match(/runProactiveMatchingIfEnabled\(db\)/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it('supports an explicit proactive-matching-only dry-run without ingestion or central re-evaluation', () => {
    const branch = worker.slice(
      worker.indexOf("if (process.env.PROACTIVE_MATCHING_ONLY === '1')"),
      worker.indexOf("const useMission12 = process.env.MISSION12_INGESTION === '1'"),
    );
    expect(branch).toContain('if (!flags.enabled || !flags.dryRun)');
    expect(branch).toContain('await runProactiveMatchingIfEnabled(db)');
    expect(branch).toContain('skipping ingestion and central job evaluation');
    expect(branch).not.toContain('runIngestion(db)');
    expect(branch).not.toContain('runMission12Ingestion(db');
    expect(branch).not.toContain('evaluateRecentlyDiscoveredJobs(db');
  });

  it('logs eligibility outcome breakdowns instead of calling every assessment a match', () => {
    expect(worker).toContain('${result.assessed} assessed');
    expect(worker).toContain('${result.notQualified} not qualified');
    expect(worker).toContain('${result.needsReview} needs review');
    expect(worker).toContain('${result.lowExtractionConfidence} low-confidence extraction');
    expect(worker).toContain('${result.assessmentsWithUnassessedMandatory} with unassessed mandatory extraction');
    expect(worker).not.toContain('${result.matched} matched');
  });
});

describe('proactive matching database contract', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261215230000_proactive_matching_cursors.sql'),
    'utf8',
  );

  it('keeps cursor state private and exposes claims only to service role', () => {
    expect(sql).toMatch(/create table if not exists public\.proactive_match_cursors/i);
    expect(sql).toMatch(/alter table public\.proactive_match_cursors enable row level security/i);
    expect(sql).toMatch(/revoke all on public\.proactive_match_cursors from public, anon, authenticated/i);
    expect(sql).toMatch(/grant select, insert, update, delete on public\.proactive_match_cursors to service_role/i);
    expect(sql).toMatch(/for update of c skip locked/i);
    expect(sql).toMatch(/lease_token=gen_random_uuid\(\)/i);
    expect(sql).toMatch(/coalesce\(np\.match_alerts,true\)=true/i);
    expect(sql).toMatch(/profile_field_sources pfs[\s\S]*?pfs.review_state='accepted'[\s\S]*?pfs.verification_level in \('user_confirmed','independently_verified'\)/i);
    expect(sql).toMatch(/ce.review_state='accepted'[\s\S]*?ce.verification_level in \('user_confirmed','independently_verified'\)/i);
  });

  it('uses a bounded, keyset-paginated query over verified active jobs', () => {
    expect(sql).toMatch(/create or replace function public\.get_proactive_matching_jobs/i);
    expect(sql).toMatch(/j\.active=true[\s\S]*?j\.status='ACTIVE_VERIFIED'[\s\S]*?j\.last_verified_at is not null[\s\S]*?j\.listing_snapshot_hash is not null/i);
    expect(sql).toMatch(/j\.discovered_at > p_since[\s\S]*?j\.discovered_at = p_since and j\.id > p_last_job_id/i);
    expect(sql).toMatch(/limit page_size/i);
    expect(sql).toMatch(/grant execute on function public\.get_proactive_matching_jobs[\s\S]*?to service_role/i);
  });

  it('fences cursor completion by lease token and expiry', () => {
    expect(sql).toMatch(/create or replace function public\.finish_proactive_match_user/i);
    expect(sql).toMatch(/where user_id=p_user_id[\s\S]*?and lease_token=p_lease_token[\s\S]*?and lease_expires_at > clock_timestamp\(\)/i);
    expect(sql).toMatch(/revoke all on function public\.finish_proactive_match_user[\s\S]*?from public, anon, authenticated/i);
  });
});

describe('server-owned personal match persistence', () => {
  const proactive = readFileSync(join(process.cwd(), 'src/lib/jobs/proactive-matching.ts'), 'utf8');
  const manual = readFileSync(join(process.cwd(), 'src/app/jobs/match-actions.ts'), 'utf8');
  const worker = readFileSync(join(process.cwd(), 'scripts/ingestion-worker.ts'), 'utf8');

  it('uses the service-role worker to persist proactive assessments with a server tag', () => {
    expect(worker).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(proactive).toContain("eligibility_origin: 'server'");
    expect(proactive).toContain('contentHash(job.description.replace(/<[^>]*>/g, \' \').trim())');
    expect(proactive).toContain('job_snapshot_hash: job.listing_snapshot_hash');
  });

  it('uses the server-only client for candidate-triggered match writes', () => {
    expect(manual).toContain('const serverDb = adminClient()');
    expect(manual).toContain("serverDb.from('job_matches').upsert");
    expect(manual).toContain("eligibility_origin: 'server'");
    expect(manual).toContain('listingSnapshotHash: job.data.listing_snapshot_hash');
    expect(manual).not.toContain("db.from('job_matches').upsert");
  });
});


describe('proactive matching operational diagnostics', () => {
  it('logs a safe failure stage without exposing user identifiers or database error details', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/jobs/proactive-matching.ts'), 'utf8');
    expect(source).toContain("let failureStage = 'load_candidate_profile_and_preferences'");
    expect(source).toContain("failureStage = 'read_central_job_intelligence'");
    expect(source).toContain("console.error(`Proactive matching failed during ${failureStage}; cursor will be retried.`)");
  });
});
