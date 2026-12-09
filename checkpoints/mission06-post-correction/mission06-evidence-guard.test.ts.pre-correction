import { describe, expect, it } from 'vitest';
import {
  applyEvidenceSufficiencyGuard,
  buildCandidateEvidence,
  type CandidateEvidence,
  type MatchAnalysis,
} from '../src/lib/jobs/match';

function ev(
  profile: Record<string, unknown>,
  careerEntries: Record<string, unknown>[] = [],
): CandidateEvidence {
  return buildCandidateEvidence({ profile, careerEntries });
}

function analysis(score: number, strengths: string[] = []): MatchAnalysis {
  return {
    score,
    strengths,
    gaps: [],
    eligibility_concerns: [],
    opportunities: [],
    explanation: 'AI fit explanation.',
  };
}

/** A description long enough to avoid the insufficient-signal cap, so a specific
 *  requirement cap can be isolated. */
const LONG = 'We are hiring a senior software engineer for our platform team. ';

/**
 * Mission 06 — EVIDENCE GUARD CORRECTNESS (section 5).
 *
 * Demonstrates applyEvidenceSufficiencyGuard() behavior after the requirement
 * extraction correction. Every case invokes the exported production
 * applyEvidenceSufficiencyGuard().
 *
 * NOTE: the guard is NOT yet integrated into production matching; these tests
 * verify the guard's deterministic logic only.
 */
describe('Mission06 — evidence guard: contradicted mandatory triggers the cap', () => {
  it('a contradicted mandatory qualification caps the score at 15', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(80, ['AWS certification']),
      candidateEvidence: ev({ summary: 'I do not hold AWS certification.' }),
    });
    expect(r.score).toBe(15);
    expect(r.evidence.scoreCap).toBe(15);
    expect(r.evidence.contradictedMandatory).toContain('AWS certification');
  });

  it('the evidence output explains the contradicted-mandatory cap', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(80),
      candidateEvidence: ev({ summary: 'I do not hold AWS certification.' }),
    });
    expect(r.evidence.reasons.some((x) => x.includes('mandatory requirement is contradicted'))).toBe(true);
  });
});

describe('Mission06 — evidence guard: unverified mandatory triggers the cap', () => {
  it('an unverified mandatory qualification caps the score at 40', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(80),
      candidateEvidence: ev({ summary: 'I am a backend engineer.' }),
    });
    expect(r.score).toBe(40);
    expect(r.evidence.scoreCap).toBe(40);
    expect(r.evidence.unverifiedMandatory).toContain('AWS certification');
    expect(r.evidence.contradictedMandatory).toHaveLength(0);
  });

  it('the evidence output explains the unverified-mandatory cap', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(80),
      candidateEvidence: ev({ summary: 'I am a backend engineer.' }),
    });
    expect(r.evidence.reasons.some((x) => x.includes('mandatory requirements could not be confirmed'))).toBe(true);
  });
});

describe('Mission06 — evidence guard: preferred does not trigger a mandatory cap', () => {
  it('an unverified preferred qualification does not cap the score as mandatory', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Experience with Kubernetes is preferred.',
      analysis: analysis(80),
      candidateEvidence: ev({ summary: 'I am a backend engineer.' }),
    });
    // No mandatory contradiction/unverified -> score stays at 80.
    expect(r.score).toBe(80);
    expect(r.evidence.contradictedMandatory).toHaveLength(0);
    expect(r.evidence.unverifiedMandatory).toHaveLength(0);
    expect(r.evidence.unverifiedPreferred).toContain('Experience with Kubernetes');
  });
});

describe('Mission06 — evidence guard: ambiguous is not a confirmed contradiction', () => {
  it('an ambiguous mandatory requirement is unverified, not contradicted', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'You must be able to work with AWS.',
      analysis: analysis(80),
      candidateEvidence: ev({ summary: 'I do not have AWS experience.' }),
    });
    expect(r.evidence.contradictedMandatory).toHaveLength(0);
    expect(r.score).not.toBe(15);
    // Ambiguous mandatory -> ambiguous cap (30), not contradicted cap (15).
    expect(r.score).toBe(30);
    expect(r.evidence.reasons.some((x) => x.includes('ambiguous wording'))).toBe(true);
  });

  it('a negated requirement ("No prior X required") is not a mandatory contradiction', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'No prior AWS experience required.',
      analysis: analysis(80),
      candidateEvidence: ev({ summary: 'I do not have AWS experience.' }),
    });
    expect(r.evidence.contradictedMandatory).toHaveLength(0);
    expect(r.evidence.unverifiedMandatory).toHaveLength(0);
    expect(r.score).toBe(80);
  });
});

describe('Mission06 — evidence guard: strength filtering', () => {
  it('unsupported AI strengths are removed', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(80, ['Python']),
      candidateEvidence: ev({ summary: 'I am a backend engineer.' }),
    });
    expect(r.strengths).not.toContain('Python');
    expect(r.evidence.unsupportedClaims).toContain('Python');
  });

  it('contradicted AI strengths are removed', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(80, ['AWS certification']),
      candidateEvidence: ev({ summary: 'I do not hold AWS certification.' }),
    });
    expect(r.strengths).not.toContain('AWS certification');
    expect(r.evidence.contradictedClaims).toContain('AWS certification');
  });

  it('supported strengths remain', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(80, ['Python']),
      candidateEvidence: ev({ summary: 'I use Python.' }),
    });
    expect(r.strengths).toContain('Python');
  });
});

describe('Mission06 — evidence guard: evidence output integrity', () => {
  it('the evidence schema parses and carries the requirement context', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have 5 years of AWS experience.',
      analysis: analysis(80),
      candidateEvidence: ev({ summary: 'I have AWS experience.' }),
    });
    const req = r.evidence.requirements.find((x) => x.text.includes('AWS experience'));
    expect(req).toBeDefined();
    expect(req?.kind).toBe('mandatory');
    expect(req?.context).toBe('5 years');
    expect(req?.quote).toContain('Must have 5 years of AWS experience.');
  });

  it('every applied score cap has a corresponding reason', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification. Must have Python experience.',
      analysis: analysis(90, ['AWS certification', 'Python']),
      candidateEvidence: ev({
        summary: 'I do not hold AWS certification. I do not have Python experience.',
      }),
    });
    // Two contradicted mandatory requirements -> cap 15 with reasons.
    expect(r.evidence.scoreCap).toBe(15);
    expect(r.evidence.reasons.length).toBeGreaterThan(0);
    // Both contradicted mandatory requirements are recorded.
    expect(r.evidence.contradictedMandatory).toContain('AWS certification');
    expect(r.evidence.contradictedMandatory).toContain('Python experience');
  });

  it('the score never exceeds the computed cap', () => {
    const r = applyEvidenceSufficiencyGuard({
      description: LONG + 'Must have AWS certification.',
      analysis: analysis(99),
      candidateEvidence: ev({ summary: 'I do not hold AWS certification.' }),
    });
    expect(r.score).toBeLessThanOrEqual(r.evidence.scoreCap);
    expect(r.score).toBe(15);
  });
});
