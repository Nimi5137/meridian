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
 * Mission 06 — BARE-SKILL POSITIVE/NEGATIVE CONFLICTS (defect C correction).
 *
 * Fixes the interaction between isGenuinePositivePredicate(),
 * hasGenuinePositive(), and assessGeneralClaim() so that bare-skill claims
 * resolve conflicts correctly without weakening category-isolation rules.
 *
 * Required behavior:
 *   I use Python.                    -> Python SUPPORTED
 *   I do not know Python.            -> Python CONTRADICTED
 *   I use Python. I do not know Python. -> Python UNVERIFIED
 *   I use Python. I do not have AWS experience. -> Python SUPPORTED
 *   I do not have AWS experience.    -> Python UNVERIFIED
 *
 * Every case invokes the exported production assessClaim() through
 * buildCandidateEvidence.
 */
describe('Mission06 — bare-skill conflicts: required behavior', () => {
  it('I use Python. -> Python SUPPORTED', () => {
    const e = ev({ summary: 'I use Python.' });
    expect(assessClaim('Python', e).assessment).toBe('supported');
  });

  it('I do not know Python. -> Python CONTRADICTED', () => {
    const e = ev({ summary: 'I do not know Python.' });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });

  it('I use Python. I do not know Python. -> Python UNVERIFIED', () => {
    const e = ev({ summary: 'I use Python. I do not know Python.' });
    expect(assessClaim('Python', e).assessment).toBe('unverified');
  });

  it('I use Python. I do not have AWS experience. -> Python SUPPORTED', () => {
    const e = ev({ summary: 'I use Python. I do not have AWS experience.' });
    expect(assessClaim('Python', e).assessment).toBe('supported');
  });

  it('I do not have AWS experience. -> Python UNVERIFIED', () => {
    const e = ev({ summary: 'I do not have AWS experience.' });
    expect(assessClaim('Python', e).assessment).toBe('unverified');
  });
});

describe('Mission06 — bare-skill conflicts: positive grounding variants', () => {
  it('I know Python. -> Python SUPPORTED', () => {
    const e = ev({ summary: 'I know Python.' });
    expect(assessClaim('Python', e).assessment).toBe('supported');
  });

  it('I work with Python. -> Python SUPPORTED (work-relation verb on bare skill)', () => {
    const e = ev({ summary: 'I work with Python.' });
    expect(assessClaim('Python', e).assessment).toBe('supported');
  });

  it('I have used Python. -> Python SUPPORTED', () => {
    const e = ev({ summary: 'I have used Python.' });
    expect(assessClaim('Python', e).assessment).toBe('supported');
  });
});

describe('Mission06 — bare-skill conflicts: negation variants', () => {
  it('I have never used Python. -> Python CONTRADICTED', () => {
    const e = ev({ summary: 'I have never used Python.' });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });

  it('I do not use Python. -> Python CONTRADICTED', () => {
    const e = ev({ summary: 'I do not use Python.' });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });

  it('I don\'t know Python. -> Python CONTRADICTED', () => {
    const e = ev({ summary: "I don't know Python." });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });
});

describe('Mission06 — bare-skill conflicts: conflict only on exact same skill', () => {
  it('I use Python. I do not know Java. -> Python SUPPORTED (different skill)', () => {
    const e = ev({ summary: 'I use Python. I do not know Java.' });
    expect(assessClaim('Python', e).assessment).toBe('supported');
    expect(assessClaim('Java', e).assessment).toBe('contradicted');
  });

  it('I use Python. I do not know Python. I do not know Java. -> Python UNVERIFIED, Java CONTRADICTED', () => {
    const e = ev({ summary: 'I use Python. I do not know Python. I do not know Java.' });
    expect(assessClaim('Python', e).assessment).toBe('unverified');
    expect(assessClaim('Java', e).assessment).toBe('contradicted');
  });
});

describe('Mission06 — bare-skill conflicts: category isolation preserved', () => {
  it('bare skill "Python" is not grounded by "I have Python experience" (qualification claim)', () => {
    // "Python experience" is an experience claim; the bare-skill grounding
    // must not borrow from it (category isolation unchanged).
    const e = ev({ summary: 'I have Python experience.' });
    expect(assessClaim('Python', e).assessment).toBe('unverified');
  });

  it('bare skill "Python" is not contradicted by an experience denial about another subject', () => {
    const e = ev({ summary: 'I do not have AWS experience.' });
    expect(assessClaim('Python', e).assessment).toBe('unverified');
  });

  it('a bare-skill denial does not contradict a certification claim', () => {
    const e = ev({ summary: 'I do not know Python.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
});

describe('Mission06 — bare-skill conflicts: determinism', () => {
  it('same conflicting input yields the same status on repeated calls', () => {
    const e = ev({ summary: 'I use Python. I do not know Python.' });
    const a = assessClaim('Python', e).assessment;
    const b = assessClaim('Python', e).assessment;
    expect(a).toBe(b);
    expect(a).toBe('unverified');
  });
});
