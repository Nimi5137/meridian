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

export type CentralJobCandidate = {
  id: string;
  description?: unknown;
  discovered_at?: unknown;
  source?: unknown;
};

/** Select pending jobs from one stable page in a predictable oldest-first order. */
export function selectPendingCentralJobs<T extends CentralJobCandidate>(
  jobs: T[],
  completed: ReadonlyMap<string, unknown>,
  latestAttempt: ReadonlyMap<string, number>,
  limit: number,
): T[] {
  return jobs
    .filter((job) => !completed.has(String(job.id)) && String(job.description ?? '').trim().length >= 40)
    .sort((a, b) => {
      const aAttempt = latestAttempt.get(String(a.id));
      const bAttempt = latestAttempt.get(String(b.id));
      if (aAttempt === undefined && bAttempt !== undefined) return -1;
      if (aAttempt !== undefined && bAttempt === undefined) return 1;
      if (aAttempt !== undefined && bAttempt !== undefined && aAttempt !== bAttempt) return aAttempt - bAttempt;
      const aDate = a.discovered_at == null ? Number.POSITIVE_INFINITY : new Date(String(a.discovered_at)).getTime();
      const bDate = b.discovered_at == null ? Number.POSITIVE_INFINITY : new Date(String(b.discovered_at)).getTime();
      const safeA = Number.isFinite(aDate) ? aDate : Number.POSITIVE_INFINITY;
      const safeB = Number.isFinite(bDate) ? bDate : Number.POSITIVE_INFINITY;
      return safeA - safeB || String(a.id).localeCompare(String(b.id));
    })
    .slice(0, Math.max(0, limit));
}

/**
 * Deterministic fallback results are useful for conservative matching while an
 * AI provider is unavailable, but they must not permanently block a later
 * provider-backed evaluation. Preserve deterministic results for sources
 * whose terms prohibit AI processing (for example NAV).
 */
export function filterReusableCentralJobEvaluations<T extends CentralJobCandidate>(
  jobs: readonly T[],
  completed: ReadonlyMap<string, unknown>,
  extractionProviderConfigured: boolean,
  isAiPermitted: (sourceId: string) => boolean,
): Map<string, unknown> {
  if (!extractionProviderConfigured) return new Map(completed);

  const aiEligibleIds = new Set(
    jobs
      .filter((job) => isAiPermitted(String(job.source ?? '')))
      .map((job) => String(job.id)),
  );

  return new Map([...completed].filter(([jobId, value]) => {
    if (!aiEligibleIds.has(jobId)) return true;
    return Boolean(
      value
      && typeof value === 'object'
      && (value as { extraction_method?: unknown }).extraction_method === 'ai',
    );
  }));
}
