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
