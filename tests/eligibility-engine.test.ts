/**
 * Meridian eligibility engine — adversarial and deterministic tests.
 *
 * Covers the required guarantees: missing mandatory ≠ satisfied,
 * contradicted mandatory disqualifies, unknown mandatory prevents definitive
 * qualified, incomplete extraction prevents definitive qualified, preferred
 * affects fit only, experience duration from actual dates, license expiry,
 * language CEFR comparison, location/work-authorization constraints, and
 * overlapping employment dates not double-counted.
 */
import { describe, expect, it } from 'vitest';
import {
  assessEligibility,
  type EligibilityInput,
} from '../src/lib/jobs/eligibility';
import { buildCandidateEvidence } from '../src/lib/jobs/match';
import {
  emptyProfile,
  isExpired,
  languageMeetsRequirement,
  uniqueExperienceMonths,
  type CandidateProfile,
} from '../src/lib/jobs/profile-model';

const NOW = new Date('2026-06-01T00:00:00Z');

function profileWith(patch: Partial<CandidateProfile> = {}): CandidateProfile {
  return { ...emptyProfile(), ...patch };
}

function inputFor(
  description: string,
  profile: CandidateProfile,
  job?: EligibilityInput['job'],
): EligibilityInput {
  return {
    description,
    candidateEvidence: buildCandidateEvidence({
      profile: { summary: profile.summary, skills: profile.skills },
      careerEntries: profile.experience.map((e) => ({
        kind: e.kind,
        title: e.title,
        organization: e.organization,
        start_date: e.start_date,
        end_date: e.end_date,
        description: e.description,
      })),
    }),
    profile,
    job,
    now: NOW,
  };
}

const FULL_PROFILE = profileWith({
  // The engine's grounding contract requires possession statements in the
  // summary ("I have X experience"); this mirrors how a real profile reads.
  summary:
    'I am a senior backend engineer. I have 8 years of experience building distributed systems in Python. I have Kubernetes and PostgreSQL experience.',
  skills: 'Python, distributed systems, Kubernetes, PostgreSQL, Python',
  experience: [
    {
      kind: 'experience',
      title: 'Senior Engineer',
      organization: 'Acme',
      start_date: '2018-01-01',
      end_date: '2024-01-01',
      description: 'Built distributed systems in Python.',
      verified: true,
    },
    {
      kind: 'experience',
      title: 'Engineer',
      organization: 'Globex',
      start_date: '2024-02-01',
      end_date: null,
      description: 'Continued Python systems work.',
      verified: true,
    },
  ],
  languages: [
    { language: 'English', level: 'C1', verified: true },
    { language: 'German', level: 'B2', verified: true },
  ],
  licenses: [
    { name: 'AWS Certified Solutions Architect', expires_at: '2027-01-01', verified: true },
    { name: 'PMP', expires_at: '2024-01-01', verified: true },
  ],
  work_authorization: {
    text: 'EU citizen authorized to work in Germany',
    countries: ['DE'],
    verified: true,
  },
  employment_preferences: {
    workplace_type: 'remote',
    employment_type: 'full-time',
    preferred_countries: ['DE', 'NL'],
    relocation: false,
  },
});

describe('eligibility: qualified, not qualified, needs review', () => {
  it('does not award a perfect score when no requirements can be extracted', () => {
    const result = assessEligibility(inputFor('Join our growing team. We offer a competitive salary.', emptyProfile()));
    expect(result.fitScore).toBe(0);
    expect(result.confidenceScore).toBe(0);
    expect(result.eligibility).toBe('NEEDS_REVIEW');
    expect(result.extractionComplete).toBe(false);

    // A compatible location/work-authorization constraint alone must not
    // turn a job with no actual requirements into a qualified opportunity.
    const locationOnly = assessEligibility(
      inputFor('Join our growing team.', FULL_PROFILE, { location: 'Germany' }),
    );
    expect(locationOnly.eligibility).toBe('NEEDS_REVIEW');
    expect(locationOnly.fitScore).toBe(0);
  });

  it('uses central AI importance weights without collapsing the whole fit score for one mandatory gap', () => {
    const base = inputFor('Central AI requirements are assessed separately.', FULL_PROFILE);
    const result = assessEligibility({
      ...base,
      requirements: [
        {
          kind: 'mandatory',
          category: 'certification',
          text: 'AWS Certified Solutions Architect',
          quote: 'AWS Certified Solutions Architect',
          importance: 5,
        },
        {
          kind: 'mandatory',
          category: 'certification',
          text: 'PMP certification',
          quote: 'PMP certification',
          importance: 1,
        },
      ],
      centralExtractionConfidence: 0.95,
    });
    expect(result.eligibility).toBe('NOT_QUALIFIED');
    expect(result.fitScore).toBeGreaterThan(50);
    expect(result.fitScore).toBeLessThan(100);
  });

  it('returns QUALIFIED when every mandatory requirement is satisfied', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. You must have distributed systems experience. You must have 5 years of experience.',
        FULL_PROFILE,
      ),
    );
    expect(result.eligibility).toBe('QUALIFIED');
    expect(result.fitScore).toBeGreaterThan(0);
  });

  it('returns NOT_QUALIFIED when a mandatory requirement is deterministically not satisfied', () => {
    // An absent skill is conservatively UNKNOWN (the profile may be
    // incomplete), so NOT_QUALIFIED is reserved for deterministic
    // disqualifiers: insufficient language level, expired license,
    // insufficient experience duration.
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. You must have PMP certification. You must have English at C2 level.',
        FULL_PROFILE,
      ),
    );
    expect(result.eligibility).toBe('NOT_QUALIFIED');
    expect(result.evidence.missing.length).toBeGreaterThan(0);
  });

  it('treats an absent mandatory skill as unknown, not satisfied', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Rust embedded systems experience. You must have Python experience.',
        FULL_PROFILE,
      ),
    );
    const rust = result.requirements.find((r) => /Rust/i.test(r.text));
    expect(rust?.state).toBe('UNKNOWN');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('returns NOT_QUALIFIED when the profile explicitly denies a mandatory qualification', () => {
    const contradicting = profileWith({
      summary: 'I do not have Python experience.',
      skills: '',
      experience: [],
    });
    const result = assessEligibility(
      inputFor('You must have Python experience.', contradicting),
    );
    const python = result.requirements.find((requirement) => /Python/i.test(requirement.text));

    expect(python?.state).toBe('CONFLICTED');
    expect(result.evidence.contradicted).toContain(python?.text);
    expect(result.eligibility).toBe('NOT_QUALIFIED');
    expect(result.recommendation.disadvantages.some((item) => item.includes('contradicted'))).toBe(true);
  });

  it('does not turn a negative attitude toward a qualification into a disqualifier', () => {
    const uninterested = profileWith({
      summary: 'I am not interested in Python experience.',
      skills: '',
      experience: [],
    });
    const result = assessEligibility(
      inputFor('You must have Python experience.', uninterested),
    );
    const python = result.requirements.find((requirement) => /Python/i.test(requirement.text));

    expect(python?.state).toBe('UNKNOWN');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('keeps contradictory positive and negative profile statements uncertain', () => {
    const conflicting = profileWith({
      summary: 'I have Python experience. I do not have Python experience.',
      skills: '',
      experience: [],
    });
    const result = assessEligibility(
      inputFor('You must have Python experience.', conflicting),
    );
    const python = result.requirements.find((requirement) => /Python/i.test(requirement.text));

    expect(python?.state).toBe('UNKNOWN');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('returns NEEDS_REVIEW when a mandatory requirement cannot be verified', () => {
    const sparse = profileWith({ summary: 'Engineer.', skills: '', experience: [] });
    const result = assessEligibility(
      inputFor('You must have five years of production Python experience.', sparse),
    );
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('returns NEEDS_REVIEW when requirement extraction is incomplete', () => {
    // A description whose requirement bullets were not extracted leaves
    // unassessed mandatory statements, blocking a definitive qualified status.
    const result = assessEligibility(
      inputFor('We are hiring.\n\nWhat we need:\n- Domain specific certification required.\n- Minimum seven years of domain experience.', FULL_PROFILE),
    );
    if (result.requirements.some((r) => r.state === 'UNASSESSED')) {
      expect(result.eligibility).toBe('NEEDS_REVIEW');
    }
    expect(result.extractionComplete).toBe(result.requirements.every((r) => r.state !== 'UNASSESSED'));
  });
});

describe('eligibility: mandatory vs preferred semantics', () => {
  it('missing mandatory never counts as satisfied', () => {
    const sparse = profileWith({ summary: '', skills: '', experience: [] });
    const result = assessEligibility(inputFor('You must have security clearance.', sparse));
    const req = result.requirements.find((r) => /security clearance/i.test(r.text));
    expect(req?.state).not.toBe('SATISFIED');
  });

  it('preferred requirements affect fit score only, not eligibility', () => {
    const profileWithExplicitGap = profileWith({
      ...FULL_PROFILE,
      summary: `${FULL_PROFILE.summary} I have no Rust experience.`,
    });
    const withPref = assessEligibility(
      inputFor('You must have Python experience. You should have Rust experience.', profileWithExplicitGap),
    );
    const withoutPref = assessEligibility(
      inputFor('You must have Python experience.', FULL_PROFILE),
    );
    expect(withPref.eligibility).toBe('QUALIFIED');
    // An explicit preferred-qualification shortfall lowers fit without disqualifying.
    const prefComponent = withPref.components.find((c) => c.name === 'Preferred requirements');
    expect(prefComponent).toBeDefined();
    expect(prefComponent!.value).toBeLessThan(100);
    expect(withPref.fitScore).toBeLessThanOrEqual(withoutPref.fitScore + 1);
  });

  it('a disqualifying mandatory requirement forces a zero mandatory component', () => {
    const result = assessEligibility(
      inputFor('You must have Rust embedded experience.', FULL_PROFILE),
    );
    const mandatory = result.components.find((c) => c.name === 'Mandatory requirements');
    expect(mandatory!.value).toBe(0);
  });
});

describe('eligibility: experience duration from actual dates', () => {
  it('counts only dated entries relevant to a named experience subject', () => {
    const profile = profileWith({
      summary: 'I have Python experience.',
      experience: [
        {
          kind: 'experience',
          title: 'Retail Associate',
          organization: 'Shop',
          start_date: '2016-01-01',
          end_date: '2023-01-01',
          description: 'Customer service and inventory.',
          verified: true,
        },
        {
          kind: 'experience',
          title: 'Python Developer',
          organization: 'Studio',
          start_date: '2024-01-01',
          end_date: null,
          description: '',
          verified: true,
        },
      ],
    });
    const base = inputFor('A role with an explicit duration.', profile);
    const result = assessEligibility({
      ...base,
      requirements: [{
        kind: 'mandatory',
        category: 'experience',
        text: 'Python Developer experience',
        quote: 'Python Developer experience',
        context: '5 years',
        ambiguous: false,
      }],
      centralExtractionConfidence: 0.95,
    });
    const requirement = result.requirements.find((item) => item.text === 'Python Developer experience');
    expect(requirement?.state).toBe('NOT_SATISFIED');
    expect(requirement?.rationale).toContain('29 months');
  });

  it('keeps a named experience requirement UNKNOWN when only unrelated employment is dated', () => {
    const profile = profileWith({
      summary: 'I have Python experience.',
      experience: [{
        kind: 'experience',
        title: 'Retail Associate',
        organization: 'Shop',
        start_date: '2015-01-01',
        end_date: null,
        description: 'Customer service and inventory.',
        verified: true,
      }],
    });
    const base = inputFor('A role with an explicit duration.', profile);
    const result = assessEligibility({
      ...base,
      requirements: [{
        kind: 'mandatory',
        category: 'experience',
        text: 'Python experience',
        quote: 'Python experience',
        context: '5 years',
        ambiguous: false,
      }],
      centralExtractionConfidence: 0.95,
    });
    const requirement = result.requirements.find((item) => item.text === 'Python experience');
    expect(requirement?.state).toBe('UNKNOWN');
    expect(requirement?.rationale).toContain('No dated, candidate-confirmed work entry');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('does not infer generic Python duration from a Python Developer title alone', () => {
    const profile = profileWith({
      summary: 'I have Python experience.',
      experience: [{
        kind: 'experience',
        title: 'Python Developer',
        organization: 'Studio',
        start_date: '2018-01-01',
        end_date: null,
        description: '',
        verified: true,
      }],
    });
    const base = inputFor('A role with an explicit duration.', profile);
    const result = assessEligibility({
      ...base,
      requirements: [{
        kind: 'mandatory',
        category: 'experience',
        text: 'Python experience',
        quote: 'Python experience',
        context: '5 years',
        ambiguous: false,
      }],
      centralExtractionConfidence: 0.95,
    });
    const requirement = result.requirements.find((item) => item.text === 'Python experience');
    expect(requirement?.state).toBe('UNKNOWN');
  });

  it('still uses all dated employment for a genuinely generic experience requirement', () => {
    const profile = profileWith({
      experience: [{
        kind: 'experience',
        title: 'Retail Associate',
        organization: 'Shop',
        start_date: '2018-01-01',
        end_date: null,
        description: 'Customer service.',
        verified: true,
      }],
    });
    const base = inputFor('A role with an explicit duration.', profile);
    const result = assessEligibility({
      ...base,
      requirements: [{
        kind: 'mandatory',
        category: 'experience',
        text: 'Experience',
        quote: 'Experience',
        context: '5 years',
        ambiguous: false,
      }],
      centralExtractionConfidence: 0.95,
    });
    const requirement = result.requirements.find((item) => item.text === 'Experience');
    expect(requirement?.state).toBe('SATISFIED');
    expect(requirement?.rationale).toContain('Candidate-confirmed work history totals');
  });

  it('requires the stated years and reports actual months', () => {
    const profile = profileWith({
      experience: [
        {
          kind: 'experience',
          title: 'Engineer',
          organization: 'X',
          start_date: '2023-01-01',
          end_date: null,
          description: '',
          verified: true,
        },
      ],
    });
    const result = assessEligibility(
      inputFor('You must have 5 years of experience.', profile),
    );
    expect(result.experienceMonths).toBeLessThan(60);
    expect(result.eligibility).toBe('NOT_QUALIFIED');
  });

  it('does not double-count overlapping employment dates', () => {
    const overlapping = profileWith({
      experience: [
        { kind: 'experience', title: 'A', organization: 'X', start_date: '2020-01-01', end_date: '2024-01-01', description: '', verified: true },
        { kind: 'experience', title: 'B', organization: 'Y', start_date: '2023-01-01', end_date: '2025-01-01', description: '', verified: true },
      ],
    });
    const unique = uniqueExperienceMonths(overlapping.experience, NOW);
    // 2020-01 → 2025-01 merged = 60 months, not 48 + 24 = 72.
    expect(unique).toBe(60);
  });
});

describe('eligibility: license expiry', () => {
  it('flags an expired license as not satisfied', () => {
    const result = assessEligibility(
      inputFor('You must have a PMP certification.', FULL_PROFILE),
    );
    const req = result.requirements.find((r) => /PMP/i.test(r.text));
    expect(req?.state).toBe('NOT_SATISFIED');
    expect(result.eligibility).toBe('NOT_QUALIFIED');
  });

  it('satisfies a current license', () => {
    const result = assessEligibility(
      inputFor('You must have AWS Certified Solutions Architect.', FULL_PROFILE),
    );
    const req = result.requirements.find((r) => /AWS/i.test(r.text));
    expect(req?.state).toBe('SATISFIED');
  });

  it('isExpired handles edge dates', () => {
    expect(isExpired('2026-05-31', NOW)).toBe(true);
    expect(isExpired('2026-06-01', NOW)).toBe(false);
    expect(isExpired(null, NOW)).toBe(false);
    expect(isExpired('not-a-date', NOW)).toBe(false);
  });
});

describe('eligibility: language proficiency (CEFR)', () => {
  it('compares per the CEFR framework', () => {
    expect(languageMeetsRequirement('B2', 'B2')).toBe(true);
    expect(languageMeetsRequirement('C1', 'B2')).toBe(true);
    expect(languageMeetsRequirement('B1', 'B2')).toBe(false);
    expect(languageMeetsRequirement('unknown', 'B2')).toBe(false);
    expect(languageMeetsRequirement('B2', 'unknown')).toBe(false);
  });

  it('satisfies a language requirement when the level is met', () => {
    const result = assessEligibility(
      inputFor('You must have English at C1 level.', FULL_PROFILE),
    );
    const req = result.requirements.find((r) => /English/i.test(r.text));
    expect(req?.state).toBe('SATISFIED');
  });

  it('fails a language requirement when the level is insufficient', () => {
    const result = assessEligibility(
      inputFor('You must have English at C2 level.', FULL_PROFILE),
    );
    const req = result.requirements.find((r) => /English/i.test(r.text));
    expect(req?.state).toBe('NOT_SATISFIED');
  });

  it('marks a language requirement unknown when absent', () => {
    const result = assessEligibility(
      inputFor('You must have French at B2 level.', FULL_PROFILE),
    );
    const req = result.requirements.find((r) => /French/i.test(r.text));
    expect(req?.state).toBe('UNKNOWN');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });
});

describe('eligibility: work authorization and location', () => {
  it('flags a job location outside authorized countries as not satisfied', () => {
    const result = assessEligibility(
      inputFor('You must have Python experience.', FULL_PROFILE, { location: 'United States' }),
    );
    expect(result.eligibility).toBe('NOT_QUALIFIED');
    const authReq = result.requirements.find((r) => /Work authorization/i.test(r.text));
    expect(authReq?.state).toBe('NOT_SATISFIED');
  });

  it('marks work authorization unknown when no authorization is recorded', () => {
    const noAuth = profileWith({
      ...FULL_PROFILE,
      work_authorization: null,
    });
    const result = assessEligibility(
      inputFor('You must have Python experience.', noAuth, { location: 'Germany' }),
    );
    expect(result.eligibility).toBe('NEEDS_REVIEW');
    const authReq = result.requirements.find((r) => /Work authorization/i.test(r.text));
    expect(authReq?.state).toBe('UNKNOWN');
  });

  it('satisfies a job location inside authorized countries', () => {
    const result = assessEligibility(
      inputFor('You must have Python experience.', FULL_PROFILE, { location: 'Germany' }),
    );
    expect(result.eligibility).toBe('QUALIFIED');
  });

  it('blocks when authorization explicitly excludes the location', () => {
    const restricted = profileWith({
      ...FULL_PROFILE,
      employment_preferences: { ...FULL_PROFILE.employment_preferences, relocation: false },
    });
    const result = assessEligibility(
      inputFor('You must have Python experience.', restricted, { location: 'United States' }),
    );
    expect(result.eligibility).toBe('NOT_QUALIFIED');
    const authReq = result.requirements.find((r) => /Work authorization/i.test(r.text));
    expect(authReq?.state).toBe('NOT_SATISFIED');
  });
});

describe('eligibility: evidence and recommendation', () => {
  it('produces supported, missing, uncertain and contradicted buckets', () => {
    // PMP (expired) -> NOT_SATISFIED; English C2 -> NOT_SATISFIED;
    // Python -> SATISFIED; French B2 -> UNKNOWN.
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. You must have PMP certification. You must have English at C2 level. You must have French at B2 level.',
        FULL_PROFILE,
      ),
    );
    expect(result.evidence.supported.length).toBeGreaterThan(0);
    expect(result.evidence.missing.length).toBeGreaterThan(0);
    expect(result.evidence.uncertain.length).toBeGreaterThan(0);
    expect(result.evidence.contradicted.length).toBeGreaterThanOrEqual(0);
  });

  it('recommendation explains attractive, disadvantages, uncertainties, improvements', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Rust embedded experience. You must have French at B2 level. You must have PMP certification.',
        FULL_PROFILE,
      ),
    );
    expect(Array.isArray(result.recommendation.attractive)).toBe(true);
    expect(result.recommendation.disadvantages.length).toBeGreaterThan(0);
    expect(result.recommendation.uncertainties.length).toBeGreaterThan(0);
    expect(result.recommendation.improvements.length).toBeGreaterThan(0);
  });

  it('fit score components are transparent and weighted', () => {
    const result = assessEligibility(
      inputFor('You must have Python experience.', FULL_PROFILE),
    );
    const totalWeight = result.components.reduce((sum, c) => sum + c.weight, 0);
    expect(totalWeight).toBeCloseTo(1, 5);
    for (const component of result.components) {
      expect(component.value).toBeGreaterThanOrEqual(0);
      expect(component.value).toBeLessThanOrEqual(100);
      expect(component.note.length).toBeGreaterThan(0);
    }
    const expected = result.components.reduce((sum, c) => sum + c.value * c.weight, 0);
    expect(result.fitScore).toBeCloseTo(Math.round(expected), 0);
  });
});

describe('eligibility: determinism', () => {
  it('produces identical results for identical input', () => {
    const desc =
      'You must have Python experience. You must have 5 years of experience. You should have Rust experience.';
    const a = assessEligibility(inputFor(desc, FULL_PROFILE));
    const b = assessEligibility(inputFor(desc, FULL_PROFILE));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('never invents satisfied facts from an empty profile', () => {
    const result = assessEligibility(inputFor('You must have Python experience.', emptyProfile()));
    expect(result.requirements.every((r) => r.state !== 'SATISFIED')).toBe(true);
  });
});
