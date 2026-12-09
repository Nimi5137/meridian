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
 * Mission 06 — ROUND 5: Defect — predicate-level years context.
 *
 * evidenceHasYearsForSubject() previously verified years of experience by
 * checking whether the required subject and the year count occurred anywhere in
 * the same evidence statement. That permitted years associated with one skill to
 * be attributed to another (e.g. "I have 5 years of Python experience and AWS
 * experience" falsely satisfying a 5-year AWS requirement).
 *
 * The fix requires a SINGLE predicate to govern the complete required subject
 * AND carry the years duration in the same conjunct segment of its object span.
 * Years attached to another subject, in another predicate, or in an unrelated
 * clause never satisfy the requirement.
 */
describe('Mission06 — Round 5: years context is predicate-level and subject-specific', () => {
  it('A: 5 years AWS + "I have 5 years of AWS experience." -> SUPPORTED', () => {
    const r = one('Must have 5 years of AWS experience.');
    expect(r.context).toBe('5 years');
    const result = assessRequirement(r, ev({ summary: 'I have 5 years of AWS experience.' }));
    expect(result.assessment).toBe('supported');
  });

  it('B: 5 years AWS + "I have 5 years of Python experience and AWS experience." -> UNVERIFIED', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of Python experience and AWS experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('C: 5 years AWS + separate sentences -> UNVERIFIED', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of Python experience. I have AWS experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('D: 5 years AWS + "I have 5 years of AWS certification training." -> UNVERIFIED (work experience)', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of AWS certification training.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('E: 5 years AWS + "I have 3 years of AWS experience." -> UNVERIFIED (insufficient duration)', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(r, ev({ summary: 'I have 3 years of AWS experience.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('F: 5 years AWS and Python + both 5 years -> SUPPORTED', () => {
    const r = one('Must have 5 years of AWS and Python experience.');
    expect(r.context).toBe('5 years');
    const result = assessRequirement(
      r,
      ev({
        summary: 'I have 5 years of AWS experience. I have 5 years of Python experience.',
      }),
    );
    expect(result.assessment).toBe('supported');
  });

  it('G: 5 years AWS and Python + AWS 5 years, Python 2 years -> UNVERIFIED', () => {
    const r = one('Must have 5 years of AWS and Python experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of AWS experience. I have 2 years of Python experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('H: 5 years AWS + "I do not have AWS experience." -> CONTRADICTED', () => {
    const r = one('Must have 5 years of AWS experience.');
    const result = assessRequirement(r, ev({ summary: 'I do not have AWS experience.' }));
    expect(result.assessment).toBe('contradicted');
  });

  it('I: AWS experience + positive/negative conflict -> UNVERIFIED', () => {
    const e = ev({ summary: 'I have AWS experience. I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });
});

/**
 * Adversarial: multiple skills in one sentence, conjunctions, separate
 * predicates, unrelated duration mentions, and natural equivalent constructions.
 */
describe('Mission06 — Round 5: years-context adversarial isolation', () => {
  const aws5 = () => one('Must have 5 years of AWS experience.');

  it('years in a later conjunct do not attach to an earlier subject', () => {
    // "AWS experience and 5 years of Python experience" — the years attach to
    // Python, not AWS.
    const r = aws5();
    const result = assessRequirement(
      r,
      ev({ summary: 'I have AWS experience and 5 years of Python experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('a generic "5 years of experience" does not satisfy a subject-specific requirement', () => {
    const r = aws5();
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of experience and AWS experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('years in a separate predicate/clause do not satisfy the requirement', () => {
    const r = aws5();
    const result = assessRequirement(
      r,
      ev({ summary: 'I have AWS experience. I worked for 5 years.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('a different duration for the same subject does not satisfy the requirement', () => {
    const r = aws5();
    expect(
      assessRequirement(r, ev({ summary: 'I have 4 years of AWS experience.' })).assessment,
    ).toBe('unverified');
  });

  it('natural equivalent constructions preserve valid association', () => {
    const r = aws5();
    expect(
      assessRequirement(r, ev({ summary: 'I have 5 years of experience with AWS.' })).assessment,
    ).toBe('supported');
    expect(
      assessRequirement(r, ev({ summary: 'I have AWS experience for 5 years.' })).assessment,
    ).toBe('supported');
    expect(
      assessRequirement(r, ev({ summary: 'I have been working with AWS for 5 years.' }))
        .assessment,
    ).toBe('supported');
  });

  it('years attach only to the first conjunct of a shared construction', () => {
    // "5 years of AWS experience and Python experience" — the years clearly
    // attach to AWS; Python is a separate conjunct without its own duration.
    const r = aws5();
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of AWS experience and Python experience.' }),
    );
    expect(result.assessment).toBe('supported');
    // The same evidence does NOT satisfy a 5-year Python requirement.
    const py = one('Must have 5 years of Python experience.');
    const pyResult = assessRequirement(
      py,
      ev({ summary: 'I have 5 years of AWS experience and Python experience.' }),
    );
    expect(pyResult.assessment).toBe('unverified');
  });

  it('a positive and a denial of the same years claim conflict -> UNVERIFIED', () => {
    const r = aws5();
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of AWS experience. I do not have 5 years of AWS experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('years for one subject do not contradict a years requirement for another', () => {
    const r = aws5();
    const result = assessRequirement(
      r,
      ev({ summary: 'I do not have 5 years of Python experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('a compound requirement is not supported when one component lacks the duration', () => {
    const r = one('Must have 5 years of AWS and Python experience.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have 5 years of AWS experience. I have Python experience.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('years context does not leak across independent claims', () => {
    const r = aws5();
    // A proficiency claim about AWS is unaffected by the years context of an
    // experience requirement.
    const e = ev({ summary: 'I am proficient in AWS.' });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('supported');
    expect(assessRequirement(r, e).assessment).toBe('unverified');
  });
});
