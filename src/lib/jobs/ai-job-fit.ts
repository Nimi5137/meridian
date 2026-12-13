import { z } from 'zod';

const categorySchema = z.enum([
  'skill', 'experience', 'responsibility', 'education', 'license',
  'language', 'location', 'work_preference', 'employment_type', 'compensation', 'industry', 'seniority', 'constraint', 'other',
]);

export const aiMatchSchema = z.object({
  score: z.number().int().min(0).max(100),
  explanation: z.string().min(1).max(2000),
  strengths: z.array(z.string().min(1).max(500)).max(8),
  gaps: z.array(z.string().min(1).max(500)).max(8),
  eligibility_concerns: z.array(z.string().min(1).max(500)).max(8),
  opportunities: z.array(z.string().min(1).max(500)).max(8),
  jobCoverageConfidence: z.number().min(0).max(1),
  requirements: z.array(z.object({
    text: z.string().min(1).max(500),
    category: categorySchema,
    mandatory: z.boolean(),
    importance: z.number().int().min(1).max(5),
    status: z.enum(['MET', 'PARTIAL', 'NOT_MET', 'UNKNOWN']),
    matchScore: z.number().min(0).max(100),
    candidateEvidenceQuote: z.string().max(600).nullable(),
    jobEvidenceQuote: z.string().min(1).max(600),
    rationale: z.string().min(1).max(800),
    confidence: z.number().min(0).max(1),
  })).max(40),
}).strict();

export type AiMatchAssessment = z.infer<typeof aiMatchSchema>;

const CATEGORY_WEIGHTS: Record<z.infer<typeof categorySchema>, number> = {
  skill: 25,
  experience: 25,
  responsibility: 15,
  education: 10,
  license: 10,
  language: 10,
  location: 4,
  work_preference: 3,
  employment_type: 2,
  compensation: 2,
  industry: 10,
  seniority: 10,
  constraint: 5,
  other: 5,
};

function normalizeEvidence(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, ' ').trim();
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Turn the AI's semantic requirement-by-requirement comparison into a
 * deterministic, evidence-checked result. The model never supplies the final
 * aggregate score: it supplies assessments, and this function calculates it.
 */
export function scoreAiJobFit(input: {
  description: string;
  candidateEvidenceText: string;
  assessment: AiMatchAssessment;
}) {
  const { description, candidateEvidenceText, assessment } = input;
  const jobText = normalizeEvidence(description);
  const candidateText = normalizeEvidence(candidateEvidenceText);
  const seen = new Set<string>();
  const checked = assessment.requirements.flatMap((item) => {
    const key = normalizeEvidence(item.text);
    if (!key || seen.has(key)) return [];
    seen.add(key);

    // Every requirement must be traceable to the supplied job description.
    const jobQuoteValid = jobText.includes(normalizeEvidence(item.jobEvidenceQuote));
    // Positive/negative candidate conclusions require a verbatim profile quote.
    const candidateQuote = item.candidateEvidenceQuote?.trim() ?? '';
    const candidateQuoteValid = Boolean(candidateQuote) &&
      candidateText.includes(normalizeEvidence(candidateQuote));

    let status = item.status;
    let matchScore = Math.round(item.matchScore);
    let rationale = item.rationale;

    if (!jobQuoteValid) {
      status = 'UNKNOWN';
      matchScore = 0;
      rationale = 'The requirement could not be verified against the source job description.';
    } else if (status !== 'UNKNOWN' && !candidateQuoteValid) {
      status = 'UNKNOWN';
      matchScore = 0;
      rationale = 'The AI assessment did not provide verifiable candidate-profile evidence; this requirement remains unknown.';
    } else if (status === 'MET') {
      matchScore = clamp(matchScore, 80, 100);
    } else if (status === 'PARTIAL') {
      matchScore = clamp(matchScore, 25, 79);
    } else if (status === 'NOT_MET') {
      matchScore = clamp(matchScore, 0, 24);
    } else {
      matchScore = 0;
    }

    return [{
      ...item,
      status,
      matchScore,
      rationale,
      candidateEvidenceQuote: candidateQuoteValid ? candidateQuote : null,
      weight: CATEGORY_WEIGHTS[item.category] * item.importance * (item.mandatory ? 1.25 : 0.75),
    }];
  });

  // No extracted requirements is not a perfect match. It is an unscorable job.
  if (checked.length === 0) {
    return {
      eligibility: 'NEEDS_REVIEW' as const,
      fitScore: 0,
      confidenceScore: 0,
      components: [],
      requirements: [],
      evidence: { supported: [], missing: [], uncertain: ['The job description contains no assessable requirements.'], contradicted: [] },
      recommendation: {
        attractive: [],
        disadvantages: [],
        uncertainties: ['There is not enough job information to calculate a meaningful fit score.'],
        improvements: ['Wait for a complete job description or review the employer posting.'],
      },
      extractionComplete: false,
      experienceMonths: 0,
      scoringMethod: 'ai_evidence_weighted_v1',
    };
  }

  // Normalize within each category first, then apply the category weights.
  // This prevents a job listing many repetitive skills from overwhelming experience.
  const groups = new Map<string, typeof checked>();
  for (const item of checked) {
    const group = groups.get(item.category) ?? [];
    group.push(item);
    groups.set(item.category, group);
  }
  // Unknown is not a failure and is not a success: exclude it from the fit
  // denominator, but let it reduce confidence. If nothing is assessable, fit
  // remains 0 rather than manufacturing a perfect score.
  const assessedGroups = [...groups.entries()].map(([category, items]) => ({
    category,
    items,
    assessedItems: items.filter((item) => item.status !== 'UNKNOWN'),
  }));
  const activeCategoryWeight = assessedGroups.reduce(
    (sum, group) => sum + (group.assessedItems.length
      ? CATEGORY_WEIGHTS[group.category as keyof typeof CATEGORY_WEIGHTS]
      : 0),
    0,
  );
  const components = assessedGroups.map(({ category, items, assessedItems }) => {
    const total = assessedItems.reduce((sum, item) => sum + item.weight, 0);
    const value = total > 0
      ? Math.round(assessedItems.reduce((sum, item) => sum + item.matchScore * item.weight, 0) / total)
      : 0;
    const weight = total > 0 && activeCategoryWeight > 0
      ? CATEGORY_WEIGHTS[category as keyof typeof CATEGORY_WEIGHTS] / activeCategoryWeight
      : 0;
    return {
      name: category.charAt(0).toUpperCase() + category.slice(1),
      value,
      max: 100,
      weight,
      note: `${items.filter((item) => item.status === 'MET').length} met, ${items.filter((item) => item.status === 'PARTIAL').length} partially met, ${items.filter((item) => item.status === 'NOT_MET').length} not met, ${items.filter((item) => item.status === 'UNKNOWN').length} unknown. Unknown requirements are excluded from fit and lower confidence.`,
    };
  });
  const fitScore = activeCategoryWeight > 0
    ? clamp(Math.round(
        components.reduce((sum, component) => sum + component.value * component.weight, 0),
      ), 0, 100)
    : 0;

  const totalWeight = checked.reduce((sum, item) => sum + item.weight, 0);
  const evidencedWeight = checked
    .filter((item) => item.status !== 'UNKNOWN')
    .reduce((sum, item) => sum + item.weight, 0);
  const modelConfidence = totalWeight
    ? checked.reduce((sum, item) => sum + item.confidence * item.weight, 0) / totalWeight
    : 0;
  const confidenceScore = Math.round(
    (totalWeight ? evidencedWeight / totalWeight : 0) *
    assessment.jobCoverageConfidence *
    modelConfidence * 100,
  );

  const mandatory = checked.filter((item) => item.mandatory);
  const failedMandatory = mandatory.filter((item) => item.status === 'NOT_MET');
  const uncertainMandatory = mandatory.filter((item) => item.status === 'UNKNOWN' || item.status === 'PARTIAL');
  const eligibility = failedMandatory.length
    ? 'NOT_QUALIFIED' as const
    : uncertainMandatory.length || mandatory.length === 0
      ? 'NEEDS_REVIEW' as const
      : 'QUALIFIED' as const;

  const supported = checked.filter((item) => item.status === 'MET').map((item) => item.text);
  const missing = checked.filter((item) => item.status === 'NOT_MET').map((item) => item.text);
  const uncertain = checked.filter((item) => item.status === 'UNKNOWN' || item.status === 'PARTIAL').map((item) => item.text);
  const contradicted = checked.filter((item) => item.status === 'NOT_MET' && item.mandatory).map((item) => item.text);

  const requirements = checked.map((item) => ({
    text: item.text,
    quote: item.jobEvidenceQuote,
    kind: item.mandatory ? 'mandatory' : 'preferred',
    category: item.category,
    context: `Importance ${item.importance}/5`,
    state: item.status === 'MET' ? 'SATISFIED' :
      item.status === 'NOT_MET' ? 'NOT_SATISFIED' :
      item.status === 'PARTIAL' ? 'UNKNOWN' : 'UNASSESSED',
    profileFacts: item.candidateEvidenceQuote ? [item.candidateEvidenceQuote] : [],
    missing: item.status === 'NOT_MET' || item.status === 'PARTIAL' ? [item.text] : [],
    uncertain: item.status === 'UNKNOWN' || item.status === 'PARTIAL' ? [item.text] : [],
    contradictions: item.status === 'NOT_MET' && item.mandatory ? [item.text] : [],
    rationale: item.rationale,
    matchScore: item.matchScore,
    confidence: item.confidence,
    mandatory: item.mandatory,
    importance: item.importance,
  }));

  return {
    eligibility,
    fitScore,
    confidenceScore,
    components,
    requirements,
    evidence: { supported, missing, uncertain, contradicted },
    recommendation: {
      attractive: supported.slice(0, 8),
      disadvantages: missing.slice(0, 8),
      uncertainties: uncertain.slice(0, 8),
      improvements: [...missing, ...uncertain].slice(0, 8).map((item) => `Clarify or strengthen evidence for: ${item}`),
    },
    extractionComplete: assessment.jobCoverageConfidence >= 0.85,
    experienceMonths: 0,
    scoringMethod: 'ai_evidence_weighted_v1',
  };
}
