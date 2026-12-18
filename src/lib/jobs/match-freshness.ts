import { contentHash } from './enrichment';
import { parsePersistedEligibility } from './persisted-eligibility';

/**
 * Match results are point-in-time assessments. They are current only when:
 * - the candidate profile revision still matches;
 * - the write came through the trusted server-side matcher;
 * - the job is source-verified and its verification timestamp matches;
 * - the listing snapshot hash matches; and
 * - the full assessment is valid and references the current description hash.
 *
 * Unknown freshness is stale, never implicitly current.
 */
export interface MatchSnapshotFreshness {
  profile_updated_at?: string | null;
  eligibility_origin?: string | null;
  eligibility?: unknown;
  job_verified_at?: string | null;
  job_snapshot_hash?: string | null;
  jobs?:
    | {
        status?: string | null;
        description?: string | null;
        last_verified_at?: string | null;
        listing_snapshot_hash?: string | null;
      }
    | Array<{
        status?: string | null;
        description?: string | null;
        last_verified_at?: string | null;
        listing_snapshot_hash?: string | null;
      }>
    | null;
}

export function isMatchSnapshotFresh(
  match: MatchSnapshotFreshness,
  currentProfileUpdatedAt: string | null,
): boolean {
  if (
    !currentProfileUpdatedAt ||
    match.profile_updated_at !== currentProfileUpdatedAt ||
    match.eligibility_origin !== 'server'
  ) {
    return false;
  }

  const job = Array.isArray(match.jobs) ? match.jobs[0] : match.jobs;
  const currentSnapshotHash = job?.listing_snapshot_hash;
  const currentVerifiedAt = job?.last_verified_at;
  const description = job?.description;

  if (
    job?.status !== 'ACTIVE_VERIFIED' ||
    typeof currentSnapshotHash !== 'string' ||
    currentSnapshotHash.length === 0 ||
    match.job_snapshot_hash !== currentSnapshotHash ||
    typeof currentVerifiedAt !== 'string' ||
    currentVerifiedAt.length === 0 ||
    match.job_verified_at !== currentVerifiedAt ||
    typeof description !== 'string' ||
    description.length === 0
  ) {
    return false;
  }

  const currentDescriptionHash = contentHash(
    description.replace(/<[^>]*>/g, ' ').trim(),
  );

  return parsePersistedEligibility(match.eligibility, currentDescriptionHash) !== null;
}
