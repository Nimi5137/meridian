import { z } from 'zod';

export const centralRequirementCategorySchema = z.enum([
  'skill', 'experience', 'responsibility', 'education', 'license',
  'language', 'location', 'work_preference', 'employment_type',
  'compensation', 'industry', 'seniority', 'constraint', 'other',
]);

export const centralJobIntelligenceSchema = z.object({
  summary: z.string().default(''),
  job_family: z.string().default(''),
  industry_tags: z.array(z.string()).default([]),
  seniority: z.string().default('unknown'),
  workplace_arrangement: z.string().default('unknown'),
  employment_type: z.string().default('unknown'),
  skills: z.array(z.string()).default([]),
  requirements: z.array(z.object({
    text: z.string(),
    // Provider labels are normalized to the controlled taxonomy after parsing.
    category: z.string(),
    mandatory: z.boolean(),
    importance: z.number(),
    quote: z.string(),
    context: z.string().default(''),
  })).default([]),
  jobCoverageConfidence: z.number().default(0),
}).strict();

export type CentralJobIntelligence = z.infer<typeof centralJobIntelligenceSchema>;
