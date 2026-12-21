import { z } from 'zod';

export const centralRequirementCategorySchema = z.enum([
  'skill', 'experience', 'responsibility', 'education', 'license',
  'language', 'location', 'work_preference', 'employment_type',
  'compensation', 'industry', 'seniority', 'constraint', 'other',
]);

export const centralJobIntelligenceSchema = z.object({
  extraction_method: z.enum(['ai', 'deterministic']).default('ai'),
  summary: z.string().max(400).default(''),
  job_family: z.string().max(120).default(''),
  industry_tags: z.array(z.string().max(80)).max(6).default([]),
  seniority: z.enum(['entry_level', 'graduate', 'experienced', 'senior', 'executive', 'unknown']).default('unknown'),
  workplace_arrangement: z.enum(['remote', 'hybrid', 'on_site', 'unknown']).default('unknown'),
  employment_type: z.enum(['full_time', 'part_time', 'contract', 'temporary', 'internship', 'apprenticeship', 'casual', 'unknown']).default('unknown'),
  skills: z.array(z.string().max(120)).max(20).default([]),
  requirements: z.array(z.object({
    text: z.string().min(2).max(300),
    // Provider labels are normalized to the controlled taxonomy after parsing.
    category: z.string().min(2).max(40),
    mandatory: z.boolean(),
    importance: z.number().int().min(1).max(5),
    quote: z.string().min(2).max(200),
    context: z.string().max(150).default(''),
  })).max(8).default([]),
  jobCoverageConfidence: z.number().min(0).max(1).default(0),
}).strict();

export type CentralJobIntelligence = z.infer<typeof centralJobIntelligenceSchema>;
