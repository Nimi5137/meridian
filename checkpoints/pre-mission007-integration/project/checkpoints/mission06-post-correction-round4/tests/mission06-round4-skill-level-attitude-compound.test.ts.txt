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
 * Mission 06 — ROUND 4: Defect A — skill-level context must be tied to the
 * correct skill.
 *
 * Requirement extraction recognizes beginner/intermediate/advanced/expert as
 * level context. Previously these levels were not handled with the rigor applied
 * to "proficient": a leveled skill requirement could be treated as a bare-skill
 * requirement, and verifyRequirementContext() only checked whether the level and
 * subject occurred somewhere in the same evidence statement. That allowed
 * "Must have advanced SQL skills." to be falsely SUPPORTED by
 * "I use SQL. I have advanced Python skills.".
 *
 * The fix routes leveled skill requirements to a subject-specific, predicate-
 * level level assessment: a single predicate must govern the complete required
 * subject AND carry the level token in its governed span.
 */
describe('Mission06 — Round 4 Defect A: skill-level context is subject-specific', () => {
  it('case 1: Advanced SQL + "I have advanced SQL skills." -> SUPPORTED', () => {
    const r = one('Must have advanced SQL skills.');
    expect(r.category).toBe('skill');
    expect(r.context).toBe('advanced');
    const result = assessRequirement(r, ev({ summary: 'I have advanced SQL skills.' }));
    expect(result.assessment).toBe('supported');
  });

  it('case 2: Advanced SQL + "I use SQL. I have advanced Python skills." -> UNVERIFIED', () => {
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I use SQL. I have advanced Python skills.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('case 3: Expert SQL + "I am an expert in SQL." -> SUPPORTED', () => {
    const r = one('Must have expert SQL skills.');
    expect(r.context).toBe('expert');
    const result = assessRequirement(r, ev({ summary: 'I am an expert in SQL.' }));
    expect(result.assessment).toBe('supported');
  });

  it('case 4: Intermediate SQL + beginner-level SQL evidence -> not SUPPORTED', () => {
    const r = one('Must have intermediate SQL skills.');
    const result = assessRequirement(r, ev({ summary: 'I have beginner SQL skills.' }));
    expect(result.assessment).not.toBe('supported');
    expect(result.assessment).toBe('unverified');
  });

  it('case 5: Advanced SQL + "I use SQL." -> UNVERIFIED (use is not a level)', () => {
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(r, ev({ summary: 'I use SQL.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('case 6: Advanced SQL + "I am not advanced in SQL." -> CONTRADICTED (exact-level denial)', () => {
    // Chosen semantic rule: a negated predicate that governs the complete
    // subject AND carries the EXACT required level is an explicit denial of
    // that level and yields CONTRADICTED (absent conflicting positive).
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(r, ev({ summary: 'I am not advanced in SQL.' }));
    expect(result.assessment).toBe('contradicted');
  });

  it('case 7: a level attached to Python must not satisfy a SQL level requirement', () => {
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I have advanced Python skills. I use SQL.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('case 8: level evidence and bare-skill evidence must not combine across predicates', () => {
    // "I am advanced." and "I use SQL." are separate predicates; the level is
    // not linked to SQL by any single predicate, so it must not manufacture an
    // advanced-SQL qualification.
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(r, ev({ summary: 'I am advanced. I use SQL.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('a leveled SQL requirement is not satisfied by advanced evidence for another subject', () => {
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(r, ev({ summary: 'I am advanced in Python.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('a leveled requirement preserves the bare/proficiency/experience distinction', () => {
    // A leveled skill requirement is not grounded by a proficiency statement
    // for a different level, nor by bare use.
    const r = one('Must have advanced SQL skills.');
    expect(
      assessRequirement(r, ev({ summary: 'I am proficient in SQL.' })).assessment,
    ).toBe('unverified');
    expect(assessRequirement(r, ev({ summary: 'I have SQL experience.' })).assessment).toBe(
      'unverified',
    );
  });

  it('a level-positive and level-denial for the same level conflict -> UNVERIFIED', () => {
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I am advanced in SQL. I am not advanced in SQL.' }),
    );
    expect(result.assessment).toBe('unverified');
  });
});

/**
 * Mission 06 — ROUND 4: Defect B — attitude predicate detection tolerates
 * intervening adverbs.
 *
 * isAttitudePredicate() previously returned the first object token that was
 * neither a negation cue nor a filler, which missed common constructions with
 * intervening adverbs ("not particularly interested", "not really interested",
 * "not at all interested"). The fix skips adverbial degree/manner/distance
 * modifiers when identifying the predicative complement head, using a principled
 * complement-adverb strategy rather than one-off exceptions. Direct BE-verb
 * qualification denials ("not experienced", "not certified") must still work.
 */
describe('Mission06 — Round 4 Defect B: attitude predicates tolerate intervening adverbs', () => {
  it('case 1: "I am not interested in AWS experience." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I am not interested in AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('case 2: "I am not particularly interested in AWS experience." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I am not particularly interested in AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('case 3: "I am not really interested in AWS experience." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I am not really interested in AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('case 4: "I am not at all interested in AWS experience." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I am not at all interested in AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('case 5: "I am not experienced in AWS." -> CONTRADICTED (direct denial)', () => {
    const e = ev({ summary: 'I am not experienced in AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('case 6: "I am not certified in AWS." -> CONTRADICTED (direct denial)', () => {
    const e = ev({ summary: 'I am not certified in AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('case 7: "I am unhappy with my AWS experience." -> UNVERIFIED', () => {
    const e = ev({ summary: 'I am unhappy with my AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('case 8: "I have AWS experience. I am not particularly interested..." -> SUPPORTED', () => {
    const e = ev({
      summary: 'I have AWS experience. I am not particularly interested in AWS experience.',
    });
    expect(assessClaim('AWS experience', e).assessment).toBe('supported');
  });

  it('an adverb before a qualification complement does NOT become an attitude', () => {
    // "not particularly experienced" is a direct experience denial, not an
    // attitude: the adverb is skipped and the complement head "experienced" is
    // a qualification token.
    const e = ev({ summary: 'I am not particularly experienced in AWS.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('an adverb before a proficiency complement does NOT become an attitude', () => {
    const e = ev({ summary: 'I am not really proficient in SQL.' });
    expect(assessClaim('SQL proficiency', e).assessment).toBe('contradicted');
  });
});

/**
 * Mission 06 — ROUND 4: Defect C — preserve context through compound
 * requirement assessment.
 *
 * assessQualificationClaim() decomposed compound claims and called
 * assessOneQualification() on each component WITHOUT preserving the original
 * contextLevel, turning a compound proficiency requirement into multiple
 * bare-skill assessments. The fix passes contextLevel to each component and
 * verifies context per component, so each component retains its relevant
 * context and is assessed independently.
 */
describe('Mission06 — Round 4 Defect C: compound requirements preserve context', () => {
  const proficientSqlPython = () => one('Must be proficient in SQL and Python.');

  it('case 1: proficient SQL & Python + both proficient -> SUPPORTED', () => {
    const r = proficientSqlPython();
    const result = assessRequirement(
      r,
      ev({ summary: 'I am proficient in SQL. I am proficient in Python.' }),
    );
    expect(result.assessment).toBe('supported');
  });

  it('case 2: proficient SQL & Python + proficient SQL, use Python -> UNVERIFIED', () => {
    const r = proficientSqlPython();
    const result = assessRequirement(
      r,
      ev({ summary: 'I am proficient in SQL. I use Python.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('case 3: proficient SQL & Python + proficient SQL, not proficient Python -> CONTRADICTED', () => {
    const r = proficientSqlPython();
    const result = assessRequirement(
      r,
      ev({ summary: 'I am proficient in SQL. I am not proficient in Python.' }),
    );
    expect(result.assessment).toBe('contradicted');
  });

  it('case 4: proficient SQL & Python + Python pos+neg -> UNVERIFIED', () => {
    const r = proficientSqlPython();
    const result = assessRequirement(
      r,
      ev({
        summary: 'I am proficient in SQL. I am proficient in Python. I am not proficient in Python.',
      }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('case 5: advanced SQL & Python + advanced SQL, beginner Python -> not SUPPORTED', () => {
    const r = one('Must have advanced SQL and Python skills.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I am advanced in SQL. I have beginner Python skills.' }),
    );
    expect(result.assessment).not.toBe('supported');
    expect(result.assessment).toBe('unverified');
  });

  it('case 6: positive evidence for a different skill satisfies neither component', () => {
    const r = proficientSqlPython();
    const result = assessRequirement(r, ev({ summary: 'I am proficient in Java.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('case 7: context is verified per component, not requiring one evidence sentence', () => {
    // SQL and Python are verified independently; neither component's context
    // must appear together with the other subject in a single statement.
    const r = proficientSqlPython();
    const result = assessRequirement(
      r,
      ev({
        summary:
          'I am proficient in SQL. I am proficient in Python. These are separate statements.',
      }),
    );
    expect(result.assessment).toBe('supported');
  });

  it('a denial of a different skill does not contradict either component', () => {
    const r = proficientSqlPython();
    const result = assessRequirement(r, ev({ summary: 'I am not proficient in Java.' }));
    expect(result.assessment).toBe('unverified');
  });
});

/**
 * Adversarial: ensure the Round 4 corrections are narrow and do not weaken the
 * existing semantic rules around multiple subjects, levels, conflicts, and
 * direct denials.
 */
describe('Mission06 — Round 4: adversarial isolation', () => {
  it('a level requirement for one skill is not contradicted by a level denial for another', () => {
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(r, ev({ summary: 'I am not advanced in Python.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('a level requirement is not contradicted by an attitude denial for the same subject', () => {
    const r = one('Must have advanced SQL skills.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I am not interested in advanced SQL skills.' }),
    );
    expect(result.assessment).toBe('unverified');
  });

  it('a compound requirement is not supported when only one component is grounded', () => {
    const r = one('Must be proficient in SQL and Python.');
    const result = assessRequirement(r, ev({ summary: 'I am proficient in SQL.' }));
    expect(result.assessment).toBe('unverified');
  });

  it('a compound requirement with one contradicted component is CONTRADICTED', () => {
    const r = one('Must be proficient in SQL and Python.');
    const result = assessRequirement(
      r,
      ev({ summary: 'I am not proficient in SQL. I am proficient in Python.' }),
    );
    expect(result.assessment).toBe('contradicted');
  });

  it('contracted attitude negation with an adverb is still an attitude', () => {
    const e = ev({ summary: "I'm not particularly interested in AWS experience." });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });

  it('a reported attitude statement is not a direct denial', () => {
    const e = ev({ summary: 'I would not say I am particularly interested in AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('unverified');
  });
});
