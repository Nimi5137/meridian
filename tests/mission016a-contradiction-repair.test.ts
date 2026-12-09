import { describe, expect, it } from 'vitest';
import {
  assessClaim,
  buildCandidateEvidence,
  type CandidateEvidence,
} from '../src/lib/jobs/match';

function ev(
  profile: Record<string, unknown>,
  careerEntries: Record<string, unknown>[] = [],
): CandidateEvidence {
  return buildCandidateEvidence({ profile, careerEntries });
}

/**
 * Mission016A — Mission006 contradiction regression repair.
 *
 * Regression tests for the eight canonical contradiction cases from the
 * accepted Mission006 semantic decision matrix, plus focused tests for the
 * three confirmed violations of explicit accepted rules found during the
 * Mission016A read-only diagnosis:
 *
 *  1. Complement negation ("It is not true/the case that ...") is an
 *     explicit negative statement about the exact claim -> CONTRADICTED
 *     (policy rule 1). Previously the inner possession predicate was read as
 *     a genuine positive and the denial was misreported as SUPPORTED.
 *  2. Coordinated credential objects ground each conjunct independently
 *     (matrix D04 principle). An experience token in one conjunct must not
 *     contaminate the credential segment of another conjunct.
 *  3. Bare-skill grounding is predicate-level (SD-17): a qualification
 *     attribute in a different predicate/conjunct must not block the
 *     bare-skill positive.
 *
 * Every case invokes the EXPORTED PRODUCTION assessClaim() through
 * buildCandidateEvidence; none test internal helpers.
 */

describe('Mission016A — eight canonical contradiction cases (accepted matrix)', () => {
  it('1. "I do not have AWS experience." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: 'I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('2. "I use AWS. I do not have AWS experience." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: 'I use AWS. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('3. "I hold AWS certification. I do not have AWS experience." -> cert SUPPORTED, exp CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification. I do not have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('4. "I have Python experience. I do not have AWS experience." -> Python SUPPORTED, AWS CONTRADICTED', () => {
    const e = ev({ summary: 'I have Python experience. I do not have AWS experience.' });
    expect(assessClaim('Python experience', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('5. "I have AWS experience. I do not have AWS experience." -> AWS experience UNVERIFIED (same-claim conflict)', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('6. "I do not hold AWS certification and have AWS experience." -> cert CONTRADICTED, exp SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification and have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('7. "I have AWS experience. I do not have AWS certification." -> exp SUPPORTED, cert CONTRADICTED', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS certification.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('8. "I hold AWS certification and do not have AWS proficiency." -> cert SUPPORTED, proficiency CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification and do not have AWS proficiency.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS proficiency', e).assessment).toBe('contradicted');
  });
});

describe('Mission016A — confirmed violation 1: complement negation -> CONTRADICTED', () => {
  it('"It is not true that I hold AWS certification." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: 'It is not true that I hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"It is not the case that I have AWS experience." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: 'It is not the case that I have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"It is not so that I hold AWS certification." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: 'It is not so that I hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('complement negation of a skill: "It is not true that I know Python." -> Python CONTRADICTED', () => {
    const e = ev({ summary: 'It is not true that I know Python.' });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });
});

describe('Mission016A — confirmed violation 2: coordinated credential objects ground each conjunct', () => {
  it('"I hold AWS certification and AWS experience." -> cert SUPPORTED', () => {
    const e = ev({ summary: 'I hold AWS certification and AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });

  it('"I hold AWS certification and AWS experience." -> experience SUPPORTED', () => {
    const e = ev({ summary: 'I hold AWS certification and AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('"I have AWS certification experience and PMP certification." -> AWS UNVERIFIED, PMP SUPPORTED', () => {
    const e = ev({ summary: 'I have AWS certification experience and PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });

  it('"I hold AWS certification training and PMP certification." -> AWS UNVERIFIED (training blocks its own conjunct only)', () => {
    const e = ev({ summary: 'I hold AWS certification training and PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });

  it('established list-clause behavior preserved: "I hold AWS and PMP certifications." -> AWS cert SUPPORTED', () => {
    const e = ev({ summary: 'I hold AWS and PMP certifications.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });

  it('credential-experience mention preserved: "I have AWS certification experience." -> AWS cert UNVERIFIED', () => {
    const e = ev({ summary: 'I have AWS certification experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
});

describe('Mission016A — confirmed violation 3: bare-skill grounding is predicate-level', () => {
  it('"I do not hold AWS certification and know AWS" -> cert CONTRADICTED, AWS skill SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification and know AWS' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('AWS skill', e).assessment).toBe('supported');
  });

  it('"I use AWS and hold PMP certification" -> AWS skill SUPPORTED (cert mention does not block skill)', () => {
    const e = ev({ summary: 'I use AWS and hold PMP certification.' });
    expect(assessClaim('AWS', e).assessment).toBe('supported');
  });

  it('category isolation preserved: "I have Python experience." does not ground bare skill "Python"', () => {
    const e = ev({ summary: 'I have Python experience.' });
    expect(assessClaim('Python', e).assessment).toBe('unverified');
  });

  it('"I use AWS certification management software." does not ground bare skill "AWS"', () => {
    const e = ev({ summary: 'I use AWS certification management software.' });
    expect(assessClaim('AWS', e).assessment).toBe('unverified');
  });
});
