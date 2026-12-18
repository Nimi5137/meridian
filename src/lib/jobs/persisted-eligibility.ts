import { z } from 'zod';
import type { EligibilityResult } from './eligibility';

const strings = z.array(z.string().max(2000)).max(100);

const requirementEvidenceSchema = z.object({
  text: z.string().min(1).max(2000),
  quote: z.string().max(2000),
  kind: z.enum(['mandatory', 'preferred']),
  category: z.string().max(80).optional(),
  context: z.string().max(2000).optional(),
  importance: z.number().min(1).max(5).optional(),
  state: z.enum(['SATISFIED', 'NOT_SATISFIED', 'UNKNOWN', 'CONFLICTED', 'UNASSESSED']),
  profileFacts: strings,
  missing: strings,
  uncertain: strings,
  contradictions: strings,
  rationale: z.string().max(3000),
});

const eligibilityResultSchema = z.object({
  eligibility: z.enum(['QUALIFIED', 'NOT_QUALIFIED', 'NEEDS_REVIEW']),
  fitScore: z.number().int().min(0).max(100),
  confidenceScore: z.number().int().min(0).max(100),
  components: z.array(z.object({
    name: z.string().min(1).max(120),
    value: z.number().min(0).max(100),
    max: z.number().positive().max(100),
    weight: z.number().min(0).max(1),
    note: z.string().max(2000),
  })).max(10),
  requirements: z.array(requirementEvidenceSchema).min(1).max(100),
  evidence: z.object({
    supported: strings,
    missing: strings,
    uncertain: strings,
    contradicted: strings,
  }),
  recommendation: z.object({
    attractive: strings,
    disadvantages: strings,
    uncertainties: strings,
    improvements: strings,
  }),
  extractionComplete: z.boolean(),
  experienceMonths: z.number().int().min(0).max(12000),
});

const assessmentMetadataSchema = z.object({
  contentHash: z.string().min(1).max(128),
  requirementCount: z.number().int().min(1).max(8),
  confidence: z.number().min(0.85).max(1),
});

const personalAssessmentEnvelopeSchema = z.object({
  scoringMethod: z.literal('central_ai_personal_v1'),
  centralJobEvaluation: assessmentMetadataSchema,
}).passthrough();

/**
 * Match rows are not trusted merely because they belong to the current user.
 * Only snapshots written by the server, validated against the current central
 * job-evaluation hash and matching the complete deterministic result contract
 * can be rendered as a personal score.
 */
export function parsePersistedEligibility(
  value: unknown,
  expectedCentralContentHash: string,
): EligibilityResult | null {
  const envelope = personalAssessmentEnvelopeSchema.safeParse(value);
  if (!envelope.success || envelope.data.centralJobEvaluation.contentHash !== expectedCentralContentHash) {
    return null;
  }

  const result = eligibilityResultSchema.safeParse(value);
  if (!result.success || result.data.requirements.length !== envelope.data.centralJobEvaluation.requirementCount) {
    return null;
  }

  return result.data as EligibilityResult;
}
