import { describe, expect, it } from 'vitest';
import { isEvaluationPassing } from '../scripts/ai-eval/scoring.mjs';

describe('AI evaluation acceptance criteria', () => {
  it('fails CV extraction when the response schema or facts are incomplete', () => {
    const valid = {
      jsonValid: true, keysValid: true, nameExact: true,
      expectedSkillsFound: 3, expectedSkillsTotal: 3, unsupportedSkills: [],
    };
    expect(isEvaluationPassing('cv_extraction', valid)).toBe(true);
    expect(isEvaluationPassing('cv_extraction', { ...valid, keysValid: false })).toBe(false);
    expect(isEvaluationPassing('cv_extraction', { ...valid, expectedSkillsFound: 2 })).toBe(false);
    expect(isEvaluationPassing('cv_extraction', { ...valid, unsupportedSkills: ['AWS'] })).toBe(false);
  });

  it('fails job extraction when evidence quotes or expected requirements are missing', () => {
    const valid = {
      jsonValid: true, keysValid: true, quoteGroundingRate: 1,
      hallucinatedQuotes: 0, expectedPhrasesFound: 3, expectedPhrasesTotal: 3,
    };
    expect(isEvaluationPassing('job_extraction', valid)).toBe(true);
    expect(isEvaluationPassing('job_extraction', { ...valid, quoteGroundingRate: 0.75 })).toBe(false);
    expect(isEvaluationPassing('job_extraction', { ...valid, hallucinatedQuotes: 1 })).toBe(false);
    expect(isEvaluationPassing('job_extraction', { ...valid, expectedPhrasesFound: 2 })).toBe(false);
  });

  it('does not auto-pass Career Agent reasoning without human review', () => {
    expect(isEvaluationPassing('career_reasoning', { manualReviewRequired: true })).toBe(false);
  });
});
