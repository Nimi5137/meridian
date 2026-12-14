import { describe, expect, it } from 'vitest';
import { centralJobIntelligenceSchema } from '../src/lib/jobs/central-job-intelligence-schema';

describe('central job intelligence schema', () => {
  it('accepts traceable Swedish requirements without sending a candidate score', () => {
    const result = centralJobIntelligenceSchema.safeParse({
      summary: 'Lösningsarkitekt för SAP S/4HANA Retail.',
      job_family: 'Solution Architecture',
      industry_tags: ['Retail technology'],
      seniority: 'senior',
      workplace_arrangement: 'on_site',
      employment_type: 'full_time',
      skills: ['SAP S/4HANA Retail', 'SAP MM', 'POS', 'RICEFW'],
      requirements: [
        {
          text: 'Stark erfarenhet av SAP S/4HANA Retail, SAP MM, POS och butiksnära systemintegration.',
          category: 'skill',
          mandatory: true,
          importance: 5,
          quote: 'Stark erfarenhet av SAP S/4HANA Retail, SAP MM, POS och butiksnära systemintegration.',
          context: 'Retail systems architecture',
        },
        {
          text: 'Flytande svenska och engelska.',
          category: 'language',
          mandatory: true,
          importance: 4,
          quote: 'Flytande svenska och engelska.',
          context: 'Fluent Swedish and English',
        },
      ],
      jobCoverageConfidence: 0.92,
    });

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.requirements).toHaveLength(2);
    expect(result.data.requirements[1].quote).toBe('Flytande svenska och engelska.');
    expect('score' in result.data).toBe(false);
  });

  it('defaults unknown job attributes conservatively', () => {
    const result = centralJobIntelligenceSchema.parse({
      requirements: [],
      jobCoverageConfidence: 0,
    });
    expect(result.seniority).toBe('unknown');
    expect(result.workplace_arrangement).toBe('unknown');
    expect(result.employment_type).toBe('unknown');
    expect(result.requirements).toEqual([]);
  });

  it('rejects requirements without verbatim job evidence', () => {
    const result = centralJobIntelligenceSchema.safeParse({
      requirements: [{
        text: 'SAP S/4HANA Retail experience',
        category: 'skill',
        mandatory: true,
        importance: 5,
        quote: '',
      }],
      jobCoverageConfidence: 0.9,
    });
    expect(result.success).toBe(false);
  });
});
