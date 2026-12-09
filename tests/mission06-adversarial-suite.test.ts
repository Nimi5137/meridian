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
 * Mission 06 — ADVERSARIAL SUITE (dimensions A–H).
 *
 * FRESH REBUILD (new implementation, not a correction of the lost 06ZC code).
 * Every case invokes the EXPORTED PRODUCTION assessClaim() through
 * buildCandidateEvidence; none test internal helpers.
 *
 * Dimensions:
 *   A. positive evidence
 *   B. negative evidence
 *   C. conflict (positive + negative)
 *   D. scope (sentence / clause / pronouns / punctuation / lists)
 *   E. category isolation
 *   F. provenance (summary / work experience / skills / education /
 *      certifications / licenses / multi-field conflict)
 *   G. false positives
 *   H. regression
 */

// -----------------------------------------------------------------------------
// A. POSITIVE EVIDENCE
// -----------------------------------------------------------------------------
describe('A. positive evidence', () => {
  it('A01. "I have AWS experience." -> AWS experience SUPPORTED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I have AWS experience.' })).assessment).toBe('supported');
  });
  it('A02. "I hold AWS certification." -> AWS certification SUPPORTED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I hold AWS certification.' })).assessment).toBe('supported');
  });
  it('A03. "I am proficient in AWS." -> AWS proficiency SUPPORTED', () => {
    expect(assessClaim('AWS proficiency', ev({ summary: 'I am proficient in AWS.' })).assessment).toBe('supported');
  });
  it('A04. "I worked with AWS." -> AWS experience SUPPORTED (work-relation verb)', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I worked with AWS.' })).assessment).toBe('supported');
  });
  it('A05. "I have a master degree." -> master degree SUPPORTED', () => {
    expect(assessClaim('master degree', ev({ summary: 'I have a master degree.' })).assessment).toBe('supported');
  });
  it('A06. "Python" vs "I use Python." -> SUPPORTED (bare skill)', () => {
    expect(assessClaim('Python', ev({ summary: 'I use Python.' })).assessment).toBe('supported');
  });
  it('A07. multi-token subject "Google Cloud Platform experience" vs full phrase -> SUPPORTED', () => {
    expect(assessClaim('Google Cloud Platform experience', ev({ summary: 'I have Google Cloud Platform experience.' })).assessment).toBe('supported');
  });
});

// -----------------------------------------------------------------------------
// B. NEGATIVE EVIDENCE (explicit exact-claim denial -> CONTRADICTED, no positive required)
// -----------------------------------------------------------------------------
describe('B. negative evidence', () => {
  it('B01. "I do not have AWS experience." -> CONTRADICTED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I do not have AWS experience.' })).assessment).toBe('contradicted');
  });
  it('B02. "I have no AWS experience." -> CONTRADICTED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I have no AWS experience.' })).assessment).toBe('contradicted');
  });
  it('B03. "I lack AWS experience." -> CONTRADICTED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I lack AWS experience.' })).assessment).toBe('contradicted');
  });
  it('B04. "I do not hold AWS certification." -> CONTRADICTED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I do not hold AWS certification.' })).assessment).toBe('contradicted');
  });
  it('B05. "I am not proficient in AWS." -> CONTRADICTED', () => {
    expect(assessClaim('AWS proficiency', ev({ summary: 'I am not proficient in AWS.' })).assessment).toBe('contradicted');
  });
  it('B06. "I do not know Python." -> Python CONTRADICTED (bare skill)', () => {
    expect(assessClaim('Python', ev({ summary: 'I do not know Python.' })).assessment).toBe('contradicted');
  });
  it('B07. "I have never used Python." -> Python CONTRADICTED', () => {
    expect(assessClaim('Python', ev({ summary: 'I have never used Python.' })).assessment).toBe('contradicted');
  });
  it('B08. lone denial needs NO positive predicate anywhere -> CONTRADICTED', () => {
    // No positive evidence at all; the claim is not established (not contradicted).
    expect(assessClaim('AWS experience', ev({ summary: 'I do not have AWS experience.' })).assessment).toBe('contradicted');
  });
});

// -----------------------------------------------------------------------------
// C. CONFLICT (same exact claim, both genuine positive + genuine negative -> UNVERIFIED)
// -----------------------------------------------------------------------------
describe('C. conflict (positive + negative on exact claim)', () => {
  it('C01. "I have AWS experience. I do not have AWS experience." -> UNVERIFIED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I have AWS experience. I do not have AWS experience.' })).assessment).toBe('unverified');
  });
  it('C02. "I hold AWS certification. I do not hold AWS certification." -> UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I hold AWS certification. I do not hold AWS certification.' })).assessment).toBe('unverified');
  });
  it('C03. "I am proficient in AWS. I am not proficient in AWS." -> UNVERIFIED', () => {
    expect(assessClaim('AWS proficiency', ev({ summary: 'I am proficient in AWS. I am not proficient in AWS.' })).assessment).toBe('unverified');
  });
  it('C04. conflict only when POSITIVE is genuine (use is not genuine) -> CONTRADICTED', () => {
    // "I use AWS" is not a genuine experience positive, so no conflict -> CONTRADICTED.
    expect(assessClaim('AWS experience', ev({ summary: 'I use AWS. I do not have AWS experience.' })).assessment).toBe('contradicted');
  });
  it('C05. conflict only when positive is a true possession (training is not) -> CONTRADICTED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I have AWS certification training. I do not hold AWS certification.' })).assessment).toBe('contradicted');
  });
});

// -----------------------------------------------------------------------------
// D. SCOPE (sentence / clause / pronouns / punctuation / lists)
// -----------------------------------------------------------------------------
describe('D. scope boundaries', () => {
  it('D01. sentence boundary: denial in one sentence does not affect another subject', () => {
    // "Python" positive in sentence 1, "AWS" denial in sentence 2 -> AWS CONTRADICTED, Python SUPPORTED.
    const e = ev({ summary: 'I have Python experience. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
    expect(assessClaim('Python experience', e).assessment).toBe('supported');
  });
  it('D02. clause boundary: comma-separated independent clauses stay isolated', () => {
    const e = ev({ summary: 'I hold AWS certification, but I do not hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('contradicted');
  });
  it('D03. punctuation: semicolon-separated clauses stay isolated', () => {
    const e = ev({ summary: 'I hold AWS certification; I do not hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('contradicted');
  });
  it('D04. list: "I hold AWS and PMP certifications." -> both SUPPORTED', () => {
    const e = ev({ summary: 'I hold AWS and PMP certifications.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });
  it('D05. list with denial: "I hold AWS and PMP certifications, but not Azure." -> Azure CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS and PMP certifications, but not Azure certification.' });
    expect(assessClaim('Azure certification', e).assessment).toBe('contradicted');
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });
  it('D06. parenthetical negation: "I do not, in fact, hold AWS certification." -> CONTRADICTED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I do not, in fact, hold AWS certification.' })).assessment).toBe('contradicted');
  });
  it('D07. pronoun subject "I" carries the predicate (first-person, not third-party)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I hold AWS certification.' })).assessment).toBe('supported');
  });
  it('D08. contraction scope: "do not hold AWS and hold PMP" -> AWS CONTRADICTED, PMP SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification and hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });
});

// -----------------------------------------------------------------------------
// E. CATEGORY ISOLATION (possession vs experience vs proficiency vs education)
// -----------------------------------------------------------------------------
describe('E. category isolation', () => {
  it('E01. experience positive does NOT support certification -> UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I have AWS experience.' })).assessment).toBe('unverified');
  });
  it('E02. certification positive does NOT support experience -> UNVERIFIED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I hold AWS certification.' })).assessment).toBe('unverified');
  });
  it('E03. certification positive does NOT support proficiency -> UNVERIFIED', () => {
    expect(assessClaim('AWS proficiency', ev({ summary: 'I hold AWS certification.' })).assessment).toBe('unverified');
  });
  it('E04. experience positive does NOT support proficiency -> UNVERIFIED', () => {
    expect(assessClaim('AWS proficiency', ev({ summary: 'I have AWS experience.' })).assessment).toBe('unverified');
  });
  it('E05. proficiency positive does NOT support experience -> UNVERIFIED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I am proficient in AWS.' })).assessment).toBe('unverified');
  });
  it('E06. certification denial does NOT contradict experience -> experience SUPPORTED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I do not hold AWS certification, but I have AWS experience.' })).assessment).toBe('supported');
  });
  it('E07. experience denial does NOT contradict certification -> certification CONTRADICTED only if denied', () => {
    // No cert denial here; cert is UNVERIFIED (experience denial doesn't touch it).
    expect(assessClaim('AWS certification', ev({ summary: 'I do not have AWS experience.' })).assessment).toBe('unverified');
  });
  it('E08. proficiency denial does NOT contradict experience -> experience UNVERIFIED', () => {
    expect(assessClaim('AWS experience', ev({ summary: 'I am not proficient in AWS.' })).assessment).toBe('unverified');
  });
  it('E09. education is isolated from certification', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I have a master degree.' })).assessment).toBe('unverified');
  });
});

// -----------------------------------------------------------------------------
// F. PROVENANCE (field-level origin: summary / skills / certifications / education / career entries)
// -----------------------------------------------------------------------------
describe('F. provenance', () => {
  it('F01. summary field grounds the claim', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I hold AWS certification.' })).assessment).toBe('supported');
  });
  it('F02. skills field grounds a bare skill', () => {
    expect(assessClaim('Python', ev({ skills: 'I use Python.' })).assessment).toBe('supported');
  });
  it('F03. certifications field grounds a certification', () => {
    expect(assessClaim('AWS certification', ev({ certifications: 'I hold AWS certification.' })).assessment).toBe('supported');
  });
  it('F04. education field grounds an education claim', () => {
    expect(assessClaim('master degree', ev({ education: 'I have a master degree.' })).assessment).toBe('supported');
  });
  it('F05. career entry (experience kind) grounds experience', () => {
    const e = ev({}, [{ kind: 'experience', title: 'AWS Engineer', description: 'I have AWS experience.' }]);
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });
  it('F06. career entry (certification kind) grounds certification', () => {
    const e = ev({}, [{ kind: 'certification', title: 'AWS Cert', description: 'I hold AWS certification.' }]);
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
  });
  it('F07. multi-field conflict: cert in summary, cert denied in skills -> UNVERIFIED (conflict)', () => {
    const e = ev({ summary: 'I hold AWS certification.', skills: 'I do not hold AWS certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
  it('F08. multi-field isolation: cert in summary, experience denied in skills -> cert SUPPORTED, exp CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification.', skills: 'I do not have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });
  it('F09. provenance is preserved in rationale (mentions the field)', () => {
    const r = assessClaim('AWS certification', ev({ summary: 'I hold AWS certification.' }));
    expect(r.rationale).toContain('summary');
  });
  it('F10. license field grounds a license/certification claim', () => {
    expect(assessClaim('AWS certification', ev({ licenses: 'I hold AWS certification.' })).assessment).toBe('supported');
  });
});

// -----------------------------------------------------------------------------
// G. FALSE POSITIVES (things that must NOT be treated as qualifications)
// -----------------------------------------------------------------------------
describe('G. false positives', () => {
  it('G01. "I use AWS certification management software." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I use AWS certification management software.' })).assessment).toBe('unverified');
  });
  it('G02. "I am studying AWS certification requirements." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I am studying AWS certification requirements.' })).assessment).toBe('unverified');
  });
  it('G03. "I help candidates prepare for AWS certification." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I help candidates prepare for AWS certification.' })).assessment).toBe('unverified');
  });
  it('G04. "I am familiar with AWS certification programs." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I am familiar with AWS certification programs.' })).assessment).toBe('unverified');
  });
  it('G05. "I have experience implementing AWS certification workflows." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I have experience implementing AWS certification workflows.' })).assessment).toBe('unverified');
  });
  it('G06. "I am interested in obtaining AWS certification." -> AWS certification UNVERIFIED (intent)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I am interested in obtaining AWS certification.' })).assessment).toBe('unverified');
  });
  it('G07. "I plan to pursue AWS certification." -> AWS certification UNVERIFIED (intent)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I plan to pursue AWS certification.' })).assessment).toBe('unverified');
  });
  it('G08. "I am preparing to take the AWS certification exam." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I am preparing to take the AWS certification exam.' })).assessment).toBe('unverified');
  });
  it('G09. "I teach AWS certification courses." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I teach AWS certification courses.' })).assessment).toBe('unverified');
  });
  it('G10. "My colleague holds AWS certification." -> AWS certification UNVERIFIED (third-party)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'My colleague holds AWS certification.' })).assessment).toBe('unverified');
  });
  it('G11. "My team holds AWS certification." -> AWS certification UNVERIFIED (third-party)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'My team holds AWS certification.' })).assessment).toBe('unverified');
  });
  it('G12. "I manage a team of AWS-certified engineers." -> AWS certification UNVERIFIED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I manage a team of AWS-certified engineers.' })).assessment).toBe('unverified');
  });
  it('G13. "I hold PMP certification and use AWS." -> AWS certification UNVERIFIED, PMP SUPPORTED', () => {
    const e = ev({ summary: 'I hold PMP certification and use AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });
  it('G14. "Perhaps I hold AWS certification." -> AWS certification UNVERIFIED (hedge)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'Perhaps I hold AWS certification.' })).assessment).toBe('unverified');
  });
  it('G15. "Maybe I have AWS certification." -> AWS certification UNVERIFIED (hedge)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'Maybe I have AWS certification.' })).assessment).toBe('unverified');
  });
  it('G16. "I might hold AWS certification." -> AWS certification UNVERIFIED (hedge)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I might hold AWS certification.' })).assessment).toBe('unverified');
  });
  it('G17. "I will obtain AWS certification." -> AWS certification UNVERIFIED (future)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I will obtain AWS certification.' })).assessment).toBe('unverified');
  });
  it('G18. "I want to obtain AWS certification." -> AWS certification UNVERIFIED (intent)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I want to obtain AWS certification.' })).assessment).toBe('unverified');
  });
  it('G19. "I have AWS certification experience." -> AWS certification UNVERIFIED (not possession)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I have AWS certification experience.' })).assessment).toBe('unverified');
  });
  it('G20. "I have AWS certification training." -> AWS certification UNVERIFIED (not possession)', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I have AWS certification training.' })).assessment).toBe('unverified');
  });
});

// -----------------------------------------------------------------------------
// H. REGRESSION (stability of canonical + compound behavior)
// -----------------------------------------------------------------------------
describe('H. regression', () => {
  it('H01. alias "K8s experience" vs "I have Kubernetes experience." -> EQUIVALENT', () => {
    expect(supported(assessClaim('K8s experience', ev({ summary: 'I have Kubernetes experience.' })).assessment)).toBe(true);
  });
  it('H02. multi-token subject completeness: "Google Cloud Platform certification" vs "I hold Google certification." -> NOT SUPPORTED', () => {
    expect(notSupported(assessClaim('Google Cloud Platform certification', ev({ summary: 'I hold Google certification.' })).assessment)).toBe(true);
  });
  it('H03. genuine credential phrasing "I hold the AWS Certified Solutions Architect credential." -> SUPPORTED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I hold the AWS Certified Solutions Architect credential.' })).assessment).toBe('supported');
  });
  it('H04. genuine credential phrasing "I am certified as an AWS Solutions Architect." -> SUPPORTED', () => {
    expect(assessClaim('AWS certification', ev({ summary: 'I am certified as an AWS Solutions Architect.' })).assessment).toBe('supported');
  });
  it('H05. genuine credential phrasing "I obtained the AWS Certified Solutions Architect certification in 2024." -> SUPPORTED', () => {
    expect(assessClaim('AWS certification', ev({ certifications: 'I obtained the AWS Certified Solutions Architect certification in 2024.' })).assessment).toBe('supported');
  });
  it('H06. compound claim "I hold AWS and PMP certifications." -> both SUPPORTED', () => {
    const e = ev({ summary: 'I hold AWS and PMP certifications.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('supported');
  });
  it('H07. compound claim with denial: "I hold AWS but not PMP" -> AWS SUPPORTED, PMP CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification but do not hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('contradicted');
  });
  it('H08. separate sentences: AWS supported, PMP contradicted', () => {
    const e = ev({ summary: 'I hold AWS certification. I do not hold PMP certification.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('PMP certification', e).assessment).toBe('contradicted');
  });
  it('H09. "I have AWS experience and do not hold AWS certification." -> exp SUPPORTED, cert CONTRADICTED', () => {
    const e = ev({ summary: 'I have AWS experience and do not hold AWS certification.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });
  it('H10. "I do not hold AWS certification and have AWS experience." -> cert CONTRADICTED, exp SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification and have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });
  it('H11. "I hold AWS certification and am not proficient in AWS." -> cert SUPPORTED, proficiency CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification and am not proficient in AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS proficiency', e).assessment).toBe('contradicted');
  });
  it('H12. determinism: same input twice yields the same status', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS experience.' });
    const a = assessClaim('AWS experience', e).assessment;
    const b = assessClaim('AWS experience', e).assessment;
    expect(a).toBe(b);
    expect(a).toBe('unverified');
  });
});
