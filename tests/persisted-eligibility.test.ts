import { describe, expect, it } from 'vitest';
import { parsePersistedEligibility } from '../src/lib/jobs/persisted-eligibility';

const hash = 'a'.repeat(64);

const validSnapshot = {
  eligibility: 'QUALIFIED',
  fitScore: 86,
  confidenceScore: 92,
  components: [
    { name: 'Mandatory requirements', value: 90, max: 100, weight: 0.6, note: '9 of 10 are satisfied.' },
    { name: 'Preferred requirements', value: 80, max: 100, weight: 0.4, note: '4 of 5 are satisfied.' },
  ],
  requirements: [{
    text: 'Three years of TypeScript experience',
    quote: 'Three years of TypeScript experience',
    kind: 'mandatory',
    category: 'experience',
    context: 'Three years',
    importance: 4,
    state: 'SATISFIED',
    profileFacts: ['Candidate-confirmed work history'],
    missing: [],
    uncertain: [],
    contradictions: [],
    rationale: 'Confirmed against the candidate profile.',
  }],
  evidence: { supported: ['TypeScript'], missing: [], uncertain: [], contradicted: [] },
  recommendation: { attractive: ['Strong skill overlap'], disadvantages: [], uncertainties: [], improvements: [] },
  extractionComplete: true,
  experienceMonths: 48,
  scoringMethod: 'central_ai_personal_v1',
  centralJobEvaluation: { contentHash: hash, requirementCount: 1, confidence: 0.95 },
};

describe('persisted personal eligibility validation', () => {
  it('accepts a complete server assessment tied to the current central extraction', () => {
    expect(parsePersistedEligibility(validSnapshot, hash)?.fitScore).toBe(86);
  });

  it('rejects personal scores without assessable central requirements or sufficient coverage', () => {
    expect(parsePersistedEligibility({
      ...validSnapshot,
      requirements: [],
    }, hash)).toBeNull();

    expect(parsePersistedEligibility({
      ...validSnapshot,
      centralJobEvaluation: { ...validSnapshot.centralJobEvaluation, requirementCount: 0 },
    }, hash)).toBeNull();

    expect(parsePersistedEligibility({
      ...validSnapshot,
      centralJobEvaluation: { ...validSnapshot.centralJobEvaluation, confidence: 0.84 },
    }, hash)).toBeNull();

    expect(parsePersistedEligibility({
      ...validSnapshot,
      centralJobEvaluation: { ...validSnapshot.centralJobEvaluation, requirementCount: 2 },
    }, hash)).toBeNull();

    expect(parsePersistedEligibility({
      ...validSnapshot,
      centralJobEvaluation: { contentHash: hash, requirementCount: 1 },
    }, hash)).toBeNull();
  });

  it('rejects legacy, untagged and user-authored score payloads', () => {
    expect(parsePersistedEligibility({ ...validSnapshot, scoringMethod: undefined }, hash)).toBeNull();
    expect(parsePersistedEligibility({ ...validSnapshot, scoringMethod: 'user_supplied' }, hash)).toBeNull();
  });

  it('rejects a snapshot from a different central job extraction', () => {
    expect(parsePersistedEligibility(validSnapshot, 'b'.repeat(64))).toBeNull();
  });

  it('rejects malformed or out-of-range deterministic assessment details', () => {
    expect(parsePersistedEligibility({ ...validSnapshot, fitScore: 140 }, hash)).toBeNull();
    expect(parsePersistedEligibility({
      ...validSnapshot,
      components: [{ ...validSnapshot.components[0], weight: 20 }],
    }, hash)).toBeNull();
    expect(parsePersistedEligibility({
      ...validSnapshot,
      requirements: [{ ...validSnapshot.requirements[0], state: 'PASS' }],
    }, hash)).toBeNull();
  });
});
