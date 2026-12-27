import { describe, expect, it } from 'vitest';
import {
  profileMatchKeywordExtractionSchema,
  validateProfileMatchKeywordProposals,
  type ProfileKeywordSource,
} from '../src/lib/profile/match-keywords';

const sources: ProfileKeywordSource[] = [
  {
    source_ref: 'profile.skills',
    source_kind: 'profile_field',
    kind: 'skills',
    text: 'Python, SQL, financial reporting and data analysis.',
  },
  {
    source_ref: 'career_entry:entry-1:title',
    source_kind: 'career_entry',
    kind: 'title',
    text: 'Senior Data Analyst',
  },
  {
    source_ref: 'career_entry:entry-1:description',
    source_kind: 'career_entry',
    kind: 'description',
    text: 'Built SQL reports, cleaned financial data and automated monthly reporting in Python.',
  },
];

describe('AI candidate keyword extraction schema and evidence validation', () => {
  it('accepts concise profile keywords only when their exact source quote and source reference are valid', () => {
    const result = validateProfileMatchKeywordProposals({
      keywords: [
        {
          keyword: 'Python',
          category: 'tool',
          source_ref: 'profile.skills',
          evidence_quote: 'Python, SQL',
          confidence: 0.96,
        },
        {
          keyword: 'financial reporting',
          category: 'domain',
          source_ref: 'profile.skills',
          evidence_quote: 'financial reporting and data analysis',
          confidence: 0.91,
        },
        {
          keyword: 'Data Analyst',
          category: 'role',
          source_ref: 'career_entry:entry-1:title',
          evidence_quote: 'Senior Data Analyst',
          confidence: 0.95,
        },
      ],
    }, sources);

    expect(result).toHaveLength(3);
    expect(result.map((item) => item.keyword_key)).toEqual([
      'python',
      'financial reporting',
      'data analyst',
    ]);
  });

  it('rejects fabricated quotations, unknown source IDs and keyword phrases absent from the source', () => {
    const result = validateProfileMatchKeywordProposals({
      keywords: [
        {
          keyword: 'Machine learning',
          category: 'skill',
          source_ref: 'profile.skills',
          evidence_quote: 'Python, SQL',
          confidence: 0.99,
        },
        {
          keyword: 'Python',
          category: 'tool',
          source_ref: 'career_entry:entry-unknown:description',
          evidence_quote: 'Python',
          confidence: 0.99,
        },
        {
          keyword: 'financial forecasting',
          category: 'domain',
          source_ref: 'career_entry:entry-1:description',
          evidence_quote: 'Built SQL reports, cleaned financial data',
          confidence: 0.9,
        },
      ],
    }, sources);

    expect(result).toEqual([]);
  });

  it('does not infer skills from a career-entry title alone', () => {
    const result = validateProfileMatchKeywordProposals({
      keywords: [
        {
          keyword: 'Data analysis',
          category: 'skill',
          source_ref: 'career_entry:entry-1:title',
          evidence_quote: 'Senior Data Analyst',
          confidence: 0.9,
        },
        {
          keyword: 'Senior Data Analyst',
          category: 'role',
          source_ref: 'career_entry:entry-1:title',
          evidence_quote: 'Senior Data Analyst',
          confidence: 0.9,
        },
      ],
    }, sources);

    expect(result.map((item) => item.category)).toEqual(['role']);
  });

  it('deduplicates equivalent normalized keywords within the 40-item limit', () => {
    const manySourceText = Array.from({ length: 38 }, (_, index) => `skill${index}`).join(' ');
    const manySources = [
      ...sources,
      {
        source_ref: 'profile.additional_qualifications',
        source_kind: 'profile_field' as const,
        kind: 'additional_qualifications',
        text: manySourceText,
      },
    ];
    const result = validateProfileMatchKeywordProposals({
      keywords: [
        {
          keyword: 'Python',
          category: 'tool',
          source_ref: 'profile.skills',
          evidence_quote: 'Python, SQL',
          confidence: 0.9,
        },
        {
          keyword: ' PYTHON ',
          category: 'skill',
          source_ref: 'profile.skills',
          evidence_quote: 'Python, SQL',
          confidence: 0.8,
        },
        ...Array.from({ length: 38 }, (_, index) => ({
          keyword: `skill${index}`,
          category: 'skill' as const,
          source_ref: 'profile.additional_qualifications',
          evidence_quote: manySourceText,
          confidence: 0.7,
        })),
      ],
    }, manySources);

    expect(result).toHaveLength(39);
    expect(new Set(result.map((item) => item.keyword_key)).size).toBe(39);
    expect(result[0].keyword_key).toBe('python');
  });

  it('keeps strict categories and bounded source excerpts', () => {
    const parsed = profileMatchKeywordExtractionSchema.safeParse({
      keywords: [{
        keyword: 'Data analysis',
        category: 'eligibility',
        source_ref: 'profile.skills',
        evidence_quote: 'data analysis',
        confidence: 0.9,
      }],
    });
    expect(parsed.success).toBe(false);
  });
});
