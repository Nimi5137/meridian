import { z } from 'zod';

export const factCategorySchema = z.enum([
  'role_overview',
  'responsibility',
  'required_qualification',
  'preferred_qualification',
  'skill',
  'experience',
  'employment_type',
  'workplace',
  'seniority',
  'compensation',
  'benefit',
]);

const extractedClaimSchema = z.object({
  category: factCategorySchema,
  text: z.string().min(2).max(240),
  // Used only for transient grounding. Evidence is intentionally never persisted.
  evidence: z.string().min(2).max(240),
}).strict();

export const headcountExtractionSchema = z.object({
  claims: z.array(extractedClaimSchema).max(80),
  unknown_fields: z.array(z.string().min(1).max(80)).max(20).default([]),
}).strict();

export const headcountSummarySchema = z.object({
  blocks: z.array(z.object({
    section: z.enum(['overview', 'responsibilities', 'requirements', 'preferred', 'conditions', 'benefits']),
    text: z.string().min(2).max(260),
    fact_refs: z.array(z.string().min(1).max(40)).min(1).max(6),
  }).strict()).min(1).max(16),
}).strict();

export type HeadcountFactCategory = z.infer<typeof factCategorySchema>;
export type HeadcountExtractedFact = {
  id: string;
  category: HeadcountFactCategory;
  text: string;
};

export const headcountDescriptionPresentationSchema = z.object({
  schema_version: z.literal(1),
  source: z.literal('headcountlabs'),
  source_provenance: z.object({
    provider_job_id: z.string().min(1).max(100),
    source_id: z.string().min(1).max(200),
    source_posting_id: z.string().max(500).nullable(),
    posting_url: z.string().url().max(4096),
  }).strict(),
  description_hash: z.string().regex(/^[a-f0-9]{64}$/),
  generated_at: z.string().datetime(),
  provider: z.string().min(1).max(80),
  model: z.string().min(1).max(160),
  rights_review: z.object({
    description_rights_approved: z.literal(true),
    tdm_eligibility_approved: z.literal(true),
    ai_processing_approved: z.literal(true),
  }).strict(),
  facts: z.object({
    items: z.array(z.object({
      id: z.string().min(1).max(40),
      category: factCategorySchema,
      text: z.string().min(2).max(240),
    }).strict()).max(80),
    unknown_fields: z.array(z.string().min(1).max(80)).max(20),
  }).strict(),
  summary: headcountSummarySchema,
}).strict();

export type HeadcountDescriptionPresentation = z.infer<typeof headcountDescriptionPresentationSchema>;

export type HeadcountDescriptionOutcome =
  | { status: 'ready'; descriptionHash: string; presentation: HeadcountDescriptionPresentation }
  | { status: 'blocked' | 'unavailable' | 'failed'; reason: string; descriptionHash?: string };

export type HeadcountDescriptionInput = {
  description: string;
  title: string;
  employer: string;
  currentness: string | null;
  stale: boolean;
  providerJobId: string;
  sourceId: string;
  sourcePostingId?: string | null;
  postingUrl: string;
};

export type HeadcountDescriptionProcessor = (
  input: HeadcountDescriptionInput,
) => Promise<HeadcountDescriptionOutcome>;
