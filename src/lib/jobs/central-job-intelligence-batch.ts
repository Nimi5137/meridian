/**
 * Bound the number of central job evaluations per scheduled worker run.
 * Deterministic local extraction can use the full 50-job pass; when an external
 * extraction provider is configured, keep the 15-job cap because calls are
 * serialized and throttled to avoid provider bursts and overlapping cron runs.
 */
export function resolveCentralJobIntelligenceBatchLimit(
  extractionProviderConfigured: boolean,
  requested?: number,
): number {
  const defaultLimit = extractionProviderConfigured ? 15 : 50;
  const candidate = typeof requested === 'number' && Number.isFinite(requested)
    ? Math.floor(requested)
    : defaultLimit;
  return Math.max(1, Math.min(candidate, 50));
}
