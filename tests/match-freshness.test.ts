import { describe, expect, it } from 'vitest';
import { isMatchSnapshotFresh } from '../src/lib/jobs/match-freshness';

const PROFILE_VERSION = '2026-12-14T10:00:00.000Z';
const JOB_VERSION = '2026-12-14T09:00:00.000Z';

describe('saved match snapshot freshness', () => {
  it('accepts a snapshot only when both source versions still match', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      job_snapshot_hash: 'snapshot:v1',
      jobs: { last_verified_at: JOB_VERSION, listing_snapshot_hash: 'snapshot:v1' },
    }, PROFILE_VERSION)).toBe(true);
  });

  it('rejects a snapshot created from an older profile', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: '2026-12-13T10:00:00.000Z',
      job_verified_at: JOB_VERSION,
      jobs: { last_verified_at: JOB_VERSION },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects a snapshot when the underlying job listing has changed', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: '2026-12-13T09:00:00.000Z',
      job_snapshot_hash: 'snapshot:v1',
      jobs: { last_verified_at: JOB_VERSION, listing_snapshot_hash: 'snapshot:v1' },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects changed listing content even when the source timestamp is unchanged', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      job_snapshot_hash: 'snapshot:old',
      jobs: { last_verified_at: JOB_VERSION, listing_snapshot_hash: 'snapshot:new' },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects unknown timestamps and missing related jobs', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: null,
      jobs: { last_verified_at: null },
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      job_snapshot_hash: 'snapshot:v1',
      jobs: null,
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      job_snapshot_hash: 'snapshot:v1',
      jobs: [{ last_verified_at: JOB_VERSION, listing_snapshot_hash: 'snapshot:v1' }],
    }, PROFILE_VERSION)).toBe(true);
  });


  it('uses the job content hash when no verification timestamp is available', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: null,
      job_snapshot_hash: 'snapshot:abc123',
      jobs: { last_verified_at: null, listing_snapshot_hash: 'snapshot:abc123' },
    }, PROFILE_VERSION)).toBe(true);
  });

  it('rejects a content-hash snapshot when the listing content changes', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: null,
      job_snapshot_hash: 'snapshot:old',
      jobs: { last_verified_at: null, listing_snapshot_hash: 'snapshot:new' },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('does not trust a missing hash when the verification timestamp is absent', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: null,
      job_snapshot_hash: null,
      jobs: { last_verified_at: null, listing_snapshot_hash: null },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects snapshots when the current profile version is unavailable', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      job_snapshot_hash: 'snapshot:v1',
      jobs: { last_verified_at: JOB_VERSION, listing_snapshot_hash: 'snapshot:v1' },
    }, null)).toBe(false);
  });
});
