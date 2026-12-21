import { describe, expect, it } from 'vitest';
import { assessRequirement, buildCandidateEvidence } from '../src/lib/jobs/match';

describe('confirmed career-entry title evidence', () => {
  it('uses a confirmed work-history title for a role-experience requirement', () => {
    const evidence = buildCandidateEvidence({
      profile: { summary: '', skills: '' },
      careerEntries: [{
        kind: 'experience',
        title: 'Python Developer',
        organization: 'Example employer',
        description: '',
        review_state: 'accepted',
        verification_level: 'user_confirmed',
      }],
    });

    const result = assessRequirement({
      kind: 'mandatory',
      category: 'experience',
      text: 'Python Developer experience',
      quote: 'Python Developer experience',
      ambiguous: false,
    }, evidence);

    expect(evidence.items.some((item) => item.field === 'experience_title')).toBe(true);
    expect(result.assessment).toBe('supported');
  });

  it('does not infer generic tool experience from a role title that only contains the tool name', () => {
    const evidence = buildCandidateEvidence({
      profile: { summary: '', skills: '' },
      careerEntries: [{
        kind: 'experience',
        title: 'Python Developer',
        description: '',
        review_state: 'accepted',
        verification_level: 'user_confirmed',
      }],
    });

    const result = assessRequirement({
      kind: 'mandatory',
      category: 'experience',
      text: 'Python experience',
      quote: 'Python experience',
      ambiguous: false,
    }, evidence);

    expect(result.assessment).toBe('unverified');
  });

  it('does not turn a role title into proof of an associated standalone skill', () => {
    const evidence = buildCandidateEvidence({
      profile: { summary: '', skills: '' },
      careerEntries: [{
        kind: 'experience',
        title: 'Python Developer',
        description: '',
        review_state: 'accepted',
        verification_level: 'user_confirmed',
      }],
    });

    const result = assessRequirement({
      kind: 'mandatory',
      category: 'skill',
      text: 'Python',
      quote: 'Python',
      ambiguous: false,
    }, evidence);

    expect(result.assessment).toBe('unverified');
  });

  it('does not use unconfirmed career-entry titles as evidence', () => {
    const evidence = buildCandidateEvidence({
      profile: { summary: '', skills: '' },
      careerEntries: [{
        kind: 'experience',
        title: 'Python Developer',
        description: '',
        review_state: 'pending',
        verification_level: 'user_confirmed',
      }],
    });

    const result = assessRequirement({
      kind: 'mandatory',
      category: 'experience',
      text: 'Python Developer experience',
      quote: 'Python Developer experience',
      ambiguous: false,
    }, evidence);

    expect(result.assessment).toBe('unverified');
  });
});
