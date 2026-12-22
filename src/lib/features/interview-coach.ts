import 'server-only';

/**
 * Interview Coach is a private, staged feature. It is unavailable unless the
 * owner explicitly enables the beta and supplies at least one allowlisted
 * account ID. An empty allowlist always means disabled.
 */
export function interviewCoachEnabledFor(userId: string): boolean {
  if (process.env.MERIDIAN_INTERVIEW_COACH_BETA_ENABLED !== 'true') return false;
  if (!userId || userId.length > 128) return false;
  const allowed = new Set(
    (process.env.MERIDIAN_INTERVIEW_COACH_BETA_USER_IDS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  );
  return allowed.has(userId);
}
