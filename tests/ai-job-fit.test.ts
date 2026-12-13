import { describe, expect, it } from 'vitest';
import { aiMatchSchema, scoreAiJobFit } from '../src/lib/jobs/ai-job-fit';

const candidate = {
  summary: 'I have 5 years of Python backend experience.',
  skills: 'Python, PostgreSQL',
};

function assessment(requirements: Record<string, unknown>[], jobCoverageConfidence = 1) {
  return aiMatchSchema.parse({
    score: 100,
    explanation: 'A provisional assessment.',
    strengths: [],
    gaps: [],
    eligibility_concerns: [],
    opportunities: [],
    jobCoverageConfidence,
    requirements,
  });
}

const pythonRequirement = {
  text: 'Python backend experience',
  category: 'skill',
  mandatory: true,
  importance: 5,
  status: 'MET',
  matchScore: 100,
  candidateEvidenceQuote: '5 years of Python backend experience',
  jobEvidenceQuote: 'Python backend experience required',
  rationale: 'The profile explicitly records the required experience.',
  confidence: 0.95,
};

describe('AI evidence-based job-fit scoring', () => {
  it('never awards a perfect score when the job has no assessable requirements', () => {
    const result = scoreAiJobFit({
      description: 'Join our growing team. We offer a competitive salary.',
      candidateEvidenceText: JSON.stringify(candidate),
      assessment: assessment([]),
    });
    expect(result.fitScore).toBe(0);
    expect(result.confidenceScore).toBe(0);
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('requires exact source evidence before accepting a positive assessment', () => {
    const result = scoreAiJobFit({
      description: 'Python backend experience required',
      candidateEvidenceText: JSON.stringify(candidate),
      assessment: assessment([{
        ...pythonRequirement,
        candidateEvidenceQuote: 'Ten years of Python backend experience',
      }]),
    });
    expect(result.requirements[0].state).toBe('UNASSESSED');
    expect(result.requirements[0].matchScore).toBe(0);
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('does not count requirements absent from the source job description', () => {
    const result = scoreAiJobFit({
      description: 'Python backend experience required',
      candidateEvidenceText: JSON.stringify(candidate),
      assessment: assessment([{
        ...pythonRequirement,
        jobEvidenceQuote: 'Must hold a medical degree',
      }]),
    });
    expect(result.requirements).toHaveLength(1);
    expect(result.requirements[0].state).toBe('UNASSESSED');
    expect(result.fitScore).toBe(0);
  });

  it('marks an explicit mandatory shortfall as not qualified', () => {
    const result = scoreAiJobFit({
      description: 'At least 10 years of Python backend experience required',
      candidateEvidenceText: JSON.stringify(candidate),
      assessment: assessment([{
        ...pythonRequirement,
        text: 'At least 10 years of Python backend experience',
        status: 'NOT_MET',
        matchScore: 0,
        jobEvidenceQuote: 'At least 10 years of Python backend experience required',
        candidateEvidenceQuote: '5 years of Python backend experience',
        rationale: 'The recorded experience is below the stated minimum.',
      }]),
    });
    expect(result.eligibility).toBe('NOT_QUALIFIED');
    expect(result.fitScore).toBe(0);
  });

  it('keeps preferred gaps out of hard eligibility decisions', () => {
    const result = scoreAiJobFit({
      description: 'Python backend experience required. Rust is preferred.',
      candidateEvidenceText: JSON.stringify({ ...candidate, summary: candidate.summary + ' I have no Rust experience.' }),
      assessment: assessment([
        pythonRequirement,
        {
          ...pythonRequirement,
          text: 'Rust experience',
          category: 'skill',
          mandatory: false,
          importance: 2,
          status: 'NOT_MET',
          matchScore: 0,
          candidateEvidenceQuote: 'I have no Rust experience.',
          jobEvidenceQuote: 'Rust is preferred',
          rationale: 'The profile explicitly states no Rust experience.',
        },
      ]),
    });
    expect(result.eligibility).toBe('QUALIFIED');
    expect(result.fitScore).toBeLessThan(100);
  });

  it('keeps unknown requirements neutral in fit while reducing confidence and requiring review', () => {
    const result = scoreAiJobFit({
      description: 'Python backend experience required. Kubernetes experience required.',
      candidateEvidenceText: JSON.stringify(candidate),
      assessment: assessment([
        pythonRequirement,
        {
          ...pythonRequirement,
          text: 'Kubernetes experience',
          status: 'UNKNOWN',
          matchScore: 0,
          candidateEvidenceQuote: null,
          jobEvidenceQuote: 'Kubernetes experience required',
          rationale: 'No Kubernetes evidence is recorded in the profile.',
          confidence: 0.9,
        },
      ]),
    });
    expect(result.fitScore).toBe(100);
    expect(result.confidenceScore).toBeLessThan(100);
    expect(result.eligibility).toBe('NEEDS_REVIEW');
  });

  it('reduces confidence when the model reports incomplete job-description coverage', () => {
    const full = scoreAiJobFit({
      description: 'Python backend experience required',
      candidateEvidenceText: JSON.stringify(candidate),
      assessment: assessment([pythonRequirement], 1),
    });
    const partial = scoreAiJobFit({
      description: 'Python backend experience required',
      candidateEvidenceText: JSON.stringify(candidate),
      assessment: assessment([pythonRequirement], 0.5),
    });
    expect(partial.confidenceScore).toBeLessThan(full.confidenceScore);
  });
});
