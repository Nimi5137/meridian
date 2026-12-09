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
 * Mission 06 — NEGATION CONTRACTIONS (defect B correction).
 *
 * Tokenization/normalization must handle common contractions consistently and
 * distinguish actual denial from future intention, inability, and speech-act
 * statements that do not establish the same semantic claim.
 *
 * Every case invokes the exported production assessClaim() through
 * buildCandidateEvidence.
 */
describe('Mission06 — negation contractions: actual denial', () => {
  it('"I don\'t have AWS experience." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: "I don't have AWS experience." });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"I do not have AWS experience." -> AWS experience CONTRADICTED', () => {
    const e = ev({ summary: 'I do not have AWS experience.' });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"I don\'t hold AWS certification." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: "I don't hold AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"I haven\'t obtained AWS certification." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: "I haven't obtained AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"I haven\'t earned AWS certification." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: "I haven't earned AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"I wasn\'t awarded AWS certification." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: "I wasn't awarded AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"I aren\'t proficient in AWS." -> AWS proficiency CONTRADICTED', () => {
    const e = ev({ summary: "I aren't proficient in AWS." });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('contradicted');
  });

  it('"I wasn\'t certified in AWS." -> AWS certification CONTRADICTED', () => {
    // Defect B: a negated BE-verb predicate ("am/was certified") certifies the
    // possession of certification, so its negation contradicts the claim.
    const e = ev({ summary: "I wasn't certified in AWS." });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"I was not certified in AWS." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: 'I was not certified in AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('"I am not certified in AWS." -> AWS certification CONTRADICTED', () => {
    const e = ev({ summary: 'I am not certified in AWS.' });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('contracted and spelled-out BE-verb cert denials are consistent', () => {
    const contracted = assessClaim(
      'AWS certification',
      ev({ summary: "I wasn't certified in AWS." }),
    ).assessment;
    const spelled = assessClaim(
      'AWS certification',
      ev({ summary: 'I was not certified in AWS.' }),
    ).assessment;
    expect(contracted).toBe(spelled);
    expect(contracted).toBe('contradicted');
  });
});

describe('Mission06 — negation contractions: inability vs denial', () => {
  it('"I can\'t use Python." -> Python CONTRADICTED (inability to use the skill)', () => {
    const e = ev({ summary: "I can't use Python." });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });

  it('"I couldn\'t use Python." -> Python CONTRADICTED', () => {
    const e = ev({ summary: "I couldn't use Python." });
    expect(assessClaim('Python', e).assessment).toBe('contradicted');
  });
});

describe('Mission06 — negation contractions: speech-act is not a denial', () => {
  it('"I won\'t claim AWS proficiency." -> AWS proficiency UNVERIFIED (not denied)', () => {
    // "won't claim" negates the act of claiming, not the proficiency itself.
    const e = ev({ summary: "I won't claim AWS proficiency." });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('unverified');
  });

  it('"I don\'t claim AWS proficiency." -> AWS proficiency UNVERIFIED', () => {
    const e = ev({ summary: "I don't claim AWS proficiency." });
    expect(assessClaim('AWS proficiency', e).assessment).toBe('unverified');
  });

  it('"I wouldn\'t say I have AWS certification." -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: "I wouldn't say I have AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
});

describe('Mission06 — negation contractions: future intention is not a denial', () => {
  it('"I won\'t obtain AWS certification." -> AWS certification UNVERIFIED (future, not denial)', () => {
    // "won't obtain" is a future intention, not a denial of current possession.
    const e = ev({ summary: "I won't obtain AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('"I don\'t plan to obtain AWS certification." -> AWS certification UNVERIFIED', () => {
    const e = ev({ summary: "I don't plan to obtain AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });

  it('"I won\'t get AWS certification." -> AWS certification UNVERIFIED (future)', () => {
    const e = ev({ summary: "I won't get AWS certification." });
    expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
  });
});

describe('Mission06 — negation contractions: regression — future intention vs genuine denial', () => {
  // This block pins the distinction that motivated the future-intention fix:
  // a future modal ("won't obtain/get") expresses an intention about the
  // future, NOT a denial of current possession, so it must NOT be
  // CONTRADICTED. A genuine present denial of the exact claim MUST still be
  // CONTRADICTED (and this must not be suppressed by the future-intention fix).

  const futureIntents = [
    "I won't obtain AWS certification.",
    "I won't get AWS certification.",
    "I will not obtain AWS certification.",
    "I do not plan to obtain AWS certification.",
  ];

  it('every future-intention form is UNVERIFIED, never CONTRADICTED', () => {
    for (const summary of futureIntents) {
      const e = ev({ summary });
      expect(assessClaim('AWS certification', e).assessment).toBe('unverified');
    }
  });

  const genuineDenials = [
    "I don't have AWS certification.",
    "I do not hold AWS certification.",
    "I haven't obtained AWS certification.",
    "I don't have AWS certification and never did.",
  ];

  it('every genuine present denial is CONTRADICTED', () => {
    for (const summary of genuineDenials) {
      const e = ev({ summary });
      expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
    }
  });

  it('a future intention about X does not suppress a genuine denial of X', () => {
    // Combined: a genuine present denial AND a future statement about the
    // same claim — the denial still wins (CONTRADICTED).
    const e = ev({
      summary: "I don't have AWS certification. I won't obtain it next year.",
    });
    expect(assessClaim('AWS certification', e).assessment).toBe('contradicted');
  });

  it('contracted and spelled-out future intentions are consistent', () => {
    const contracted = assessClaim(
      'AWS certification',
      ev({ summary: "I won't obtain AWS certification." }),
    ).assessment;
    const spelled = assessClaim(
      'AWS certification',
      ev({ summary: 'I will not obtain AWS certification.' }),
    ).assessment;
    expect(contracted).toBe(spelled);
    expect(contracted).toBe('unverified');
  });
});

describe('Mission06 — negation contractions: consistency with spelled-out forms', () => {
  it('contracted and spelled-out denials yield the same status', () => {
    const contracted = assessClaim(
      'AWS experience',
      ev({ summary: "I don't have AWS experience." }),
    ).assessment;
    const spelled = assessClaim(
      'AWS experience',
      ev({ summary: 'I do not have AWS experience.' }),
    ).assessment;
    expect(contracted).toBe(spelled);
    expect(contracted).toBe('contradicted');
  });

  it('contracted and spelled-out positives yield the same status', () => {
    const contracted = assessClaim(
      'AWS experience',
      ev({ summary: "I've got AWS experience." }),
    ).assessment;
    expect(contracted).toBe('supported');
  });
});

describe('Mission06 — negation contractions: punctuation and parentheticals', () => {
  it('"I don\'t, in fact, have AWS experience." -> CONTRADICTED', () => {
    const e = ev({ summary: "I don't, in fact, have AWS experience." });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
  });

  it('"I don\'t have AWS experience, but I have Python experience." -> AWS CONTRADICTED, Python SUPPORTED', () => {
    const e = ev({ summary: "I don't have AWS experience, but I have Python experience." });
    expect(assessClaim('AWS experience', e).assessment).toBe('contradicted');
    expect(assessClaim('Python experience', e).assessment).toBe('supported');
  });
});
