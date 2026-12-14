import { describe, expect, it } from 'vitest';
import { buildFeedProfileEvidence } from '../src/lib/jobs/feed-profile';

const profile = {
  full_name: 'Candidate',
  headline: 'Engineer',
  summary: 'Confirmed profile summary with backend delivery experience.',
  skills: 'Python, PostgreSQL',
  desired_roles: 'Backend Engineer',
  languages: [{ language: 'English', level: 'C1' }],
  licenses: [],
  certifications: [],
};

const entries = [
  {
    kind: 'experience',
    title: 'Backend Engineer',
    organization: 'ConfirmedCo',
    start_date: '2021-01-01',
    end_date: null,
    description: 'Built and operated production Python services.',
    review_state: 'accepted',
    verification_level: 'user_confirmed',
  },
  {
    kind: 'experience',
    title: 'Senior Engineer',
    organization: 'PendingCo',
    start_date: '2023-01-01',
    end_date: null,
    description: 'Led a team of 20 engineers.',
    review_state: 'pending',
    verification_level: 'unverified',
  },
  {
    kind: 'experience',
    title: 'Architect',
    organization: 'RejectedCo',
    start_date: '2020-01-01',
    end_date: null,
    description: 'Designed a global cloud platform.',
    review_state: 'rejected',
    verification_level: 'unverified',
  },
  {
    kind: 'certification',
    title: 'Cloud Architect Certificate',
    organization: 'Independent Authority',
    start_date: '2022-01-01',
    end_date: null,
    description: '',
    review_state: 'accepted',
    verification_level: 'independently_verified',
  },
] as const;

describe('opportunity feed candidate evidence provenance', () => {
  it('uses only profile fields and career entries with candidate-confirmed provenance', () => {
    const result = buildFeedProfileEvidence(
      profile,
      [
        { field: 'summary', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'skills', review_state: 'pending', verification_level: 'unverified' },
        { field: 'languages', review_state: 'accepted', verification_level: 'user_confirmed' },
      ],
      entries,
    );

    expect(result.candidateProfile.summary).toContain('Confirmed profile summary');
    expect(result.candidateProfile.skills).toBe('');
    expect(result.candidateProfile.languages).toHaveLength(1);
    expect(result.scoringEntries.map((entry) => entry.organization)).toEqual([
      'ConfirmedCo',
      'Independent Authority',
    ]);
    expect(result.candidateProfile.experience.map((entry) => entry.organization)).toEqual(['ConfirmedCo']);
    expect(result.candidateProfile.certifications.map((entry) => entry.name)).toContain('Cloud Architect Certificate');

    const statements = result.candidateEvidence.items.map((item) => item.statement).join('\n');
    expect(statements).toContain('Confirmed profile summary');
    expect(statements).toContain('production Python services');
    expect(statements).not.toContain('Python, PostgreSQL');
    expect(statements).not.toContain('team of 20 engineers');
    expect(statements).not.toContain('global cloud platform');
  });

  it('fails closed for profile fields when field provenance is unavailable, while retaining independently sourced entry provenance', () => {
    const result = buildFeedProfileEvidence(profile, [], entries);

    expect(result.candidateProfile.summary).toBe('');
    expect(result.candidateProfile.skills).toBe('');
    expect(result.candidateProfile.languages).toEqual([]);
    // Career entries carry a separate, row-level provenance record. These
    // explicitly confirmed entries remain usable even when the profile-field
    // provenance lookup is empty.
    expect(result.scoringEntries.map((entry) => entry.organization)).toEqual([
      'ConfirmedCo',
      'Independent Authority',
    ]);
    const statements = result.candidateEvidence.items.map((item) => item.statement).join('\\n');
    expect(statements).toContain('production Python services');
    expect(statements).not.toContain('Confirmed profile summary');
    expect(statements).not.toContain('Python, PostgreSQL');
  });

  it('does not silently trust legacy career entries with no review metadata', () => {
    const result = buildFeedProfileEvidence(
      profile,
      [
        { field: 'summary', review_state: 'accepted', verification_level: 'user_confirmed' },
        { field: 'skills', review_state: 'accepted', verification_level: 'user_confirmed' },
      ],
      [{
        kind: 'experience',
        title: 'Legacy Role',
        organization: 'LegacyCo',
        start_date: '2019-01-01',
        end_date: null,
        description: 'Legacy description',
      }],
    );

    expect(result.scoringEntries).toEqual([]);
    expect(result.candidateProfile.experience).toEqual([]);
    expect(result.candidateEvidence.items.map((item) => item.statement).join('\n')).not.toContain('Legacy description');
  });
});
