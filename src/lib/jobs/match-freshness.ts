/**
 * Persisted match results are point-in-time snapshots. They may only be
 * presented as current when both source versions still match what we just
 * loaded. Unknown freshness is stale, never implicitly current.
 */
export interface MatchSnapshotFreshness {
  profile_updated_at?: string | null;
  job_verified_at?: string | null;
  job_snapshot_hash?: string | null;
  jobs?:
    | { last_verified_at?: string | null; listing_snapshot_hash?: string | null }
    | Array<{ last_verified_at?: string | null; listing_snapshot_hash?: string | null }>
    | null;
}

export function isMatchSnapshotFresh(
  match: MatchSnapshotFreshness,
  currentProfileUpdatedAt: string | null,
): boolean {
  if (!currentProfileUpdatedAt || match.profile_updated_at !== currentProfileUpdatedAt) {
    return false;
  }

  const job = Array.isArray(match.jobs) ? match.jobs[0] : match.jobs;
  const currentJobVerifiedAt = job?.last_verified_at;
  if (typeof currentJobVerifiedAt === 'string' && currentJobVerifiedAt.length > 0) {
    return match.job_verified_at === currentJobVerifiedAt;
  }

  // Some valid sources do not provide a verification timestamp. In that case,
  // use the database-generated listing snapshot hash as the listing version. Missing hashes are
  // still unknown and must be re-analyzed.
  const currentSnapshotHash = job?.listing_snapshot_hash;
  return (
    typeof currentSnapshotHash === 'string' &&
    currentSnapshotHash.length > 0 &&
    match.job_snapshot_hash === currentSnapshotHash
  );
}
