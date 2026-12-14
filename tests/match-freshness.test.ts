import { describe, expect, it } from 'vitest';
import { isMatchSnapshotFresh } from '../src/lib/jobs/match-freshness';

const PROFILE_VERSION = '2026-12-14T10:00:00.000Z';
const JOB_VERSION = '2026-12-14T09:00:00.000Z';

describe('saved match snapshot freshness', () => {
  it('accepts a snapshot only when both source versions still match', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      jobs: { last_verified_at: JOB_VERSION },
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
      jobs: { last_verified_at: JOB_VERSION },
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
      jobs: null,
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      jobs: [{ last_verified_at: JOB_VERSION }],
    }, PROFILE_VERSION)).toBe(true);
  });

  it('rejects snapshots when the current profile version is unavailable', () => {
    expect(isMatchSnapshotFresh({
      profile_updated_at: PROFILE_VERSION,
      job_verified_at: JOB_VERSION,
      jobs: { last_verified_at: JOB_VERSION },
    }, null)).toBe(false);
  });
});
