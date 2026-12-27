import { describe, expect, it } from 'vitest';
import { scoreOpportunityKeywords } from '../src/lib/jobs/keyword-match';

describe('deterministic opportunity keyword relevance v2', () => {
  it('matches confirmed skills and role signals with the established 85/15 weighting for rich profiles', () => {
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
      matchedRoleTerms: ['data', 'analyst'],
      totalJobRoleTerms: 2,
      roleMatched: true,
      basis: 'skills_and_roles',
      method: 'deterministic_keyword_v2',
    });
  });

  it('balances role and skill signals when a confirmed profile has fewer than three skill tokens', () => {
    const result = scoreOpportunityKeywords(
      {
        skills: 'SQL',
        desiredRoles: 'Data Analyst',
      },
      {
        skills: ['SQL', 'Python', 'Data Modeling'],
        jobFamily: 'Data Analyst',
        title: 'Junior Data Analyst',
      },
    );

    expect(result).toMatchObject({
      score: 50,
      matchedSkills: ['SQL'],
      totalJobSkills: 3,
      matchedRoleTerms: ['data', 'analyst'],
      totalJobRoleTerms: 3,
      basis: 'skills_and_roles',
      method: 'deterministic_keyword_v2',
    });
  });

  it('uses confirmed role signals alone when the profile has no explicit skill keywords', () => {
    const result = scoreOpportunityKeywords(
      { skills: '', desiredRoles: 'Data Analyst' },
      { skills: ['SQL'], jobFamily: 'Data Analyst', title: 'Junior Data Analyst' },
    );

    expect(result).toMatchObject({
      score: 67,
      matchedSkills: [],
      totalJobSkills: 1,
      matchedRoleTerms: ['data', 'analyst'],
      totalJobRoleTerms: 3,
      roleMatched: true,
      basis: 'roles_only',
    });
  });

  it('uses verified language, licence and certification signals as candidate keywords', () => {
    const result = scoreOpportunityKeywords(
      {
        skills: '',
        languages: ['English'],
        licenses: ['CPA'],
        certifications: ['CFA'],
      },
      {
        skills: ['English', 'CPA', 'CFA'],
      },
    );

    expect(result).toMatchObject({
      score: 100,
      matchedSkills: ['English', 'CPA', 'CFA'],
      totalJobSkills: 3,
      basis: 'skills_only',
    });
  });

  it('does not count generic requirement words as skill matches', () => {
    const result = scoreOpportunityKeywords(
      { skills: 'Strong experience, good knowledge' },
      { skills: ['Strong experience', 'Good knowledge'] },
    );
    expect(result).toBeNull();
  });

  it('normalizes punctuation and diacritics without inventing synonyms', () => {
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

  it('matches diacritic and ASCII spellings without inventing synonyms', () => {
    const result = scoreOpportunityKeywords(
      { skills: 'Árvíztűrő tükörfúrógép' },
      { skills: ['Arvizturo tukorfurogep'] },
    );
    expect(result?.score).toBe(100);
    expect(result?.matchedSkills).toEqual(['Arvizturo tukorfurogep']);
  });

  it('returns null when neither skill nor role evidence can be compared', () => {
    expect(scoreOpportunityKeywords(
      { skills: '' },
      { skills: [], jobFamily: '' },
    )).toBeNull();
  });
});
