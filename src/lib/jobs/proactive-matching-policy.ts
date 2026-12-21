/**
 * Pure policy helpers for proactive matching. Kept separate from the server-only
 * worker so unit tests can exercise launch gates without importing server code.
 */
export interface ProactiveMatchingFlags {
  enabled: boolean;
  dryRun: boolean;
}

/**
 * Proactive matching is off by default and cannot send alerts in dry-run mode.
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveProactiveMatchingFlags(env: Record<string, string | undefined> = process.env): ProactiveMatchingFlags {
  return {
    enabled: env.PROACTIVE_MATCHING_ENABLED === '1',
    dryRun: env.PROACTIVE_MATCHING_DRY_RUN !== '0',
  };
}

export interface ProactiveEligibilityResult {
  eligibility: string;
  fitScore: number;
  confidenceScore: number;
  extractionComplete: boolean;
}

export interface ProactiveAssessmentDiagnosticsInput {
  eligibility: 'QUALIFIED' | 'NOT_QUALIFIED' | 'NEEDS_REVIEW';
  extractionConfidence: number;
  extractionComplete: boolean;
  requirementCount: number;
  mandatoryStates: readonly string[];
}

export interface ProactiveAssessmentDiagnostics {
  qualified: boolean;
  notQualified: boolean;
  needsReview: boolean;
  lowExtractionConfidence: boolean;
  incompleteExtraction: boolean;
  noExtractedRequirements: boolean;
  hasUnknownMandatory: boolean;
  hasUnassessedMandatory: boolean;
  hasUnsatisfiedMandatory: boolean;
}

/** Classify one assessment for privacy-safe aggregate worker diagnostics. */
export function summarizeProactiveAssessment(
  input: ProactiveAssessmentDiagnosticsInput,
): ProactiveAssessmentDiagnostics {
  return {
    qualified: input.eligibility === 'QUALIFIED',
    notQualified: input.eligibility === 'NOT_QUALIFIED',
    needsReview: input.eligibility === 'NEEDS_REVIEW',
    lowExtractionConfidence: !Number.isFinite(input.extractionConfidence)
      || input.extractionConfidence < 0.75,
    incompleteExtraction: !input.extractionComplete,
    noExtractedRequirements: input.requirementCount === 0,
    hasUnknownMandatory: input.mandatoryStates.some((state) => state === 'UNKNOWN'),
    hasUnassessedMandatory: input.mandatoryStates.some((state) => state === 'UNASSESSED'),
    hasUnsatisfiedMandatory: input.mandatoryStates.some(
      (state) => state === 'NOT_SATISFIED' || state === 'CONFLICTED',
    ),
  };
}

/** Only high-confidence, fully assessed qualified opportunities trigger alerts. */
export function shouldNotifyForProactiveMatch(
  result: ProactiveEligibilityResult,
  minimumFitScore = 70,
  minimumConfidence = 0.6,
): boolean {
  return result.eligibility === 'QUALIFIED'
    && result.extractionComplete
    && result.fitScore >= minimumFitScore
    && result.confidenceScore >= minimumConfidence;
}

/**
 * Proactive match alerts require a saved, explicit opt-in. A missing row or
 * null field may still allow match calculation for the feed, but never sends
 * an alert or email.
 */
export function hasMatchAlertOptIn(
  preferences: { match_alerts?: boolean | null } | null | undefined,
): boolean {
  return preferences?.match_alerts === true;
}
