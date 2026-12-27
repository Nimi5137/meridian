import { describe, expect, it } from 'vitest';
import { scoreOpportunityKeywords } from '../src/lib/jobs/keyword-match';

describe('deterministic opportunity keyword relevance', () => {
  it('matches central job skills against confirmed profile keywords and desired role', () => {
    const result = scoreOpportunityKeywords(
      {
        skills: 'Python, SQL, stakeholder communication',
        desiredRoles: 'Data Analyst',
        headline: 'Junior Data Analyst',
        careerTitles: ['Operations Assistant'],
      },
      {
        skills: ['Python', 'SQL', 'Financial reporting'],
        jobFamily: 'Data Analyst',
      },
    );

    expect(result).toMatchObject({
      score: 72,
      matchedSkills: ['Python', 'SQL'],
      totalJobSkills: 3,
      roleMatched: true,
      method: 'deterministic_keyword_v1',
    });
  });

  it('returns no score when confirmed profile skills or extracted job skills are absent', () => {
    expect(scoreOpportunityKeywords(
      { skills: '', desiredRoles: 'Data Analyst' },
      { skills: ['SQL'], jobFamily: 'Data Analyst' },
    )).toBeNull();
    expect(scoreOpportunityKeywords(
      { skills: 'SQL', desiredRoles: 'Data Analyst' },
      { skills: [], jobFamily: 'Data Analyst' },
    )).toBeNull();
  });

  it('does not count generic requirement words as skill matches', () => {
    const result = scoreOpportunityKeywords(
      { skills: 'Strong experience, good knowledge' },
      { skills: ['Strong experience', 'Good knowledge'] },
    );
    expect(result).toBeNull();
  });

  it('normalizes punctuation and diacritics without fuzzy synonym invention', () => {
    const result = scoreOpportunityKeywords(
      { skills: 'C++, project management' },
      { skills: ['C++', 'Project management', 'Kubernetes'] },
    );
    expect(result?.matchedSkills).toEqual(['C++', 'Project management']);
    expect(result?.score).toBe(67);
    expect(scoreOpportunityKeywords(
      { skills: 'Customer service' },
      { skills: ['Customer success'] },
    )?.matchedSkills).toEqual([]);
  });
});
describe('international keyword normalization', () => {
  it('matches diacritic and ASCII spellings without inventing synonyms', () => {
    const result = scoreOpportunityKeywords(
      { skills: 'Árvíztűrő tükörfúrógép' },
      { skills: ['Arvizturo tukorfurogep'] },
    );
    expect(result?.score).toBe(100);
    expect(result?.matchedSkills).toEqual(['Arvizturo tukorfurogep']);
  });
});
