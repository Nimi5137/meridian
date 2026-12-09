import { describe, expect, it } from 'vitest';
import {
  assessClaim,
  assessRequirement,
  buildCandidateEvidence,
  extractRequirements,
  type CandidateEvidence,
  type ExtractedRequirement,
} from '../src/lib/jobs/match';

function ev(
  profile: Record<string, unknown>,
  careerEntries: Record<string, unknown>[] = [],
): CandidateEvidence {
  return buildCandidateEvidence({ profile, careerEntries });
}

/** Extract the single requirement from a one-sentence description. */
function one(description: string): ExtractedRequirement {
  const reqs = extractRequirements(description);
  expect(reqs.length).toBe(1);
  return reqs[0];
}

/**
 * Mission 06 — DEFECT A: separate qualification text from years / level context.
 *
 * extractRequirements() must isolate the qualification in `text` (e.g.
 * "AWS experience"), keep the numeric-years or proficiency-level context in
 * `context` (e.g. "5 years" / "proficient"), and preserve the exact source
 * sentence in `quote`. No context may be silently discarded. The assessment
 * must NOT report the full requirement as fully supported merely because the
 * base qualification is supported — unverifiable context downgrades
 * conservatively to UNVERIFIED.
 */
describe('Mission06 — Defect A: qualification text is isolated from context', () => {
  it('case 1: "Must have 5 years of AWS experience." separates text / context / quote', () => {
    const r = one('Must have 5 years of AWS experience.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('AWS experience');
    expect(r.context).toBe('5 years');
    expect(r.quote).toBe('Must have 5 years of AWS experience.');
  });

  it('case 2: "At least 3 years of Python experience required." separates text / context', () => {
    const r = one('At least 3 years of Python experience required.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('Python experience');
    expect(r.context).toBe('3 years');
    expect(r.quote).toBe('At least 3 years of Python experience required.');
  });

  it('case 3: "Must be proficient in SQL." isolates SQL and captures the level', () => {
    const r = one('Must be proficient in SQL.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('skill');
    expect(r.text).toBe('SQL');
    expect(r.context).toBe('proficient');
    expect(r.quote).toBe('Must be proficient in SQL.');
  });

  it('proficiency-level context is separated for a level-qualified experience', () => {
    const r = one('Must have advanced AWS experience.');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('AWS experience');
    expect(r.context).toBe('advanced');
  });

  it('no context is silently discarded: years and level both appear in context', () => {
    const r = one('Must have 5 years of advanced AWS experience.');
    expect(r.text).toBe('AWS experience');
    expect(r.context).toContain('5 years');
    expect(r.context).toContain('advanced');
    expect(r.quote).toBe('Must have 5 years of advanced AWS experience.');
  });
});

describe('Mission06 — Defect A: assessment does not over-claim unverifiable context', () => {
  it('case 4: AWS experience WITHOUT evidence of five years is NOT fully supported', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(r, ev({ summary: 'I have AWS experience.' }));
    // The qualification is present, but the "5 years" context is unverified.
    expect(result.assessment).not.toBe('supported');
    expect(result.assessment).toBe('unverified');
  });

  it('case 5: explicit evidence of five years satisfies the years context', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of AWS experience.' }),
    );
    expect(result.assessment).toBe('supported');
  });

  it('a generic experience statement does not satisfy a years requirement', () => {
    const r = one('Must have 3 years of Python experience.');
    expect(
      assessRequirement(r, ev({ summary: 'I have Python experience.' })).assessment,
    ).toBe('unverified');
  });

  it('years evidence for a different subject does not satisfy the requirement', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of Python experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('proficiency-level context is verified against the subject in the evidence', () => {
    const r = one('Must have advanced AWS experience.');
    expect(
      assessRequirement(r, ev({ summary: 'I have AWS experience.' })).assessment,
    ).toBe('unverified');
    expect(
      assessRequirement(
        r,
        ev({ summary: 'I have advanced AWS experience.' }),
      ).assessment,
    ).toBe('supported');
  });

  it('a contradicted qualification stays contradicted despite unverifiable context', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I do not have AWS experience.' }),
    );
    expect(result.assessment).toBe('contradicted');
  });
});

/**
 * Mission 06 — DEFECT B: explicit BE-verb certification denials must contradict.
 *
 * "I wasn't/was not/am not certified in AWS." negates the possession of the
 * AWS certification, so it must CONTRADICTED that claim. Positive and negative
 * evidence about the same claim cancels to UNVERIFIED. A denial of certification
 * must NOT contaminate experience/proficiency, and a positive certification
 * must NOT be suppressed by an unrelated experience/proficiency denial.
 */
describe('Mission06 — Defect B: BE-verb certification denials contradict', () => {
  const certDenials = [
    "I wasn't certified in AWS.",
    'I was not certified in AWS.',
    'I am not certified in AWS.',
  ];

  it('every BE-verb certification denial contradicts the certification claim', () => {
    for (const summary of certDenials) {
      const e = ev({ summary });
      expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    }
  });

  it('a positive and a negative about the same certification cancel to UNVERIFIED', () => {
    const e = ev({
      summary: 'I hold AWS certification. I was not certified in AWS.',
    });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('a cert denial does NOT contradict AWS experience or AWS proficiency', () => {
    const e = ev({ summary: 'I am not certified in AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
    expect(assessClaim('AWS proficiency', e).assessment).toBe('unverified');
  });

  it('a positive certification is not suppressed by an unrelated experience denial', () => {
    const e = ev({ summary: 'I hold AWS certification. I do not have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });
});

/**
 * Required regression matrix: positive/negative evidence for different claims
 * stays independent (no cross-category / cross-subject contamination).
 */
describe('Mission06 — required regression matrix: independent per-claim status', () => {
  it('"I do not have AWS experience." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: 'I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"I use AWS. I do not have AWS experience." -> CONTRADICTED', () => {
    const e = ev({ summary: 'I use AWS. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"I hold AWS certification. I do not have AWS experience." -> cert SUPPORTED / exp CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification. I do not have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"I have Python experience. I do not have AWS experience." -> Python SUPPORTED / AWS exp CONTRADICTED', () => {
    const e = ev({ summary: 'I have Python experience. I do not have AWS experience.' });
    expect(assessClaim('Python experience', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"I have AWS experience. I do not have AWS experience." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('"I do not hold AWS certification and have AWS experience." -> cert CONTRADICTED / exp SUPPORTED', () => {
    const e = ev({ summary: 'I do not hold AWS certification and have AWS experience.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('"I have AWS experience. I do not have AWS certification." -> exp SUPPORTED / cert CONTRADICTED', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS certification.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"I hold AWS certification and do not have AWS proficiency." -> cert SUPPORTED / proficiency CONTRADICTED', () => {
    const e = ev({ summary: 'I hold AWS certification and do not have AWS proficiency.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS proficiency', e).assessment).toBe('contradicted');
  });
});
