/**
 * Mission015 — Legal & operational guardrails.
 *
 * Reusable eligibility check per permission dimension. Given a provider's
 * permission profile and a requested ACTIVITY (a subset of permission
 * dimensions), determines whether the activity may proceed.
 *
 * The check is FAIL-CLOSED: any dimension that is PROHIBITED or UNKNOWN
 * blocks the activity. CONDITIONAL permits but surfaces the conditions the
 * caller must honour.
 *
 * Guardrails are the enforcement layer that adapters, the ingestion
 * orchestrator, and the enrichment boundary consult BEFORE acting. A
 * technically-functional adapter is BLOCKED from running if the permissions
 * it needs are unknown or prohibited — the adapter's capability is
 * irrelevant when the legal basis is absent.
 *
 * This module does NOT touch credentials. It reads only permission metadata.
 */

import {
  ALL_PERMISSION_DIMENSIONS,
  BLOCKING_STATUSES,
  type PermissionDimension,
  type PermissionProfile,
  type PermissionStatus,
  blocks,
  permits,
} from './permissions';

/**
 * An activity is expressed as the set of permission dimensions it requires.
 * For example, "fetch and store metadata" requires automated_access and
 * metadata_storage. "Store full descriptions" additionally requires
 * full_description_storage.
 */
export type Activity = readonly PermissionDimension[];

export interface EligibilityDecision {
  /** Whether the activity may proceed. */
  eligible: boolean;
  /** The dimensions that permit the activity (ALLOWED or CONDITIONAL). */
  permitted: PermissionDimension[];
  /** The dimensions that block the activity (PROHIBITED or UNKNOWN). */
  blocked: PermissionDimension[];
  /** Conditions to honour on CONDITIONAL dimensions. */
  conditions: string[];
  /** Human-readable summary of the decision. */
  reason: string;
}

/**
 * Evaluate an activity against a permission profile.
 *
 * Fail-closed: any blocking dimension makes the whole activity ineligible.
 * The decision lists exactly which dimensions blocked and which conditions
 * apply, so the caller can act on the result (skip, log, or surface to an
 * operator) without re-deriving it.
 */
export function checkEligibility(
  profile: PermissionProfile,
  activity: Activity,
): EligibilityDecision {
  const permitted: PermissionDimension[] = [];
  const blocked: PermissionDimension[] = [];
  const conditions: string[] = [];

  for (const dim of activity) {
    const grant = profile.grants[dim];
    if (!grant) {
      // Defensive: an activity dimension missing from the profile is treated
      // as UNKNOWN (fail closed).
      blocked.push(dim);
      continue;
    }
    if (permits(grant.status)) {
      permitted.push(dim);
      if (grant.status === 'CONDITIONAL') {
        for (const c of grant.conditions) {
          conditions.push(`${dim}: ${c}`);
        }
      }
    } else {
      blocked.push(dim);
    }
  }

  const eligible = blocked.length === 0;
  const reason = eligible
    ? `Activity permitted for ${permitted.length} dimension(s)` +
      (conditions.length > 0 ? ` with ${conditions.length} condition(s)` : '')
    : `Activity blocked by ${blocked.length} dimension(s): ${blocked
        .map((d) => `${d}=${profile.grants[d]?.status ?? 'MISSING'}`)
        .join(', ')}`;

  return { eligible, permitted, blocked, conditions, reason };
}

/**
 * Convenience: whether a single dimension is permitted for a provider.
 * Fail-closed on UNKNOWN.
 */
export function isDimensionPermitted(
  profile: PermissionProfile,
  dimension: PermissionDimension,
): boolean {
  const g = profile.grants[dimension];
  return Boolean(g) && permits(g.status);
}

/**
 * Convenience: whether a dimension BLOCKS a provider (PROHIBITED or UNKNOWN).
 */
export function isDimensionBlocked(
  profile: PermissionProfile,
  dimension: PermissionDimension,
): boolean {
  const g = profile.grants[dimension];
  return !g || BLOCKING_STATUSES.has(g.status as PermissionStatus) || blocks(g.status);
}

/**
 * Standard activity presets for common ingestion operations. These encode
 * the mission's permission dimensions into concrete activities so callers
 * don't re-enumerate dimensions and risk drift.
 */
export const ACTIVITY_PRESETS = {
  /** Fetch provider data over the network (automated access). */
  fetch: ['automated_access'] as Activity,
  /** Store job metadata (source, title, employer, etc.). */
  storeMetadata: ['metadata_storage'] as Activity,
  /** Store full job descriptions. */
  storeDescriptions: ['full_description_storage'] as Activity,
  /** Display listings to end users. */
  displayToUsers: ['user_facing_display'] as Activity,
  /** Send listings to an AI provider for enrichment. */
  aiEnrich: ['ai_processing'] as Activity,
  /** Create derived datasets (aggregations, analytics, embeddings). */
  deriveData: ['derived_data'] as Activity,
  /** Redistribute data to third parties. */
  redistribute: ['redistribution'] as Activity,
  /** Deep-link to the provider's original application/listing page. */
  deepLink: ['deep_linking'] as Activity,
  /** Facilitate applications to the provider (link-out / apply flows). */
  facilitateApplication: ['application_facilitation'] as Activity,
  /** Commercial use of the data (subscriptions, paid features). */
  commercialUse: ['commercial_use'] as Activity,
} as const;

/**
 * Validate an activity: all dimensions must be known permission dimensions.
 * Returns an error list (empty = valid).
 */
export function validateActivity(activity: Activity): string[] {
  const errors: string[] = [];
  const known = new Set(ALL_PERMISSION_DIMENSIONS);
  for (const dim of activity) {
    if (!known.has(dim)) {
      errors.push(`Unknown permission dimension in activity: "${dim}"`);
    }
  }
  return errors;
}

/**
 * A guardrail result for a provider + activity, including a stable code for
 * logging and metrics (no provider secrets in the code).
 */
export interface GuardrailResult {
  providerId: string;
  activity: Activity;
  eligible: boolean;
  code: 'ELIGIBLE' | 'BLOCKED' | 'CONDITIONAL';
  reason: string;
  conditions: string[];
}

/**
 * Run a guardrail check and produce a structured result suitable for
 * metrics, logs, and adapter gating. The `code` is safe to log (no secrets).
 */
export function applyGuardrail(
  profile: PermissionProfile,
  activity: Activity,
): GuardrailResult {
  const decision = checkEligibility(profile, activity);
  const code: GuardrailResult['code'] = decision.eligible
    ? decision.conditions.length > 0
      ? 'CONDITIONAL'
      : 'ELIGIBLE'
    : 'BLOCKED';
  return {
    providerId: profile.providerId,
    activity,
    eligible: decision.eligible,
    code,
    reason: decision.reason,
    conditions: decision.conditions,
  };
}
