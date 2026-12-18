import { describe, expect, it } from 'vitest';
import { contentHash } from '../src/lib/jobs/enrichment';
import { isMatchSnapshotFresh } from '../src/lib/jobs/match-freshness';

const PROFILE_VERSION = '2026-12-14T10:00:00.000Z';
const JOB_VERSION = '2026-12-14T09:00:00.000Z';
const DESCRIPTION = '<p>Software Engineer at Example Ltd</p>';
const DESCRIPTION_HASH = contentHash(DESCRIPTION.replace(/<[^>]*>/g, ' ').trim());

function currentSnapshot() {
  return {
    profile_updated_at: PROFILE_VERSION,
    eligibility_origin: 'server',
    job_verified_at: JOB_VERSION,
    job_snapshot_hash: 'snapshot:v1',
    eligibility: {
      eligibility: 'QUALIFIED',
      fitScore: 86,
      confidenceScore: 92,
      components: [],
      requirements: [{
        text: 'Software engineering experience',
        quote: 'Software engineering experience',
        kind: 'mandatory',
        state: 'SATISFIED',
        profileFacts: ['Candidate-confirmed work history'],
        missing: [],
        uncertain: [],
        contradictions: [],
        rationale: 'Supported by the candidate profile.',
      }],
      evidence: {
        supported: ['Software engineering'],
        missing: [],
        uncertain: [],
        contradicted: [],
      },
      recommendation: {
        attractive: ['Strong role alignment'],
        disadvantages: [],
        uncertainties: [],
        improvements: [],
      },
      extractionComplete: true,
      experienceMonths: 48,
      scoringMethod: 'central_ai_personal_v1',
      centralJobEvaluation: { contentHash: DESCRIPTION_HASH, requirementCount: 1, confidence: 0.95 },
    },
    jobs: {
      status: 'ACTIVE_VERIFIED',
      description: DESCRIPTION,
      last_verified_at: JOB_VERSION,
      listing_snapshot_hash: 'snapshot:v1',
    },
  };
}

describe('saved match snapshot freshness', () => {
  it('accepts a complete server assessment only when every source version matches', () => {
    expect(isMatchSnapshotFresh(currentSnapshot(), PROFILE_VERSION)).toBe(true);
  });

  it('rejects a snapshot created from an older profile', () => {
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      profile_updated_at: '2026-12-13T10:00:00.000Z',
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects missing listing hashes and changed listing content', () => {
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      job_snapshot_hash: null,
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      jobs: {
        ...currentSnapshot().jobs,
        listing_snapshot_hash: 'snapshot:v2',
      },
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      jobs: {
        ...currentSnapshot().jobs,
        description: '<p>Changed role description</p>',
      },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('requires a current source-verified listing and an exact verification timestamp', () => {
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      jobs: { ...currentSnapshot().jobs, status: 'ACTIVE_UNVERIFIED' },
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      jobs: { ...currentSnapshot().jobs, status: 'STALE' },
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      jobs: { ...currentSnapshot().jobs, last_verified_at: null },
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      job_verified_at: '2026-12-13T09:00:00.000Z',
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects legacy, untrusted or malformed eligibility records', () => {
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      eligibility_origin: 'legacy_unverified',
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      eligibility_origin: null,
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      eligibility: { eligibility: 'QUALIFIED', fitScore: 99 },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects central evaluation hashes that no longer match the source description', () => {
    const snapshot = currentSnapshot();
    expect(isMatchSnapshotFresh({
      ...snapshot,
      eligibility: {
        ...snapshot.eligibility,
        centralJobEvaluation: { contentHash: 'old-hash' },
      },
    }, PROFILE_VERSION)).toBe(false);
  });

  it('rejects missing related jobs and unavailable profile versions', () => {
    expect(isMatchSnapshotFresh({
      ...currentSnapshot(),
      jobs: null,
    }, PROFILE_VERSION)).toBe(false);
    expect(isMatchSnapshotFresh(currentSnapshot(), null)).toBe(false);
  });

  it('supports the one-to-one relationship returned as a single-element array', () => {
    const snapshot = currentSnapshot();
    expect(isMatchSnapshotFresh({
      ...snapshot,
      jobs: [snapshot.jobs],
    }, PROFILE_VERSION)).toBe(true);
  });
});
