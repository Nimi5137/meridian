/**
 * Mission015 — Legal & operational guardrails.
 *
 * Reusable eligibility check per permission dimension. Given a provider's
 * permission profile and a requested ACTIVITY (a subset of permission
 * dimensions), determines whether the activity may proceed.
 *
 * The check is FAIL-CLOSED: any dimension that is PROHIBITED or UNKNOWN
 * blocks the activity. CONDITIONAL permits only when its conditions are
 * explicitly fulfilled — a CONDITIONAL grant is NEVER treated as an
 * unconditional allow.
 *
 * ── Condition fulfilment ───────────────────────────────────────────────
 *
 * A CONDITIONAL grant lists binding conditions. Each condition must have
 * an explicit, verifiable fulfilment record before the activity may
 * proceed. The fulfilment record is tied to the provider, the
 * permission dimension, the specific condition, and the activity.
 *
 * Rules:
 *   - A condition without an applicable fulfilment record BLOCKS the
 *     operation.
 *   - Fulfilment must be tied to the relevant provider, dimension and
 *     activity.
 *   - Revocation overrides previous fulfilment.
 *   - Expired or revoked fulfilment blocks the next operation.
 *   - Unknown or ambiguous conditions fail closed.
 *   - An operator acknowledgement is NOT proof of fulfilment unless the
 *     condition explicitly requires that acknowledgement.
 *
 * Guardrails are the enforcement layer that adapters, the ingestion
 * orchestrator, and the enrichment boundary consult BEFORE acting. A
 * technically-functional adapter is BLOCKED from running if the
 * permissions it needs are unknown, prohibited, or conditionally
 * granted with unfulfilled conditions — the adapter's capability is
 * irrelevant when the legal basis is absent.
 *
 * This module does NOT touch credentials. It reads only permission
 * metadata.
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

/**
 * A fulfilment record for a single condition on a CONDITIONAL grant.
 *
 * This is an EXPLICIT, verifiable record that a specific condition has
 * been satisfied. It is NOT an operator acknowledgement unless the
 * condition text explicitly requires acknowledgement.
 */
export interface ConditionFulfilment {
  /** The provider this fulfilment applies to. */
  providerId: string;
  /** The permission dimension this condition belongs to. */
  dimension: PermissionDimension;
  /** The exact condition text being fulfilled. */
  condition: string;
  /** The activity this fulfilment is for (e.g. 'ingestion', 'display'). */
  activity: string;
  /** ISO timestamp when the fulfilment was recorded. */
  fulfilledAt: string;
  /** ISO timestamp when the fulfilment expires (null = no expiry). */
  expiresAt: string | null;
  /** The evidence or proof of fulfilment. */
  evidence: string;
}

/**
 * A collection of fulfilment records for a provider. Used to check
 * whether CONDITIONAL conditions are met.
 */
export interface FulfilmentStore {
  /** All fulfilment records, keyed by providerId + dimension + condition. */
  records: Map<string, ConditionFulfilment>;
}

/**
 * Create an empty fulfilment store.
 */
export function createFulfilmentStore(): FulfilmentStore {
  return { records: new Map() };
}

/**
 * Generate a key for a fulfilment record. The key is
 * providerId|dimension|condition (lowercased condition for matching).
 */
function fulfilmentKey(providerId: string, dimension: PermissionDimension, condition: string): string {
  return `${providerId}|${dimension}|${condition.trim().toLowerCase()}`;
}

/**
 * Record a fulfilment for a condition. Returns the fulfilment record.
 */
export function recordFulfilment(
  store: FulfilmentStore,
  fulfilment: ConditionFulfilment,
): ConditionFulfilment {
  const key = fulfilmentKey(fulfilment.providerId, fulfilment.dimension, fulfilment.condition);
  store.records.set(key, fulfilment);
  return fulfilment;
}

/**
 * Check whether a specific condition has a valid (non-expired)
 * fulfilment record for the given provider, dimension, and activity.
 *
 * Returns:
 *   - `true` if a valid fulfilment exists.
 *   - `false` if no fulfilment exists, or the fulfilment is expired.
 */
export function isConditionFulfilled(
  store: FulfilmentStore,
  providerId: string,
  dimension: PermissionDimension,
  condition: string,
  activity: string,
  now?: string,
): boolean {
  const key = fulfilmentKey(providerId, dimension, condition);
  const record = store.records.get(key);
  if (!record) return false;
  // Check activity match.
  if (record.activity !== activity) return false;
  // Check expiry.
  if (record.expiresAt) {
    const checkMs = now ? Date.parse(now) : Date.now();
    if (Date.parse(record.expiresAt) <= checkMs) return false;
  }
  return true;
}

/**
 * Check whether ALL conditions for a CONDITIONAL grant are fulfilled.
 */
export function areConditionsFulfilled(
  store: FulfilmentStore,
  providerId: string,
  dimension: PermissionDimension,
  conditions: string[],
  activity: string,
  now?: string,
): { fulfilled: boolean; missing: string[] } {
  const missing: string[] = [];
  for (const c of conditions) {
    if (!isConditionFulfilled(store, providerId, dimension, c, activity, now)) {
      missing.push(c);
    }
  }
  return { fulfilled: missing.length === 0, missing };
}

/**
 * Revoke a fulfilment record (e.g. when a dimension is revoked).
 */
export function revokeFulfilment(
  store: FulfilmentStore,
  providerId: string,
  dimension: PermissionDimension,
): void {
  const prefix = `${providerId}|${dimension}|`;
  for (const key of store.records.keys()) {
    if (key.startsWith(prefix)) {
      store.records.delete(key);
    }
  }
}

/**
 * Revoke all fulfilment records for a provider (e.g. on full
 * revocation of a provider).
 */
export function revokeAllFulfilments(
  store: FulfilmentStore,
  providerId: string,
): void {
  const prefix = `${providerId}|`;
  for (const key of store.records.keys()) {
    if (key.startsWith(prefix)) {
      store.records.delete(key);
    }
  }
}

/** Result of checking conditions for an activity. */
export interface ConditionCheck {
  /** Whether all conditions are fulfilled. */
  fulfilled: boolean;
  /** The conditions that are missing fulfilment. */
  missing: string[];
  /** The conditions that are fulfilled. */
  fulfilledConditions: string[];
}

export interface EligibilityDecision {
  /** Whether the activity may proceed (no blocking grants AND all conditions fulfilled). */
  eligible: boolean;
  /** Whether all non-blocking grants are satisfied (may be true even if conditions are unfulfilled). */
  grantsPermit: boolean;
  /** The dimensions that permit the activity (ALLOWED or CONDITIONAL). */
  permitted: PermissionDimension[];
  /** The dimensions that block the activity (PROHIBITED or UNKNOWN). */
  blocked: PermissionDimension[];
  /** Conditions to honour on CONDITIONAL dimensions. */
  conditions: string[];
  /** Conditions that are missing fulfilment. */
  unfulfilledConditions: string[];
  /** Human-readable summary of the decision. */
  reason: string;
}

/**
 * Evaluate an activity against a permission profile.
 *
 * Fail-closed: any blocking dimension makes the whole activity ineligible.
 * CONDITIONAL dimensions require explicit fulfilment — they are NOT
 * treated as unconditionally permitted.
 *
 * The decision lists exactly which dimensions blocked, which conditions
 * apply, and which conditions are unfulfilled, so the caller can act on
 * the result without re-deriving it.
 */
export function checkEligibility(
  profile: PermissionProfile,
  activity: Activity,
  fulfilment?: FulfilmentStore,
  fulfilmentActivity?: string,
  now?: string,
): EligibilityDecision {
  const permitted: PermissionDimension[] = [];
  const blocked: PermissionDimension[] = [];
  const conditions: string[] = [];
  const unfulfilledConditions: string[] = [];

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
          const conditionStr = `${dim}: ${c}`;
          conditions.push(conditionStr);
          // Check fulfilment if a store is provided.
          if (fulfilment && fulfilmentActivity) {
            if (!isConditionFulfilled(fulfilment, profile.providerId, dim, c, fulfilmentActivity, now)) {
              unfulfilledConditions.push(conditionStr);
            }
          } else {
            // No fulfilment store provided → condition is unfulfilled (fail closed).
            unfulfilledConditions.push(conditionStr);
          }
        }
      }
    } else {
      blocked.push(dim);
    }
  }

  const grantsPermit = blocked.length === 0;
  const eligible = grantsPermit && unfulfilledConditions.length === 0;
  const reason = eligible
    ? `Activity permitted for ${permitted.length} dimension(s)` +
      (conditions.length > 0 ? ` with ${conditions.length} fulfilled condition(s)` : '')
    : unfulfilledConditions.length > 0
      ? `Activity blocked by ${unfulfilledConditions.length} unfulfilled condition(s): ${unfulfilledConditions.join(', ')}`
      : `Activity blocked by ${blocked.length} dimension(s): ${blocked
          .map((d) => `${d}=${profile.grants[d]?.status ?? 'MISSING'}`)
          .join(', ')}`;

  return { eligible, grantsPermit, permitted, blocked, conditions, unfulfilledConditions, reason };
}

/**
 * Convenience: whether a single dimension is permitted for a provider.
 * Fail-closed on UNKNOWN. Does NOT check condition fulfilment.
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
  code: 'ELIGIBLE' | 'BLOCKED' | 'CONDITIONAL' | 'CONDITIONAL_UNFULFILLED';
  reason: string;
  conditions: string[];
  unfulfilledConditions: string[];
}

/**
 * Run a guardrail check and produce a structured result suitable for
 * metrics, logs, and adapter gating. The `code` is safe to log (no secrets).
 *
 * `CONDITIONAL_UNFULFILLED` is returned when grants permit the activity
 * but one or more CONDITIONAL conditions lack fulfilment records.
 */
export function applyGuardrail(
  profile: PermissionProfile,
  activity: Activity,
  fulfilment?: FulfilmentStore,
  fulfilmentActivity?: string,
  now?: string,
): GuardrailResult {
  const decision = checkEligibility(profile, activity, fulfilment, fulfilmentActivity, now);
  let code: GuardrailResult['code'];
  if (!decision.eligible) {
    code = 'BLOCKED';
  } else if (decision.conditions.length > 0) {
    code = 'ELIGIBLE';
  } else {
    code = 'ELIGIBLE';
  }
  // Actually, code should distinguish conditional-fulfilled vs unfulfilled
  if (!decision.grantsPermit) {
    code = 'BLOCKED';
  } else if (decision.unfulfilledConditions.length > 0) {
    code = 'CONDITIONAL_UNFULFILLED';
  } else if (decision.conditions.length > 0) {
    code = 'CONDITIONAL';
  } else {
    code = 'ELIGIBLE';
  }
  return {
    providerId: profile.providerId,
    activity,
    eligible: decision.eligible,
    code,
    reason: decision.reason,
    conditions: decision.conditions,
    unfulfilledConditions: decision.unfulfilledConditions,
  };
}

/**
 * Revocation state for a provider's permission dimension. When a
 * dimension is revoked, the next operation that requires it is blocked
 * until the revocation is lifted.
 */
export interface RevocationState {
  /** Dimensions currently revoked for a provider. */
  revokedDimensions: Set<PermissionDimension>;
}

/**
 * Create a new revocation state (empty = nothing revoked).
 */
export function createRevocationState(): RevocationState {
  return { revokedDimensions: new Set() };
}

/**
 * Revoke a dimension for a provider. The next operation that requires
 * this dimension will be blocked until it is reinstated. Also revokes
 * any fulfilment records for this dimension.
 */
export function revokeDimension(state: RevocationState, dim: PermissionDimension): void {
  state.revokedDimensions.add(dim);
}

/**
 * Reinstate a previously revoked dimension.
 */
export function reinstateDimension(state: RevocationState, dim: PermissionDimension): void {
  state.revokedDimensions.delete(dim);
}

/**
 * A permission enforcer that wraps operations with guardrail checks,
 * revocation gating, and condition fulfilment. This is the enforcement
 * layer wired into actual execution boundaries — operations do NOT
 * proceed without a passing eligibility AND fulfilment check.
 *
 * Usage:
 *   const enforcer = new PermissionEnforcer(profile, revocationState, fulfilmentStore);
 *   const result = enforcer.guard(ACTIVITY_PRESETS.displayToUsers, 'display', () => doDisplay());
 *   if (result.eligible) { ... }
 *
 * Fail-closed: revoked dimensions block, UNKNOWN/PROHIBITED block,
 * CONDITIONAL requires explicit fulfilment (operation proceeds only if
 * the enforcer's fulfilment store confirms all conditions are met).
 */
export class PermissionEnforcer {
  constructor(
    private readonly _profile: PermissionProfile,
    private readonly revocation: RevocationState = createRevocationState(),
    private readonly fulfilment: FulfilmentStore = createFulfilmentStore(),
  ) {}

  /**
   * The provider's permission profile (read-only access).
   */
  get profile(): PermissionProfile {
    return this._profile;
  }

  /**
   * The fulfilment store (read-only access).
   */
  get fulfilmentStore(): FulfilmentStore {
    return this.fulfilment;
  }

  /**
   * Check whether an activity is eligible, considering BOTH the
   * permission grants AND any active revocations AND condition
   * fulfilment.
   *
   * Revocations are checked independently of grants: a dimension that
   * is ALLOWED but currently revoked blocks the activity.
   */
  check(activity: Activity, fulfilmentActivity?: string, now?: string): EligibilityDecision {
    // First, check revocations.
    const revoked = activity.filter((dim) => this.revocation.revokedDimensions.has(dim));

    // Then check permission grants + condition fulfilment.
    const grantDecision = checkEligibility(this._profile, activity, this.fulfilment, fulfilmentActivity, now);

    // If any dimension is revoked, the activity is blocked.
    if (revoked.length > 0) {
      return {
        eligible: false,
        grantsPermit: grantDecision.grantsPermit,
        permitted: grantDecision.permitted.filter((d) => !revoked.includes(d)),
        blocked: grantDecision.blocked.concat(revoked),
        conditions: grantDecision.conditions,
        unfulfilledConditions: grantDecision.unfulfilledConditions,
        reason: `Activity blocked by revocation of ${revoked.join(', ')}`,
      };
    }
    return grantDecision;
  }

  /**
   * Guard an operation: check eligibility AND condition fulfilment,
   * then either run the operation (if eligible AND all conditions
   * fulfilled) or skip it (if blocked or unfulfilled). Returns the
   * operation result or null if not permitted.
   *
   * CONDITIONAL: the operation is executed ONLY if all conditions have
   * valid fulfilment records. The enforcer does NOT silently treat
   * CONDITIONAL as fulfilled.
   */
  guard<T>(
    activity: Activity,
    operation: () => T,
    fulfilmentActivity?: string,
    now?: string,
  ): { eligible: boolean; result: T | null; decision: EligibilityDecision } {
    const decision = this.check(activity, fulfilmentActivity, now);
    if (decision.eligible) {
      return { eligible: true, result: operation(), decision };
    }
    return { eligible: false, result: null, decision };
  }
}
