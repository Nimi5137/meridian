export const CV_SECTION_IDS = ['experience', 'education', 'projects', 'additional'] as const;
export type CvSectionId = (typeof CV_SECTION_IDS)[number];
export const DEFAULT_CV_SECTION_ORDER: CvSectionId[] = ['experience', 'education', 'projects', 'additional'];

export function normalizeCvSectionOrder(value: unknown): CvSectionId[] {
  const valid = Array.isArray(value)
    ? value.filter((item): item is CvSectionId =>
        typeof item === 'string' && (CV_SECTION_IDS as readonly string[]).includes(item))
    : [];
  const unique = valid.filter((item, index) => valid.indexOf(item) === index);
  return [...unique, ...DEFAULT_CV_SECTION_ORDER.filter((item) => !unique.includes(item))];
}

export type RequirementAssessmentStatus = 'demonstrated' | 'listed' | 'transferable' | 'not_evidenced';
export interface RequirementAssessmentInput {
  requirement: string;
  status: RequirementAssessmentStatus;
  evidence: Array<{ source_ref: string; quote: string }>;
}
export interface RequirementCoverage {
  assessment_status: 'complete' | 'unavailable';
  requirement_assessments: RequirementAssessmentInput[];
  represented_requirements: string[];
  requirements_to_review: string[];
}

function normalizeRequirement(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

/**
 * Use an explicit, one-to-one evidence assessment instead of guessing that a
 * requirement is met because the same words happen to appear in the CV.
 * Missing or partial model output fails closed to "not assessed".
 */
export function resolveRequirementCoverage(
  requirements: readonly string[],
  assessments: readonly RequirementAssessmentInput[] | undefined,
): RequirementCoverage {
  const cleanRequirements = requirements.map((item) => item.trim()).filter(Boolean);
  if (!cleanRequirements.length) {
    return {
      assessment_status: 'complete',
      requirement_assessments: [],
      represented_requirements: [],
      requirements_to_review: [],
    };
  }
  if (!assessments || assessments.length !== cleanRequirements.length) {
    return {
      assessment_status: 'unavailable',
      requirement_assessments: [],
      represented_requirements: [],
      requirements_to_review: cleanRequirements,
    };
  }

  const byRequirement = new Map<string, RequirementAssessmentInput>();
  for (const assessment of assessments) {
    const key = normalizeRequirement(assessment.requirement);
    if (!key || byRequirement.has(key)) {
      return {
        assessment_status: 'unavailable',
        requirement_assessments: [],
        represented_requirements: [],
        requirements_to_review: cleanRequirements,
      };
    }
    byRequirement.set(key, assessment);
  }

  const ordered: RequirementAssessmentInput[] = [];
  for (const requirement of cleanRequirements) {
    const assessment = byRequirement.get(normalizeRequirement(requirement));
    if (!assessment) {
      return {
        assessment_status: 'unavailable',
        requirement_assessments: [],
        represented_requirements: [],
        requirements_to_review: cleanRequirements,
      };
    }
    if (assessment.status === 'not_evidenced' ? assessment.evidence.length !== 0 : assessment.evidence.length === 0) {
      return {
        assessment_status: 'unavailable',
        requirement_assessments: [],
        represented_requirements: [],
        requirements_to_review: cleanRequirements,
      };
    }
    ordered.push({ ...assessment, requirement });
  }

  return {
    assessment_status: 'complete',
    requirement_assessments: ordered,
    represented_requirements: ordered
      .filter((item) => item.status === 'demonstrated' || item.status === 'listed')
      .map((item) => item.requirement),
    requirements_to_review: ordered
      .filter((item) => item.status === 'transferable' || item.status === 'not_evidenced')
      .map((item) => item.requirement),
  };
}
