import { describe, expect, it } from 'vitest';
import {
  extractionSchema,
  isEvidenceExcerptGrounded,
} from '../src/lib/cv/schemas';

const base = {
  full_name: 'Ada Lovelace',
  headline: 'Mathematician',
  location: 'London',
  summary: 'Worked on an analytical engine.',
  skills: 'Mathematics, Algorithms',
  career_entries: [{
    kind: 'experience',
    title: 'Researcher',
    organization: 'Analytical Engines Ltd',
    start_date: '1840-01-01',
    end_date: '',
    description: 'Researched computation.',
    evidence_excerpt: 'Researcher at Analytical Engines Ltd',
    confidence: 0.94,
  }],
  languages: [{
    language: 'English',
    level: 'C2',
    evidence_excerpt: 'English - native speaker',
    confidence: 0.99,
  }],
  licenses: [{
    name: 'Professional licence',
    expires_at: '',
    evidence_excerpt: 'Professional licence',
    confidence: 0.91,
  }],
  certifications: [],
  skill_facts: [{
    skill: 'Algorithms',
    evidence_excerpt: 'Skills: Mathematics, Algorithms',
    confidence: 0.95,
  }],
};

describe('structured CV extraction contract', () => {
  it('accepts evidence-backed jobs, education, language, qualification and skill facts', () => {
    expect(extractionSchema.safeParse(base).success).toBe(true);
  });

  it('rejects unknown keys and unsupported CEFR levels', () => {
    expect(extractionSchema.safeParse({ ...base, invented_claim: 'PhD' }).success).toBe(false);
    expect(extractionSchema.safeParse({
      ...base,
      languages: [{ ...base.languages[0], level: 'fluent' }],
    }).success).toBe(false);
  });

  it('rejects malformed or impossible calendar dates', () => {
    expect(extractionSchema.safeParse({
      ...base,
      career_entries: [{ ...base.career_entries[0], start_date: '1840-02-31' }],
    }).success).toBe(false);
  });

  it('bounds the number of proposed structured facts', () => {
    expect(extractionSchema.safeParse({
      ...base,
      career_entries: Array.from({ length: 31 }, (_, i) => ({
        ...base.career_entries[0],
        title: `Role ${i}`,
      })),
    }).success).toBe(false);
  });
});

describe('CV evidence excerpt validation', () => {
  it('accepts exact source excerpts despite markup and whitespace differences', () => {
    expect(isEvidenceExcerptGrounded(
      '<p>Worked  as a <strong>senior</strong> analyst.</p>',
      'Worked as a senior analyst.',
    )).toBe(true);
  });

  it('rejects paraphrases, fabricated excerpts and short generic quotes', () => {
    const source = 'Managed a team of four engineers delivering safety-critical software.';
    expect(isEvidenceExcerptGrounded(source, 'Led four engineers to deliver critical systems.')).toBe(false);
    expect(isEvidenceExcerptGrounded(source, 'I am highly skilled')).toBe(false);
    expect(isEvidenceExcerptGrounded(source, 'managed')).toBe(false);
  });
});
