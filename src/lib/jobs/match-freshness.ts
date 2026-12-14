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
  const currentSnapshotHash = job?.listing_snapshot_hash;
  if (
    typeof currentSnapshotHash !== 'string' ||
    currentSnapshotHash.length === 0 ||
    match.job_snapshot_hash !== currentSnapshotHash
  ) {
    return false;
  }

  // The hash catches changed listing content even when a source reuses its
  // verification timestamp. When a timestamp is unavailable, the hash alone
  // is the authoritative fallback.
  const currentJobVerifiedAt = job?.last_verified_at;
  return (
    typeof currentJobVerifiedAt !== 'string' ||
    currentJobVerifiedAt.length === 0 ||
    match.job_verified_at === currentJobVerifiedAt
  );
}
