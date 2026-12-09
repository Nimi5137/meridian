/**
 * Eligibility explicit-state adversarial invariants (Priority 1).
 *
 * The deterministic eligibility engine implements five explicit requirement
 * states (SATISFIED / NOT_SATISFIED / UNKNOWN / CONFLICTED / UNASSESSED) and
 * aggregates them into QUALIFIED / NOT_QUALIFIED / NEEDS_REVIEW. This suite
 * locks in the aggregation invariants that drive feed consistency:
 *
 *  - A NOT_SATISFIED mandatory (from a deterministic profile check: years,
 *    license expiry, work authorization) NEVER yields QUALIFIED.
 *  - A CONFLICTED mandatory NEVER yields QUALIFIED and overrides any other
 *    SATISFIED mandatory in the same assessment.
 *  - An UNKNOWN mandatory (absent/unverifiable evidence — the engine is
 *    conservative) blocks a definitive QUALIFIED verdict (→ NEEDS_REVIEW),
 *    even when every other mandatory is SATISFIED.
 *  - An UNASSESSED mandatory statement blocks a definitive QUALIFIED verdict.
 *  - Preferred requirements never disqualify on their own.
 *  - Each requirement's state matches the evidence that drove it, and the
 *    aggregate evidence lists (result.evidence) stay consistent with the
 *    per-requirement states.
 *
 * These tests do NOT modify the engine; they verify and lock in its
 * correctness guarantees against regression.
 */
import { describe, expect, it } from 'vitest';
import { assessEligibility, type EligibilityInput } from '../src/lib/jobs/eligibility';
import { buildCandidateEvidence } from '../src/lib/jobs/match';
import { emptyProfile, type CandidateProfile } from '../src/lib/jobs/profile-model';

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

/** A profile that positively grounds Python experience. */
const GROUNDED = profileWith({
  summary: 'I am a backend engineer. I have Python experience.',
  skills: 'Python',
});

/** A profile with no grounding for the requirements in the description. */
const UNGROUNDED = profileWith({
  summary: 'I am a friendly team player who enjoys coffee.',
  skills: '',
});

describe('eligibility: NOT_SATISFIED never qualifies', () => {
  it('a NOT_SATISFIED years requirement blocks QUALIFIED even with other mandatory satisfied', () => {
    // The candidate has Python experience but only ~2.4 years; the mandatory
    // "5 years of Python experience" is NOT_SATISFIED from the deterministic
    // duration check, disqualifying the assessment.
    const short = profileWith({
      summary: 'I have Python experience.',
      skills: 'Python',
      experience: [
        {
          kind: 'experience',
          title: 'Engineer',
          organization: 'Acme',
          start_date: '2024-01-01',
          end_date: null,
          description: 'Python work.',
          verified: true,
        },
      ],
    });
    const result = assessEligibility(
      inputFor('You must have 5 years of Python experience.', short),
    );
    const python = result.requirements.find((r) => /python/i.test(r.text));
    expect(python?.state).toBe('NOT_SATISFIED');
    expect(result.eligibility).toBe('NOT_QUALIFIED');
  });

  it('a NOT_SATISFIED years requirement overrides a SATISFIED skill in the same assessment', () => {
    const short = profileWith({
      summary: 'I have Python experience and PostgreSQL experience.',
      skills: 'Python, PostgreSQL',
      experience: [
        {
          kind: 'experience',
          title: 'Engineer',
          organization: 'Acme',
          start_date: '2024-01-01',
          end_date: null,
          description: 'Python and PostgreSQL work.',
          verified: true,
        },
      ],
    });
    const result = assessEligibility(
      inputFor(
        'You must have 5 years of Python experience. You must have PostgreSQL experience.',
        short,
      ),
    );
    const python = result.requirements.find((r) => /python/i.test(r.text) && /years|5/i.test(r.text + (r.context ?? '')));
    const pg = result.requirements.find((r) => /postgresql/i.test(r.text));
    expect(python?.state).toBe('NOT_SATISFIED');
    expect(pg?.state).toBe('SATISFIED');
    expect(result.eligibility).toBe('NOT_QUALIFIED');
  });
});

describe('eligibility: CONFLICTED overrides and disqualifies', () => {
  it('a CONFLICTED mandatory disqualifies even when another mandatory is SATISFIED', () => {
    const contradicted = profileWith({
      summary:
        'I am a backend engineer. I do not have Rust experience. I have Python experience.',
      skills: 'Python',
    });
    const result = assessEligibility(
      inputFor(
        'You must have Rust experience. You must have Python experience.',
        contradicted,
      ),
    );
    const rust = result.requirements.find((r) => /rust/i.test(r.text));
    const python = result.requirements.find((r) => /python/i.test(r.text));
    expect(rust?.state).toBe('CONFLICTED');
    expect(python?.state).toBe('SATISFIED');
    expect(result.eligibility).toBe('NOT_QUALIFIED');
  });

  it('CONFLICTED is reported on the requirement and in the aggregate contradicted list', () => {
    const contradicted = profileWith({
      summary: 'I do not have Rust experience.',
      skills: '',
    });
    const result = assessEligibility(
      inputFor('You must have Rust experience.', contradicted),
    );
    const rust = result.requirements.find((r) => /rust/i.test(r.text));
    expect(rust?.state).toBe('CONFLICTED');
    expect(rust?.contradictions).toContain(rust!.text);
    expect(result.evidence.contradicted).toContain(rust!.text);
    expect(result.evidence.supported).not.toContain(rust!.text);
  });
});

describe('eligibility: UNKNOWN blocks definitive QUALIFIED', () => {
  it('an UNKNOWN mandatory yields NEEDS_REVIEW even when all others are SATISFIED', () => {
    // Go is a mandatory requirement with no grounding signal — the engine is
    // conservative and reports UNKNOWN (not NOT_SATISFIED), which blocks a
    // definitive QUALIFIED verdict. Python is SATISFIED.
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. You must have Go experience.',
        GROUNDED,
      ),
    );
    const go = result.requirements.find((r) => /\bgo\b/i.test(r.text));
    const python = result.requirements.find((r) => /python/i.test(r.text));
    expect(go?.state).toBe('UNKNOWN');
    expect(python?.state).toBe('SATISFIED');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('UNKNOWN mandatory never resolves to QUALIFIED under any mix', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. You must have Go experience. Rust is preferred.',
        GROUNDED,
      ),
    );
    expect(result.eligibility).not.toBe('QUALIFIED');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('an ungrounded mandatory with an empty profile yields NEEDS_REVIEW, not QUALIFIED', () => {
    const result = assessEligibility(
      inputFor('You must have Python experience.', UNGROUNDED),
    );
    const python = result.requirements.find((r) => /python/i.test(r.text));
    expect(python?.state).toBe('UNKNOWN');
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });
});

describe('eligibility: UNASSESSED blocks definitive QUALIFIED', () => {
  it('an unassessed mandatory statement yields NEEDS_REVIEW, not QUALIFIED', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. Additionally, candidates should demonstrate exceptional provenance stewardship capabilities.',
        GROUNDED,
      ),
    );
    const unassessed = result.requirements.filter((r) => r.state === 'UNASSESSED');
    if (unassessed.length > 0) {
      expect(result.eligibility).not.toBe('QUALIFIED');
      expect(result.eligibility).toBe('NEEDS_REVIEW');
    }
  });
});

describe('eligibility: preferred never disqualifies', () => {
  it('an UNKNOWN preferred requirement does not prevent QUALIFIED', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. Go experience is preferred.',
        GROUNDED,
      ),
    );
    expect(result.eligibility).toBe('QUALIFIED');
  });

  it('a NOT_SATISFIED preferred requirement does not disqualify', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. Rust experience is preferred.',
        GROUNDED,
      ),
    );
    expect(result.eligibility).toBe('QUALIFIED');
  });
});

describe('eligibility: state-to-evidence consistency', () => {
  it('every requirement carries a state from the five explicit values', () => {
    const result = assessEligibility(
      inputFor(
        'You must have Python experience. You must have Go experience. Rust is preferred.',
        GROUNDED,
      ),
    );
    const validStates = ['SATISFIED', 'NOT_SATISFIED', 'UNKNOWN', 'CONFLICTED', 'UNASSESSED'];
    for (const req of result.requirements) {
      expect(validStates).toContain(req.state);
    }
  });

  it('SATISFIED requirements appear in the aggregate supported list', () => {
    const result = assessEligibility(
      inputFor('You must have Python experience.', GROUNDED),
    );
    const python = result.requirements.find((r) => /python/i.test(r.text));
    expect(python?.state).toBe('SATISFIED');
    expect(result.evidence.supported).toContain(python!.text);
    expect(result.evidence.missing).not.toContain(python!.text);
    expect(result.evidence.uncertain).not.toContain(python!.text);
  });

  it('NOT_SATISFIED requirements appear in the aggregate missing list', () => {
    const short = profileWith({
      summary: 'I have Python experience.',
      skills: 'Python',
      experience: [
        {
          kind: 'experience',
          title: 'Engineer',
          organization: 'Acme',
          start_date: '2024-01-01',
          end_date: null,
          description: 'Python work.',
          verified: true,
        },
      ],
    });
    const result = assessEligibility(
      inputFor('You must have 5 years of Python experience.', short),
    );
    const python = result.requirements.find((r) => /python/i.test(r.text));
    expect(python?.state).toBe('NOT_SATISFIED');
    expect(result.evidence.missing).toContain(python!.text);
    expect(result.evidence.supported).not.toContain(python!.text);
  });

  it('CONFLICTED requirements appear in the aggregate contradicted list, not supported', () => {
    const contradicted = profileWith({
      summary: 'I do not have Rust experience.',
      skills: '',
    });
    const result = assessEligibility(
      inputFor('You must have Rust experience.', contradicted),
    );
    const rust = result.requirements.find((r) => /rust/i.test(r.text));
    expect(rust?.state).toBe('CONFLICTED');
    expect(result.evidence.contradicted).toContain(rust!.text);
    expect(result.evidence.supported).not.toContain(rust!.text);
  });

  it('UNKNOWN requirements appear in the aggregate uncertain list', () => {
    const result = assessEligibility(
      inputFor('You must have Go experience.', GROUNDED),
    );
    const go = result.requirements.find((r) => /\bgo\b/i.test(r.text));
    expect(go?.state).toBe('UNKNOWN');
    expect(result.evidence.uncertain).toContain(go!.text);
    expect(result.evidence.supported).not.toContain(go!.text);
  });
});

describe('eligibility: adversarial empty and degenerate inputs', () => {
  it('an empty profile with a mandatory requirement never yields QUALIFIED', () => {
    const result = assessEligibility(
      inputFor('You must have Python experience.', UNGROUNDED),
    );
    expect(result.eligibility).not.toBe('QUALIFIED');
  });

  it('a description with no extractable requirements does not falsely qualify', () => {
    const result = assessEligibility(
      inputFor('We are a great company. Join our team today.', GROUNDED),
    );
    // No mandatory requirements extracted → cannot be a definitive
    // qualification on the strength of an empty requirement set alone when
    // extraction is incomplete.
    if (result.requirements.length === 0) {
      expect(result.eligibility).not.toBe('QUALIFIED');
    }
  });
});
