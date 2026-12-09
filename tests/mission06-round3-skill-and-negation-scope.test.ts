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
 * Mission 06 — ROUND 3: Defect A — skill requirements must be assessable.
 *
 * Previously every `skill`-category requirement routed through
 * assessOneQualification(), which returned UNVERIFIED unconditionally, making it
 * impossible for an explicitly evidenced candidate to satisfy a mandatory skill
 * requirement. The skill path now distinguishes a general skill claim from a
 * proficiency-level claim and assesses each against the evidence.
 */
describe('Mission06 — Round 3 Defect A: skill requirements are assessable', () => {
  const sqlReq = () => one('Must be proficient in SQL.');

  it('case 1: "Must be proficient in SQL." + "I am proficient in SQL." -> SUPPORTED', () => {
    const r = sqlReq();
    expect(r.category).toBe('skill');
    expect(r.text).toBe('SQL');
    expect(r.context).toBe('proficient');
    const result = assessRequirement(r, ev({ summary: 'I am proficient in SQL.' }));
    expect(result.assessment).toBe('supported');
  });

  it('case 2: proficiency requirement + "I use SQL." -> UNVERIFIED (use is not proficiency)', () => {
    const r = sqlReq();
    const result = assessRequirement(r, ev({ summary: 'I use SQL.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('case 3: proficiency requirement + "I am not proficient in SQL." -> CONTRADICTED', () => {
    const r = sqlReq();
    const result = assessRequirement(r, ev({ summary: 'I am not proficient in SQL.' }));
    expect(result.assessment).toBe('contradicted');
  });

  it('case 4: proficiency requirement + pos/neg conflict -> UNVERIFIED', () => {
    const r = sqlReq();
    const result = assessRequirement(
      r,
      ev({ summary: 'I am proficient in SQL. I am not proficient in SQL.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('case 5: "Must have SQL skills." + "I use SQL." -> SUPPORTED (general skill)', () => {
    const r = one('Must have SQL skills.');
    expect(r.category).toBe('skill');
    // "skills" is a category marker, not a required subject token.
    expect(r.text).toBe('SQL skills');
    const result = assessRequirement(r, ev({ summary: 'I use SQL.' }));
    expect(result.assessment).toBe('supported');
  });

  it('case 6: a positive about a different skill does not satisfy the SQL requirement', () => {
    const r = sqlReq();
    const result = assessRequirement(r, ev({ summary: 'I am proficient in Python.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('case 7: a denial of a different skill does not contradict the SQL requirement', () => {
    const r = sqlReq();
    const result = assessRequirement(r, ev({ summary: 'I am not proficient in Python.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('proficiency evidence does not imply work experience or certification', () => {
    // Proficiency in SQL must not ground an experience or certification claim.
    const e = ev({ summary: 'I am proficient in SQL.' });
    expect(assessClaim('SQL experience', e).assessment).toBe('unverified');
    expect(assessClaim('SQL certification', e).assessment).toBe('unverified');
  });

  it('general skill use does not imply proficiency', () => {
    const e = ev({ summary: 'I use SQL.' });
    expect(assessClaim('SQL proficiency', e).assessment).toBe('unverified');
  });

  it('a bare skill claim is grounded by use and denied by an explicit denial', () => {
    expect(assessClaim('SQL', ev({ summary: 'I use SQL.' })).assessment).toBe('supported');
    expect(assessClaim('SQL', ev({ summary: 'I do not know SQL.' })).assessment).toBe(
      'contradicted',
    );
  });
});

/**
 * Mission 06 — ROUND 3: Defect B — negation scope distinguishes denial from
 * negative sentiment.
 *
 * A negated BE-verb predicate whose complement is an attitude/feeling/preference
 * term ("interested", "unhappy") expresses an attitude toward the object, not a
 * denial of the qualification. Such negations must NOT contradict the claim, and
 * the attitude predicate itself must NOT ground a positive. Direct BE-verb
 * qualification denials ("not experienced", "not certified") must still work.
 */
describe('Mission06 — Round 3 Defect B: negation scope distinguishes denial from sentiment', () => {
  it('case 1: "I am not experienced in AWS." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: 'I am not experienced in AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('case 2: "I do not have AWS experience." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: 'I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('case 3: "I am not interested in AWS experience." -> NOT CONTRADICTED (UNVERIFIED)', () => {
    const e = ev({ summary: 'I am not interested in AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).not.toBe('contradicted');
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('case 4: "I am unhappy with my AWS experience." -> NOT CONTRADICTED (UNVERIFIED)', () => {
    const e = ev({ summary: 'I am unhappy with my AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).not.toBe('contradicted');
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('case 5: "I have AWS experience. I am not interested in AWS experience." -> SUPPORTED', () => {
    const e = ev({
      summary: 'I have AWS experience. I am not interested in AWS experience.',
    });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('case 6: preserve direct BE-verb certification denial -> CONTRADICTED', () => {
    const e = ev({ summary: "I wasn't certified in AWS." });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('case 7: preserve exact-claim certification conflict -> UNVERIFIED', () => {
    const e = ev({ summary: 'I am certified in AWS. I am not certified in AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('case 8: preserve category independence', () => {
    const e = ev({ summary: 'I hold AWS certification. I am not experienced in AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('supported');
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('attitude predicates do not ground a positive for a qualification claim', () => {
    // "fond of / satisfied with / excited about" are attitudes, not qualifications.
    for (const summary of [
      'I am fond of AWS experience.',
      'I am satisfied with my AWS experience.',
      'I am excited about AWS experience.',
    ]) {
      const e = ev({ summary });
      expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
    }
  });

  it('an attitude denial does not contradict a proficiency claim', () => {
    const e = ev({ summary: 'I am not interested in SQL proficiency.' });
    expect(assessClaim('SQL proficiency', e).assessment).toBe('unverified');
  });

  it('a direct proficiency denial still contradicts (not an attitude)', () => {
    const e = ev({ summary: 'I am not proficient in SQL.' });
    expect(assessClaim('SQL proficiency', e).assessment).toBe('contradicted');
  });
});

/**
 * Adversarial: ensure the attitude-predicate rule is narrow — it must not
 * suppress genuine qualification denials that merely share a sentence with an
 * attitude, and must not leak across categories.
 */
describe('Mission06 — Round 3: attitude rule adversarial isolation', () => {
  it('an attitude statement about one subject does not contradict another subject', () => {
    const e = ev({ summary: 'I am not interested in Python experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('a genuine experience denial in the same sentence as an attitude still contradicts', () => {
    // The direct "do not have" denial must still win for AWS experience even
    // though an attitude clause is present.
    const e = ev({
      summary: 'I am not interested in AWS experience, and I do not have AWS experience.',
    });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('attitude predicates never suppress a certification denial', () => {
    // "not interested in" must not be mistaken for a cert denial, but a real
    // cert denial alongside it must still contradict.
    const e = ev({
      summary: "I am not interested in AWS certification. I was not certified in AWS.",
    });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });
});
