/**
 * Priority 11 — End-to-end workflow integration.
 *
 * Chains the real components of the candidate workflow to verify they use
 * consistent data and that changes propagate correctly:
 *
 *   profile evidence → job requirements → eligibility → feed categorization
 *   → document claims → approval state → saved/applied distinction
 *
 * This is not a unit test of a single module; it wires the actual public APIs
 * of the seven completed priorities together with realistic data to catch
 * integration defects (inconsistent assumptions, data-loss risks, broken
 * propagation) that individual unit tests miss.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  assessEligibility,
  type Eligibility,
} from '../src/lib/jobs/eligibility';
import { buildCandidateEvidence, type CandidateEvidence } from '../src/lib/jobs/match';
import type { CandidateProfile } from '../src/lib/jobs/profile-model';
import {
  primaryCategory,
  eligibilityCategory,
  applicationFeedRole,
  type FeedCategory,
} from '../src/lib/jobs/feed-consistency';
import {
  parseDocumentClaims,
  validateClaimsAgainstEvidence,
  type DocumentClaims,
  type ProfileEvidence,
} from '../src/lib/applications/documents';

// ---------------------------------------------------------------------------
// Fixtures: a realistic candidate profile and a job description.
// ---------------------------------------------------------------------------

const USER_ID = '00000000-0000-4000-8000-000000000e2e';



const candidateProfile: CandidateProfile = {
  full_name: 'Ada Candidate',
  headline: 'Software Engineer',
  location: 'Berlin, DE',
  summary: 'I am a software engineer. I have Python experience. I have AWS experience. I have 4 years of experience.',
  skills: 'Python, AWS',
  desired_roles: 'Software Engineer',
  work_preferences: 'remote,hybrid',
  education: [
    { kind: 'education', title: 'BSc Computer Science', organization: 'TU Berlin', verified: true },
  ],
  experience: [
    {
      kind: 'experience',
      title: 'Software Engineer',
      organization: 'Acme',
      start_date: '2022-01-01',
      end_date: null,
      description: 'Python and AWS development.',
      verified: true,
    },
  ],
  certifications: [
    { name: 'AWS Certified Solutions Architect', expires_at: '2027-01-01', verified: true },
  ],
  licenses: [],
  languages: [{ language: 'English', level: 'C1', verified: true }],
  work_authorization: { text: 'EU citizen authorized to work in Germany', countries: ['DE'], verified: true },
  employment_preferences: {
    workplace_type: 'remote,hybrid',
    employment_type: 'full-time',
    preferred_countries: ['DE'],
    relocation: false,
  },
  salary_expectations: '',
  career_goals: '',
  additional_qualifications: '',
};

// Evidence is built from the profile the same way the application does it,
// using possession-statement summaries (the engine grounding contract).
const candidateEvidence: CandidateEvidence = buildCandidateEvidence({
  profile: { summary: candidateProfile.summary, skills: candidateProfile.skills },
  careerEntries: candidateProfile.experience.map((e) => ({
    kind: e.kind, title: e.title, organization: e.organization,
    start_date: e.start_date, end_date: e.end_date, description: e.description,
  })),
});

const jobDescription =
  'Software Engineer. You must have Python experience. You must have AWS experience. '
  + 'You must have 4 years of experience.';

const profileEvidence: ProfileEvidence = {
  skills: ['Python', 'AWS'],
  licenses: ['AWS-SAA'],
  languages: [{ code: 'en', level: 'C1' }],
  workAuthorizations: ['DE'],
  experience: [{ title: 'Software Engineer', company: 'Acme' }],
  education: [{ degree: 'BSc Computer Science', institution: 'TU Berlin' }],
};

// ---------------------------------------------------------------------------
// Workflow: profile → eligibility → feed
// ---------------------------------------------------------------------------

describe('Priority 11 — E2E workflow: profile → eligibility → feed', () => {
  it('eligibility is QUALIFIED for a candidate matching the job', () => {
    const result = assessEligibility({
      description: jobDescription,
      candidateEvidence,
      profile: candidateProfile,
    });
    expect(result.eligibility).toBe('QUALIFIED');
  });

  it('the feed categorizes a QUALIFIED non-saved, non-applied opportunity as best', () => {
    const result = assessEligibility({
      description: jobDescription,
      candidateEvidence,
      profile: candidateProfile,
    });
    // Eligibility decision actually feeds the feed categorization.
    const cat = primaryCategory(result.eligibility, false, false);
    expect(cat).toBe('best');
    expect(eligibilityCategory(result.eligibility)).toBe('best');
  });

  it('NOT_QUALIFIED maps to not_qualified, not best (feed consistency)', () => {
    // A deterministic disqualifier (required language level above the
    // candidate's) yields NOT_QUALIFIED. (Absent skills are conservatively
    // NEEDS_REVIEW, not NOT_QUALIFIED — see the eligibility engine contract.)
    const result = assessEligibility({
      description: 'You must have Python experience. You must have English at C2 level.',
      candidateEvidence,
      profile: candidateProfile,
    });
    expect(result.eligibility).toBe('NOT_QUALIFIED');
    expect(primaryCategory(result.eligibility, false, false)).toBe('not_qualified');
    expect(eligibilityCategory(result.eligibility)).toBe('not_qualified');
  });

  it('saved and applied roles are distinct from eligibility', () => {
    // Saved opportunity: role is 'saved' regardless of eligibility.
    expect(applicationFeedRole('saved')).toBe('saved');
    expect(applicationFeedRole('applied')).toBe('applied');
    expect(applicationFeedRole('review_required')).toBe('saved');
    // An applied opportunity always categorizes as 'applied', overriding eligibility.
    expect(primaryCategory('QUALIFIED', false, true)).toBe('applied');
    // A saved opportunity categorizes as 'saved' even when qualified.
    expect(primaryCategory('QUALIFIED', true, false)).toBe('saved');
  });
});

// ---------------------------------------------------------------------------
// Workflow: profile evidence → document claims → approval
// ---------------------------------------------------------------------------

describe('Priority 11 — E2E workflow: evidence → document claims → approval', () => {
  it('document claims derived from profile evidence validate cleanly', () => {
    const claims = parseDocumentClaims({
      skills: profileEvidence.skills,
      licenses: profileEvidence.licenses,
      languages: profileEvidence.languages.map(({ code, level }) => ({ code, level })),
      authorizations: profileEvidence.workAuthorizations,
      experience: candidateProfile.experience.map((e) => ({ title: e.title, company: e.organization })),
      education: candidateProfile.education.map((e) => ({ degree: e.title, institution: e.organization })),
    });
    const violations = validateClaimsAgainstEvidence(claims, profileEvidence);
    expect(violations).toEqual([]);
  });

  it('a document claim not backed by evidence is flagged (no invented facts)', () => {
    const claims = parseDocumentClaims({
      skills: ['Python', 'Kubernetes'], // Kubernetes is NOT in profile evidence
      licenses: [],
      languages: [],
      authorizations: [],
      experience: [],
      education: [],
    });
    const violations = validateClaimsAgainstEvidence(claims, profileEvidence);
    expect(violations.some((v) => v.includes('Kubernetes'))).toBe(true);
  });

  it('rejects experience and education claims that are absent from profile entries', () => {
    const invented = parseDocumentClaims({
      skills: [], licenses: [], languages: [], authorizations: [],
      experience: [{ title: 'Chief Technology Officer', company: 'Unknown Corp' }],
      education: [{ degree: 'MBA', institution: 'Unknown University' }],
    });
    const violations = validateClaimsAgainstEvidence(invented, profileEvidence);
    expect(violations.some((v) => v.includes('Chief Technology Officer'))).toBe(true);
    expect(violations.some((v) => v.includes('MBA'))).toBe(true);
  });

  it('claims and evidence are consistent: changing evidence propagates to validation', () => {
    // With AWS in evidence, an AWS claim passes.
    const withAws = parseDocumentClaims({ skills: ['AWS'], licenses: [], languages: [], authorizations: [], experience: [], education: [] });
    expect(validateClaimsAgainstEvidence(withAws, profileEvidence)).toEqual([]);
    // Removing AWS from evidence makes the same claim fail.
    const withoutAws: ProfileEvidence = { skills: ['Python'], licenses: [], languages: [{ code: 'en', level: 'C1' }], workAuthorizations: ['DE'] };
    expect(validateClaimsAgainstEvidence(withAws, withoutAws).length).toBeGreaterThan(0);
  });

  it('empty claims always validate (manual documents carry no assertions)', () => {
    const claims: DocumentClaims = {
      skills: [], licenses: [], certifications: [], languages: [], authorizations: [], experience: [], education: [], user_attested_claims: [],
    };
    expect(validateClaimsAgainstEvidence(claims, profileEvidence)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Workflow: eligibility feed category types are a closed set
// ---------------------------------------------------------------------------

describe('Priority 11 — E2E workflow: feed category consistency', () => {
  const allEligibility: Eligibility[] = ['QUALIFIED', 'NOT_QUALIFIED', 'NEEDS_REVIEW'];
  it('every eligibility value maps to a valid feed category', () => {
    for (const e of allEligibility) {
      const cat = eligibilityCategory(e);
      expect(typeof cat).toBe('string');
      expect(cat).not.toBe('');
    }
  });
  it('primaryCategory always returns a known FeedCategory', () => {
    for (const e of allEligibility) {
      for (const saved of [true, false]) {
        for (const applied of [true, false]) {
          const cat = primaryCategory(e, saved, applied) as FeedCategory;
          expect(['best', 'needs_review', 'not_qualified', 'recent', 'saved', 'applied']).toContain(cat);
        }
      }
    }
  });
});
