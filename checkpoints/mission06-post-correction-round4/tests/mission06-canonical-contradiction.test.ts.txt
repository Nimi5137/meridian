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

const supported = (a: string) => a === 'supported' || a === 'equivalent';
const notSupported = (a: string) => a !== 'supported' && a !== 'equivalent';

/**
 * Mission 06 — FRESH REBUILD canonical contradiction semantics.
 *
 * This is a NEW implementation (not a correction of the lost 06ZC code). It
 * implements the campaign's MANDATORY contradiction semantics:
 *   - an explicit, unambiguous negative statement about the exact claim ->
 *     CONTRADICTED, even with NO positive evidence anywhere;
 *   - a positive statement about ANOTHER category must neither be required for
 *     nor create contradiction;
 *   - positive and negative evidence are assessed INDEPENDENTLY per claim;
 *   - the same exact claim with BOTH genuine positive + genuine negative ->
 *     UNVERIFIED;
 *   - different claims/categories must NOT contaminate.
 *
 * Every case invokes the EXPORTED PRODUCTION assessClaim() through
 * buildCandidateEvidence; none test internal helpers.
 */
describe('Mission06 — canonical contradiction semantics (13 mandatory examples)', () => {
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

  it('4. "I hold AWS certification. I do not have AWS experience." -> cert SUPPORTED (positive is independent)', () => {
    const e = ev({ summary: 'I hold AWS certification. I do not have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });

  it('5. "I have Python experience. I do not have AWS experience." -> Python SUPPORTED, AWS CONTRADICTED', () => {
    const e = ev({ summary: 'I have Python experience. I do not have AWS experience.' });
    expect(assessClaim('Python experience', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('6. "I have Python experience. I do not have AWS experience." -> Python SUPPORTED (cross-category isolation)', () => {
    const e = ev({ summary: 'I have Python experience. I do not have AWS experience.' });
    expect(assessClaim('Python experience', e).assessment).toBe('supported');
  });

  it('7. "I have AWS experience. I do not have AWS experience." -> UNVERIFIED (both genuine)', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('8. "I do not hold AWS certification and have AWS experience." -> cert CONTRADICTED, exp SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification and have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('9. "I do not hold AWS certification and have AWS experience." -> exp SUPPORTED (denial of cert does not negate experience)', () => {
    const e = ev({ summary: 'I do not hold AWS certification and have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('10. "I have AWS experience and do not hold AWS certification." -> exp SUPPORTED, cert CONTRADICTED', () => {
    const e = ev({ summary: 'I have AWS experience and do not hold AWS certification.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('11. "I have AWS experience and do not hold AWS certification." -> cert CONTRADICTED (exp does not imply cert)', () => {
    const e = ev({ summary: 'I have AWS experience and do not hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('12. "I hold AWS certification and am not proficient in AWS." -> cert SUPPORTED, proficiency CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification and am not proficient in AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS proficiency', e).assessment).toBe('contradicted');
  });

  it('13. "I hold AWS certification and am not proficient in AWS." -> proficiency CONTRADICTED (cert does not imply proficiency)', () => {
    const e = ev({ summary: 'I hold AWS certification and am not proficient in AWS.' });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('contradicted');
  });
});

/**
 * A lone explicit experience denial is CONTRADICTED (mandatory). The recovered
 * 06ZC tests incorrectly expected UNVERIFIED here — see SEMANTIC_DECISIONS.md.
 */
describe('Mission06 — corrected: lone explicit denial is CONTRADICTED', () => {
  it('C1. "I have no AWS experience." -> CONTRADICTED (corrected from old UNVERIFIED)', () => {
    const e = ev({ summary: 'I have no AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('C2. "I lack AWS experience." -> CONTRADICTED (corrected from old UNVERIFIED)', () => {
    const e = ev({ summary: 'I lack AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('C3. "I do not have AWS experience." (skills field) -> CONTRADICTED', () => {
    const e = ev({ skills: 'I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('C4. "I am not experienced in AWS." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I am not experienced in AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('C5. lone certification denial "I do not hold AWS certification." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('C6. lone proficiency denial "I am not proficient in AWS." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I am not proficient in AWS.' });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('contradicted');
  });
});

/**
 * Corrected: a positive about ANOTHER category is NOT required to produce
 * contradiction. The old tests wrongly required a positive to upgrade a
 * denial; the new semantics make the denial self-sufficient.
 */
describe('Mission06 — corrected: denial is self-sufficient (no positive predicate required)', () => {
  it('D1. "I use AWS. I do not have AWS experience." -> CONTRADICTED (not gated on a positive)', () => {
    const e = ev({ summary: 'I use AWS. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('D2. "I have AWS certification training. I do not have AWS experience." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I have AWS certification training. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('D3. "I am studying AWS certification requirements. I do not have AWS experience." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I am studying AWS certification requirements. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });
});

/**
 * Corrected: a positive about another SUBJECT must NOT contaminate. The old
 * tests encoded cross-subject dependencies.
 */
describe('Mission06 — corrected: cross-subject isolation (no contamination)', () => {
  it('S1. "I have Python experience. I do not have AWS experience." -> AWS CONTRADICTED', () => {
    const e = ev({ summary: 'I have Python experience. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('S2. "I have Python experience." alone -> AWS experience UNVERIFIED (no cross-contamination)', () => {
    const e = ev({ summary: 'I have Python experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('S3. "I hold PMP certification." alone -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: 'I hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
});

/**
 * Corrected: a genuine positive + genuine negative about the EXACT SAME claim
 * is UNVERIFIED (conflict), NOT CONTRADICTED.
 */
describe('Mission06 — corrected: exact-claim conflict is UNVERIFIED', () => {
  it('K1. "I have AWS experience. I do not have AWS experience." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('K2. "I hold AWS certification. I do not hold AWS certification." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I hold AWS certification. I do not hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('K3. "I am proficient in AWS. I am not proficient in AWS." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I am proficient in AWS. I am not proficient in AWS.' });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('unverified');
  });
});

describe('Mission06 — positive grounding still works', () => {
  it('P1. "I have AWS experience." -> AWS experience SUPPORTED', () => {
    const e = ev({ summary: 'I have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('P2. "I hold AWS certification." -> AWS certification SUPPORTED', () => {
    const e = ev({ summary: 'I hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });

  it('P3. "I worked with AWS." -> AWS experience SUPPORTED', () => {
    const e = ev({ summary: 'I worked with AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('P4. "I work with AWS." -> AWS experience SUPPORTED', () => {
    const e = ev({ summary: 'I work with AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('P5. "I have a master degree." -> master degree SUPPORTED', () => {
    const e = ev({ summary: 'I have a master degree.' });
    expect(assessClaim('master degree', e).assessment).toBe('supported');
  });

  it('P6. "I have a bachelor degree in Computer Science." -> bachelor degree SUPPORTED', () => {
    const e = ev({ summary: 'I have a bachelor degree in Computer Science.' });
    expect(assessClaim('bachelor degree', e).assessment).toBe('supported');
  });
});

describe('Mission06 — genuine-positive gating (non-genuine positives do not upgrade)', () => {
  it('G1. "I use AWS." alone -> AWS certification UNVERIFIED (use != possess)', () => {
    const e = ev({ summary: 'I use AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G2. "I use AWS and hold a PMP certification." -> AWS certification UNVERIFIED, PMP SUPPORTED', () => {
    const e = ev({ summary: 'I use AWS and hold a PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });

  it('G3. "I have AWS certification experience." -> AWS certification UNVERIFIED (not possession)', () => {
    const e = ev({ summary: 'I have AWS certification experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G4. "I have AWS certification training." -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: 'I have AWS certification training.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G5. "I am studying AWS certification requirements." -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: 'I am studying AWS certification requirements.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G6. "I plan to obtain AWS certification." -> AWS certification UNVERIFIED (intent)', () => {
    const e = ev({ summary: 'I plan to obtain AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G7. "I want to obtain AWS certification." -> AWS certification UNVERIFIED (intent)', () => {
    const e = ev({ summary: 'I want to obtain AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G8. "I will obtain AWS certification." -> AWS certification UNVERIFIED (future)', () => {
    const e = ev({ summary: 'I will obtain AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G9. "Perhaps I hold AWS certification." -> AWS certification UNVERIFIED (hedge)', () => {
    const e = ev({ summary: 'Perhaps I hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G10. "Maybe I have AWS certification." -> AWS certification UNVERIFIED (hedge)', () => {
    const e = ev({ summary: 'Maybe I have AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('G11. "I might hold AWS certification." -> AWS certification UNVERIFIED (hedge)', () => {
    const e = ev({ summary: 'I might hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
});

describe('Mission06 — genuine credential phrasing (WB positives)', () => {
  it('WB13. "I hold the AWS Certified Solutions Architect credential." -> SUPPORTED', () => {
    const e = ev({ summary: 'I hold the AWS Certified Solutions Architect credential.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });

  it('WB14. "I am certified as an AWS Solutions Architect." -> SUPPORTED', () => {
    const e = ev({ summary: 'I am certified as an AWS Solutions Architect.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });

  it('WB15. "I hold an AWS certification." -> SUPPORTED', () => {
    const e = ev({ summary: 'I hold an AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });

  it('WB16. "I obtained the AWS Certified Solutions Architect certification in 2024." -> SUPPORTED', () => {
    const e = ev({ certifications: 'I obtained the AWS Certified Solutions Architect certification in 2024.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });
});

describe('Mission06 — third-party attribution is NOT a candidate qualification', () => {
  it('TP1. "My team holds AWS certification." -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: 'My team holds AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('TP2. "My colleague holds AWS certification." -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: 'My colleague holds AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('TP3. "I manage a team of AWS-certified engineers." -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: 'I manage a team of AWS-certified engineers.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
});

describe('Mission06 — category isolation (experience vs certification vs proficiency)', () => {
  it('CI1. "I have AWS experience." -> AWS certification UNVERIFIED (experience != cert)', () => {
    const e = ev({ summary: 'I have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('CI2. "I hold AWS certification." -> AWS experience UNVERIFIED (cert != experience)', () => {
    const e = ev({ summary: 'I hold AWS certification.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('CI3. "I hold AWS certification." -> AWS proficiency UNVERIFIED (cert != proficiency)', () => {
    const e = ev({ summary: 'I hold AWS certification.' });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('unverified');
  });

  it('CI4. "I have AWS experience." -> AWS proficiency UNVERIFIED (experience != proficiency)', () => {
    const e = ev({ summary: 'I have AWS experience.' });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('unverified');
  });

  it('CI5. "I am proficient in AWS." -> AWS experience UNVERIFIED (proficiency != experience)', () => {
    const e = ev({ summary: 'I am proficient in AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('CI6. "I am proficient in AWS." -> AWS proficiency SUPPORTED', () => {
    const e = ev({ summary: 'I am proficient in AWS.' });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('supported');
  });
});

describe('Mission06 — subject identity (multi-token completeness)', () => {
  it('SI1. "Google Cloud Platform certification" vs "I hold Google certification." -> NOT SUPPORTED', () => {
    const e = ev({ summary: 'I hold Google certification.' });
    expect(notSupported(assessClaim('Google Cloud Platform certification', e).assessment)).toBe(true);
  });

  it('SI2. "Google Cloud Platform experience" vs "I have Google Cloud Platform experience." -> SUPPORTED', () => {
    const e = ev({ summary: 'I have Google Cloud Platform experience.' });
    expect(assessClaim('Google Cloud Platform experience', e).assessment).toBe('supported');
  });

  it('SI3. "Google Cloud Platform certification" vs "I hold the Google Cloud Platform certification." -> SUPPORTED', () => {
    const e = ev({ summary: 'I hold the Google Cloud Platform certification.' });
    expect(assessClaim('Google Cloud Platform certification', e).assessment).toBe('supported');
  });

  it('SI4. alias "K8s experience" vs "I have Kubernetes experience." -> EQUIVALENT', () => {
    const e = ev({ summary: 'I have Kubernetes experience.' });
    expect(supported(assessClaim('K8s experience', e).assessment)).toBe(true);
  });
});

describe('Mission06 — compound claims and conjunctive denial', () => {
  it('CD1. "I hold AWS and PMP certifications." -> both SUPPORTED', () => {
    const e = ev({ summary: 'I hold AWS and PMP certifications.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });

  it('CD2. "I hold AWS certification, but I do not hold PMP certification." -> AWS SUPPORTED, PMP CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification, but I do not hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('contradicted');
  });

  it('CD3. separate sentences "I hold AWS certification. I do not hold PMP certification." -> AWS SUPPORTED, PMP CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification. I do not hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('contradicted');
  });

  it('CD4. "I do not hold AWS certification, but I have PMP certification." -> AWS CONTRADICTED, PMP SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification, but I have PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });

  it('CD5. contraction "hold AWS and do not hold PMP" -> AWS SUPPORTED, PMP CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification and do not hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('contradicted');
  });

  it('CD6. contraction "do not hold AWS and hold PMP" -> AWS CONTRADICTED, PMP SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification and hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });
});

describe('Mission06 — bare skill claims', () => {
  it('SK1. "Python" vs "I use Python." -> SUPPORTED', () => {
    const e = ev({ summary: 'I use Python.' });
    expect(assessClaim('Python', e).assessment).toBe('supported');
  });

  it('SK2. "Python" vs "I do not know Python." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I do not know Python.' });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });

  it('SK3. "Python" vs "I have never used Python." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I have never used Python.' });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });

  it('SK4. "Python" vs "I do not have AWS experience." -> UNVERIFIED (no cross-contamination)', () => {
    const e = ev({ summary: 'I do not have AWS experience.' });
    expect(assessClaim('Python', e).assessment).toBe('unverified');
  });
});
