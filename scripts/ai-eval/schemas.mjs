export const cvExtractionSchema = {
  type: 'object',
  properties: {
    full_name: { type: 'string', maxLength: 120 },
    headline: { type: 'string', maxLength: 200 },
    location: { type: 'string', maxLength: 200 },
    summary: { type: 'string', maxLength: 6000 },
    skills: { type: 'string', maxLength: 3000 },
  },
  required: ['full_name', 'headline', 'location', 'summary', 'skills'],
  additionalProperties: false,
};

export const centralJobIntelligenceSchema = {
  type: 'object',
  properties: {
    summary: { type: 'string', maxLength: 400 },
    job_family: { type: 'string', maxLength: 120 },
    industry_tags: { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 6 },
    seniority: { type: 'string', enum: ['entry_level', 'graduate', 'experienced', 'senior', 'executive', 'unknown'] },
    workplace_arrangement: { type: 'string', enum: ['remote', 'hybrid', 'on_site', 'unknown'] },
    employment_type: { type: 'string', enum: ['full_time', 'part_time', 'contract', 'temporary', 'internship', 'apprenticeship', 'casual', 'unknown'] },
    skills: { type: 'array', items: { type: 'string', maxLength: 120 }, maxItems: 20 },
    requirements: {
      type: 'array',
      maxItems: 8,
      items: {
        type: 'object',
        properties: {
          text: { type: 'string', minLength: 2, maxLength: 300 },
          category: { type: 'string', minLength: 2, maxLength: 40 },
          mandatory: { type: 'boolean' },
          importance: { type: 'integer', minimum: 1, maximum: 5 },
          quote: { type: 'string', minLength: 2, maxLength: 200 },
          context: { type: 'string', maxLength: 150 },
        },
        required: ['text', 'category', 'mandatory', 'importance', 'quote', 'context'],
        additionalProperties: false,
      },
    },
    jobCoverageConfidence: { type: 'number', minimum: 0, maximum: 1 },
  },
  required: [
    'summary',
    'job_family',
    'industry_tags',
    'seniority',
    'workplace_arrangement',
    'employment_type',
    'skills',
    'requirements',
    'jobCoverageConfidence',
  ],
  additionalProperties: false,
};
