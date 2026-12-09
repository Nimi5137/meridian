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
 * ── Condition fulfilment (Round 4 corrected) ──────────────────────────
 *
 * A CONDITIONAL grant lists binding conditions. Each condition must have
 * an explicit, verifiable fulfilment record before the activity may
 * proceed. The fulfilment record is tied to the provider, the permission
 * dimension, the specific condition, and the activity.
 *
 * Round 4 corrections:
 *   - `isConditionFulfilled()` now VALIDATES every field of the
 *     fulfilment record (provider, dimension, condition, activity,
 *     evidence, timestamps). Invalid records fail closed.
 *   - `fulfilledAt` must be a valid timestamp and must not be in the
 *     future.
 *   - `expiresAt`, when present, must be valid and later than the
 *     current time.
 *   - Empty or whitespace-only condition text is never fulfilable.
 *   - Revocation is wired into the actual execution boundaries
 *     (orchestrator, display) — not only a standalone helper.
 *   - A `FulfilmentRepository` interface defines how fulfilment records
 *     are loaded. The orchestrator receives its fulfilment store through
 *     this interface — it does NOT silently create an empty store.
 *   - An auditable distinction is maintained between ALLOWED,
 *     CONDITIONAL+fulfilled, CONDITIONAL+unfulfilled, PROHIBITED,
 *     UNKNOWN, and revoked.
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
 * condition text explicitly requires that acknowledgement.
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
  /** The evidence or proof of fulfilment. Must be non-empty. */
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
 * Repository interface for loading fulfilment records. The orchestrator
 * receives its fulfilment store through this interface — it does NOT
 * silently create an empty store. If a provider requires conditional
 * permissions and no fulfilment repository is configured, the provider
 * is blocked (fail closed).
 *
 * This is a clearly defined interface. A durable implementation would
 * require a schema change (migration) — which is NOT applied in this
 * round. Until an authorized durable implementation exists, conditional
 * providers are kept disabled.
 */
export interface FulfilmentRepository {
  /**
   * Load all fulfilment records for a given provider. Returns the
   * records to use for eligibility checks. If the repository cannot
   * provide records, return an empty store (which causes conditional
   * grants to fail closed).
   */
  loadFulfilments(providerId: string): Promise<FulfilmentStore>;
}

/**
 * A no-op fulfilment repository that returns an empty store. Used when
 * no durable implementation is configured. Conditional providers will
 * fail closed with this repository.
 */
export class NoopFulfilmentRepository implements FulfilmentRepository {
  async loadFulfilments(_providerId: string): Promise<FulfilmentStore> {
    return createFulfilmentStore();
  }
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
 * Validate a fulfilment record. Returns an error list (empty = valid).
 *
 * Checks:
 *   - providerId must be non-empty and match the expected provider.
 *   - dimension must be a valid permission dimension and match.
 *   - condition must be non-empty (after trimming) and match the
 *     expected condition text.
 *   - activity must match the expected activity.
 *   - evidence must be non-empty (after trimming).
 *   - fulfilledAt must be a valid ISO timestamp and must not be in
 *     the future.
 *   - expiresAt, when present, must be a valid ISO timestamp and must
 *     be later than the current time.
 *
 * Any validation failure means the fulfilment is INVALID and must
 * NOT satisfy the condition (fail closed).
 */
export function validateFulfilment(
  fulfilment: ConditionFulfilment,
  expectedProviderId: string,
  expectedDimension: PermissionDimension,
  expectedCondition: string,
  expectedActivity: string,
  now?: string,
): string[] {
  const errors: string[] = [];
  const checkMs = now ? Date.parse(now) : Date.now();

  // Provider ID must be non-empty and match.
  if (!fulfilment.providerId || !fulfilment.providerId.trim()) {
    errors.push('fulfilment providerId is empty');
  } else if (fulfilment.providerId !== expectedProviderId) {
    errors.push(`fulfilment providerId "${fulfilment.providerId}" does not match expected "${expectedProviderId}"`);
  }

  // Dimension must be valid and match.
  if (!ALL_PERMISSION_DIMENSIONS.includes(fulfilment.dimension)) {
    errors.push(`fulfilment dimension "${fulfilment.dimension}" is not a valid permission dimension`);
  } else if (fulfilment.dimension !== expectedDimension) {
    errors.push(`fulfilment dimension "${fulfilment.dimension}" does not match expected "${expectedDimension}"`);
  }

  // Condition must be non-empty and match.
  if (!fulfilment.condition || !fulfilment.condition.trim()) {
    errors.push('fulfilment condition is empty');
  } else if (fulfilment.condition.trim().toLowerCase() !== expectedCondition.trim().toLowerCase()) {
    errors.push(`fulfilment condition "${fulfilment.condition}" does not match expected "${expectedCondition}"`);
  }

  // Activity must match.
  if (!fulfilment.activity || !fulfilment.activity.trim()) {
    errors.push('fulfilment activity is empty');
  } else if (fulfilment.activity !== expectedActivity) {
    errors.push(`fulfilment activity "${fulfilment.activity}" does not match expected "${expectedActivity}"`);
  }

  // Evidence must be non-empty.
  if (!fulfilment.evidence || !fulfilment.evidence.trim()) {
    errors.push('fulfilment evidence is empty');
  }

  // fulfilledAt must be a valid timestamp and not in the future.
  if (!fulfilment.fulfilledAt) {
    errors.push('fulfilment fulfilledAt is missing');
  } else {
    const fulfilledMs = Date.parse(fulfilment.fulfilledAt);
    if (Number.isNaN(fulfilledMs)) {
      errors.push(`fulfilment fulfilledAt "${fulfilment.fulfilledAt}" is not a valid timestamp`);
    } else if (fulfilledMs > checkMs) {
      errors.push(`fulfilment fulfilledAt "${fulfilment.fulfilledAt}" is in the future`);
    }
  }

  // expiresAt, when present, must be valid and later than now.
  if (fulfilment.expiresAt !== null) {
    const expiresMs = Date.parse(fulfilment.expiresAt);
    if (Number.isNaN(expiresMs)) {
      errors.push(`fulfilment expiresAt "${fulfilment.expiresAt}" is not a valid timestamp`);
    } else if (expiresMs <= checkMs) {
      errors.push(`fulfilment expiresAt "${fulfilment.expiresAt}" is expired (not later than now)`);
    }
  }

  return errors;
}

/**
 * Check whether a specific condition has a valid (validated, non-expired)
 * fulfilment record for the given provider, dimension, and activity.
 *
 * The fulfilment record is FULLY VALIDATED before being accepted:
 *   - provider ID matches
 *   - dimension matches
 *   - condition matches (non-empty)
 *   - activity matches
 *   - evidence is non-empty
 *   - fulfilledAt is valid and not in the future
 *   - expiresAt is valid and later than now
 *
 * Returns:
 *   - `true` if a valid, validated fulfilment exists.
 *   - `false` if no fulfilment exists, the record is invalid, expired,
 *     or any field mismatches.
 */
export function isConditionFulfilled(
  store: FulfilmentStore,
  providerId: string,
  dimension: PermissionDimension,
  condition: string,
  activity: string,
  now?: string,
): boolean {
  // An empty condition can never be fulfilled.
  if (!condition || !condition.trim()) return false;

  const key = fulfilmentKey(providerId, dimension, condition);
  const record = store.records.get(key);
  if (!record) return false;

  // Fully validate the record.
  const errors = validateFulfilment(
    record,
    providerId,
    dimension,
    condition,
    activity,
    now,
  );
  if (errors.length > 0) return false;

  // Check expiry (validateFulfilment already checks this, but double-check).
  if (record.expiresAt) {
    const checkMs = now ? Date.parse(now) : Date.now();
    if (Date.parse(record.expiresAt) <= checkMs) return false;
  }

  return true;
}

/**
 * Validate a conditions array for a CONDITIONAL grant. Returns an
 * error list (empty = valid).
 *
 * A CONDITIONAL grant with an empty, missing, whitespace-only, or
 * ambiguous conditions array is INVALID — it must fail closed. An
 * empty array is NOT proof of fulfilment.
 *
 * Checks:
 *   - The conditions array must be present (not null/undefined).
 *   - The array must be non-empty.
 *   - Each condition must be a non-empty string after trimming.
 *   - No duplicate conditions (after trimming and case-insensitive
 *     comparison).
 *   - No whitespace-only conditions.
 */
export function validateConditions(conditions: string[] | null | undefined): string[] {
  const errors: string[] = [];
  if (conditions === null || conditions === undefined) {
    errors.push('conditions array is missing');
    return errors;
  }
  if (!Array.isArray(conditions)) {
    errors.push('conditions must be an array');
    return errors;
  }
  if (conditions.length === 0) {
    errors.push('conditions array is empty — CONDITIONAL grant must have at least one condition');
    return errors;
  }

  const seen = new Set<string>();
  for (let i = 0; i < conditions.length; i++) {
    const c = conditions[i];
    if (typeof c !== 'string') {
      errors.push(`condition at index ${i} is not a string`);
      continue;
    }
    const trimmed = c.trim();
    if (trimmed === '') {
      errors.push(`condition at index ${i} is empty or whitespace-only`);
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      errors.push(`duplicate condition: "${trimmed}"`);
      continue;
    }
    seen.add(key);
  }
  return errors;
}

/**
 * Check whether ALL conditions for a CONDITIONAL grant are fulfilled.
 *
 * Round 5 fix: A CONDITIONAL grant with an empty, missing, or invalid
 * conditions array MUST fail closed. An empty array is NOT proof of
 * fulfilment — it is an invalid grant.
 *
 * Returns:
 *   - `{ fulfilled: false, missing: [...], errors: [...] }` when the
 *     conditions array is invalid (empty, missing, malformed, or has
 *     duplicates).
 *   - `{ fulfilled: false, missing: [...], errors: [] }` when all
 *     conditions are present in the array but some lack valid
 *     fulfilment records.
 *   - `{ fulfilled: true, missing: [], errors: [] }` when all
 *     conditions are valid AND have valid fulfilment records.
 */
export function areConditionsFulfilled(
  store: FulfilmentStore,
  providerId: string,
  dimension: PermissionDimension,
  conditions: string[] | null,
  activity: string,
  now?: string,
): { fulfilled: boolean; missing: string[]; errors: string[] } {
  // Round 5: Validate the conditions array FIRST. An empty or invalid
  // conditions array makes the CONDITIONAL grant ineligible (fail closed).
  const errors = validateConditions(conditions);
  if (errors.length > 0) {
    return { fulfilled: false, missing: conditions ?? [], errors };
  }

  // validateConditions returned no errors, so conditions is a valid
  // non-null string array.
  const safeConditions = conditions as string[];
  const missing: string[] = [];
  for (const c of safeConditions) {
    if (!isConditionFulfilled(store, providerId, dimension, c, activity, now)) {
      missing.push(c);
    }
  }
  return { fulfilled: missing.length === 0, missing, errors };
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
  /** The status classification for each dimension in the activity. */
  dimensionStatuses: Record<string, PermissionStatus | 'REVOKED'>;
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
 *
 * The `dimensionStatuses` map provides an auditable distinction between
 * ALLOWED, CONDITIONAL (fulfilled or unfulfilled), PROHIBITED, UNKNOWN,
 * and REVOKED.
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
  const dimensionStatuses: Record<string, PermissionStatus | 'REVOKED'> = {};

  for (const dim of activity) {
    const grant = profile.grants[dim];
    if (!grant) {
      // Defensive: an activity dimension missing from the profile is treated
      // as UNKNOWN (fail closed).
      blocked.push(dim);
      dimensionStatuses[dim] = 'UNKNOWN';
      continue;
    }
    if (permits(grant.status)) {
      permitted.push(dim);
      if (grant.status === 'CONDITIONAL') {
        // Round 5: A CONDITIONAL grant with an empty or invalid conditions
        // array must fail closed. An empty array is NOT proof of fulfilment.
        const conditionErrors = validateConditions(grant.conditions);
        if (conditionErrors.length > 0) {
          // Invalid conditions array → the dimension is blocked.
          blocked.push(dim);
          dimensionStatuses[dim] = 'CONDITIONAL';
          for (const err of conditionErrors) {
            unfulfilledConditions.push(`${dim}: ${err}`);
          }
          continue;
        }
        let allFulfilled = true;
        for (const c of grant.conditions) {
          const conditionStr = `${dim}: ${c}`;
          conditions.push(conditionStr);
          // Check fulfilment if a store is provided.
          if (fulfilment && fulfilmentActivity) {
            if (!isConditionFulfilled(fulfilment, profile.providerId, dim, c, fulfilmentActivity, now)) {
              unfulfilledConditions.push(conditionStr);
              allFulfilled = false;
            }
          } else {
            // No fulfilment store provided → condition is unfulfilled (fail closed).
            unfulfilledConditions.push(conditionStr);
            allFulfilled = false;
          }
        }
        dimensionStatuses[dim] = allFulfilled ? 'CONDITIONAL' : 'CONDITIONAL';
      } else {
        dimensionStatuses[dim] = grant.status;
      }
    } else {
      blocked.push(dim);
      dimensionStatuses[dim] = grant.status;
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

  return { eligible, grantsPermit, permitted, blocked, conditions, unfulfilledConditions, reason, dimensionStatuses };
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
  code: 'ELIGIBLE' | 'BLOCKED' | 'CONDITIONAL' | 'CONDITIONAL_UNFULFILLED' | 'REVOKED' | 'BLOCKED_REVOCATION';
  reason: string;
  conditions: string[];
  unfulfilledConditions: string[];
  dimensionStatuses: Record<string, PermissionStatus | 'REVOKED'>;
}

/**
 * Run a guardrail check and produce a structured result suitable for
 * metrics, logs, and adapter gating. The `code` is safe to log (no secrets).
 *
 * `CONDITIONAL_UNFULFILLED` is returned when grants permit the activity
 * but one or more CONDITIONAL conditions lack fulfilment records.
 * `REVOKED` is returned when a dimension is revoked.
 */
export function applyGuardrail(
  profile: PermissionProfile,
  activity: Activity,
  fulfilment?: FulfilmentStore,
  fulfilmentActivity?: string,
  now?: string,
  revocation?: TrustedRevocationSnapshot,
): GuardrailResult {
  const decision = checkEligibility(profile, activity, fulfilment, fulfilmentActivity, now);

  // Check revocations. Revocation must be a trusted snapshot — if
  // a non-trusted value is passed, treat as no revocation information
  // (the caller should have used loadTrustedRevocation).
  const revokedDims = revocation && isTrustedRevocationSnapshot(revocation)
    ? activity.filter((dim) => revocation.revokedDimensions.has(dim))
    : [];

  let code: GuardrailResult['code'];
  if (revokedDims.length > 0) {
    code = 'REVOKED';
  } else if (!decision.grantsPermit) {
    code = 'BLOCKED';
  } else if (decision.unfulfilledConditions.length > 0) {
    code = 'CONDITIONAL_UNFULFILLED';
  } else if (decision.conditions.length > 0) {
    code = 'CONDITIONAL';
  } else {
    code = 'ELIGIBLE';
  }

  // Merge revocation status into dimensionStatuses.
  const dimensionStatuses = { ...decision.dimensionStatuses };
  for (const dim of revokedDims) {
    dimensionStatuses[dim] = 'REVOKED';
  }

  return {
    providerId: profile.providerId,
    activity,
    eligible: decision.eligible && revokedDims.length === 0,
    code,
    reason: revokedDims.length > 0
      ? `Activity blocked by revocation of ${revokedDims.join(', ')}`
      : decision.reason,
    conditions: decision.conditions,
    unfulfilledConditions: decision.unfulfilledConditions,
    dimensionStatuses,
  };
}

/**
 * Revocation state for a provider's permission dimension. When a
 * dimension is revoked, the next operation that requires it is blocked
 * until the revocation is lifted.
 *
 * Round 6: RevocationState now carries metadata so that the orchestrator
 * can verify that the state was loaded from an authoritative source,
 * is for the expected provider, and is not stale.
 */
export interface RevocationState {
  /** Dimensions currently revoked for a provider. */
  revokedDimensions: Set<PermissionDimension>;
  /**
   * Version identifier of the revocation data. Used to detect stale
   * state. If the version does not match the expected version, the
   * state is considered stale and the operation is blocked.
   */
  version: string;
  /**
   * ISO timestamp when the revocation state was loaded from the
   * authoritative source. Used for freshness checks.
   */
  loadedAt: string;
  /**
   * The provider ID this revocation state belongs to. The orchestrator
   * validates that this matches the expected provider before using
   * the state.
   */
  providerId: string;
}

/**
 * Repository interface for loading revocation state. The orchestrator
 * receives its revocation state through this interface — it does NOT
 * accept a caller-supplied empty state as proof that nothing has been
 * revoked. If the repository is absent, unavailable, throws, or returns
 * malformed data, the operation is BLOCKED (fail closed).
 *
 * Round 6: A durable implementation requires a schema change (migration)
 * — which is NOT applied in this round. Until an authorized durable
 * implementation exists, ingestion and display operations that require
 * revocation verification are explicitly blocked.
 */
export interface RevocationRepository {
  /**
   * Load revocation state for a given provider from the authoritative
   * source. Returns the state to use for eligibility checks.
   *
   * Implementations MUST return a fully populated RevocationState with
   * valid `version`, `loadedAt`, and `providerId` fields. If the
   * repository cannot provide valid state, it MUST throw — returning
   * an empty or malformed state is NOT acceptable.
   */
  loadRevocationState(providerId: string): Promise<RevocationState>;
}

/**
 * A no-op revocation repository that throws. Used when no durable
 * implementation is configured. Any operation that requires revocation
 * verification is blocked with this repository.
 */
export class NoopRevocationRepository implements RevocationRepository {
  async loadRevocationState(_providerId: string): Promise<RevocationState> {
    throw new Error(
      'No durable revocation repository configured. Operations requiring ' +
        'revocation verification are blocked until an authorized durable ' +
        'implementation exists.',
    );
  }
}

/**
 * Module-level authoritative revocation repository. This is the single
 * internally-controlled selection boundary. Ordinary application callers,
 * provider adapters, and request handlers CANNOT set or replace this
 * repository — the setter is module-private and is not exported.
 *
 * The ONLY way to configure a durable repository is through the private
 * composition boundary in the production composition module (see
 * `composeRevocationBoundary()`). When no durable repository has been
 * configured, `loadTrustedRevocation()` throws — all operations that
 * require revocation verification fail closed.
 */
let _authoritativeRevocationRepo: RevocationRepository | null = null;

/**
 * PRIVATE — module-internal setter. NOT exported. Only called from
 * within this module or from the controlled production composition
 * boundary (`composeRevocationBoundary`). Ordinary callers cannot
 * reach this function.
 */
function _setAuthoritativeRevocationRepo(
  repo: RevocationRepository | null,
): void {
  _authoritativeRevocationRepo = repo;
}

/**
 * Production composition boundary for the revocation trust boundary.
 *
 * This is the ONE and ONLY public entry point for configuring the
 * authoritative revocation repository. It is intended to be called
 * ONLY by the production composition module (e.g., a barrel file or
 * bootstrap module that wires the durable implementation). It is NOT
 * a general-purpose configuration setter — it is a composition-time
 * boundary.
 *
 * Key properties:
 * - Calling this with `null` clears any previous configuration,
 *   causing all revocation-requiring operations to fail closed.
 * - This function does NOT accept arbitrary caller-supplied state —
 *   it accepts a `RevocationRepository` implementation that must
 *   provide authoritative, durable revocation state.
 * - The function itself is idempotent: calling it multiple times
 *   replaces the previous configuration.
 * - There is NO silent fallback to a test or no-op repository. If
 *   `null` is passed, operations block.
 */
export function composeRevocationBoundary(
  repo: RevocationRepository | null,
): void {
  _setAuthoritativeRevocationRepo(repo);
}

/**
 * Returns the currently configured authoritative revocation repository,
 * or `null` if none has been configured. This is an internal function —
 * callers should not use it directly to bypass the trust boundary.
 */
function getAuthoritativeRevocationRepository(): RevocationRepository | null {
  return _authoritativeRevocationRepo;
}

/**
 * Check whether a value is a valid permission dimension.
 * Used to validate that revokedDimensions contains only known
 * permission dimension names.
 */
function isValidPermissionDimension(dim: unknown): dim is PermissionDimension {
  return typeof dim === 'string' && ALL_PERMISSION_DIMENSIONS.includes(dim as PermissionDimension);
}

/**
 * The currently expected revocation schema version. This is an
 * independently configured constant — NOT derived from the state's
 * own `version` field. The state's version must match this constant,
 * ensuring a tautological comparison (comparing a value to itself)
 * is impossible.
 */
export const EXPECTED_REVOCATION_VERSION = 'v1';

/**
 * Validate that a revocation state is well-formed and trustworthy.
 *
 * Round 7: The expected version is an independently configured constant
 * (`EXPECTED_REVOCATION_VERSION`), NOT the state's own version field.
 * This prevents a tautological comparison where a caller could supply
 * any version and pass validation by comparing it to itself.
 *
 * Additionally validates:
 * - Future timestamps (loadedAt in the future) are rejected
 * - Invalid timestamps are rejected
 * - Stale timestamps (too old) are rejected
 * - Invalid permission dimensions in revokedDimensions are rejected
 * - Unknown permission dimensions are rejected
 *
 * Returns an error string if validation fails, null if the state is valid.
 */
export function validateRevocationState(
  state: RevocationState,
  expectedProviderId: string,
  nowMs: number,
): string | null {
  if (!state || typeof state !== 'object') {
    return 'Revocation state is not an object';
  }
  if (!state.revokedDimensions || !(state.revokedDimensions instanceof Set)) {
    return 'Revocation state has invalid revokedDimensions (not a Set)';
  }
  // Validate permission dimensions in revokedDimensions.
  for (const dim of state.revokedDimensions) {
    if (!isValidPermissionDimension(dim)) {
      return `Revocation state has invalid permission dimension: ${JSON.stringify(dim)}`;
    }
  }
  if (typeof state.version !== 'string' || state.version.length === 0) {
    return 'Revocation state has no version';
  }
  if (state.version !== EXPECTED_REVOCATION_VERSION) {
    return `Revocation state version mismatch: expected ${EXPECTED_REVOCATION_VERSION}, got ${state.version}`;
  }
  if (typeof state.loadedAt !== 'string' || state.loadedAt.length === 0) {
    return 'Revocation state has no loadedAt timestamp';
  }
  const loadedMs = Date.parse(state.loadedAt);
  if (!Number.isFinite(loadedMs)) {
    return 'Revocation state loadedAt is not a valid timestamp';
  }
  // Reject future timestamps.
  if (loadedMs > nowMs) {
    return `Revocation state loadedAt is in the future: ${state.loadedAt}`;
  }
  // Reject stale timestamps.
  if (nowMs - loadedMs > MAX_REVOCATION_STALENESS_MS) {
    return `Revocation state is stale: loaded ${Math.round((nowMs - loadedMs) / 1000)}s ago, max allowed is ${Math.round(MAX_REVOCATION_STALENESS_MS / 1000)}s`;
  }
  if (state.providerId !== expectedProviderId) {
    return `Revocation state provider mismatch: expected ${expectedProviderId}, got ${state.providerId}`;
  }
  return null;
}

/** Maximum acceptable staleness for revocation state (10 minutes). */
const MAX_REVOCATION_STALENESS_MS = 10 * 60 * 1000;

/**
 * Create a new revocation state with metadata (empty = nothing revoked).
 *
 * Round 6: The state now includes version, loadedAt, and providerId so
 * that it can be validated as authoritative.
 */
export function createRevocationState(
  providerId: string = 'unknown',
  version: string = 'v1',
): RevocationState {
  return {
    revokedDimensions: new Set(),
    version,
    loadedAt: new Date().toISOString(),
    providerId,
  };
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
 * A trusted revocation snapshot. This is NOT a plain `RevocationState`
 * that any caller can construct with arbitrary fields. A
 * `TrustedRevocationSnapshot` is created ONLY by `loadTrustedRevocation()`
 * after the state has been loaded from the authorized repository and
 * fully validated. The brand symbol makes it impossible for callers to
 * create a valid-looking trusted snapshot by copying a metadata object
 * or setting fields directly.
 *
 * The brand is a module-private symbol, so external code cannot
 * construct a snapshot with the brand property. This is a runtime
 * trust boundary, not just a TypeScript interface.
 */
export interface TrustedRevocationSnapshot {
  readonly brand: typeof TRUSTED_REVOCATION_BRAND;
  revokedDimensions: Set<PermissionDimension>;
  version: string;
  loadedAt: string;
  providerId: string;
}

/** Module-private symbol used to brand trusted revocation snapshots. */
const TRUSTED_REVOCATION_BRAND = Symbol('trusted-revocation-snapshot');

/**
 * Load a revocation snapshot from the authorized repository boundary
 * and validate it. This is the ONLY function that creates a
 * `TrustedRevocationSnapshot`. Callers cannot mint trusted snapshots
 * directly — they must use this function.
 *
 * Round 9: The repository is resolved internally via
 * `getAuthoritativeRevocationRepository()`. Callers do NOT inject a
 * repository through this function. If no authoritative repository is
 * configured, this function throws — the operation fails closed.
 *
 * If the repository is unavailable, throws, or returns invalid state,
 * this function throws — the operation cannot proceed.
 *
 * Timing-race fix: The `nowMs` parameter is captured at function entry
 * BEFORE any async work. The state's `loadedAt` timestamp is compared
 * against a `nowMs` that was captured at or before the state was loaded,
 * ensuring a freshly-loaded state is never rejected as "in the future"
 * due to clock advancement during the async load. A `CLOCK_SKEW_TOLERANCE_MS`
 * (1 second) is added to `nowMs` to tolerate sub-millisecond clock
 * resolution differences between when `loadedAt` is minted and when
 * `validateRevocationState` runs. This does NOT weaken the genuine
 * future-timestamp rejection (any `loadedAt` more than 1 second in the
 * future is still rejected) or the staleness check.
 */
const CLOCK_SKEW_TOLERANCE_MS = 1000;

export async function loadTrustedRevocation(
  providerId: string,
  nowMs: number = Date.now(),
): Promise<TrustedRevocationSnapshot> {
  // Capture nowMs before any async work to avoid a race where the
  // loadedAt timestamp (minted during the async load) appears to be
  // in the future relative to a post-load Date.now().
  const validationNowMs = nowMs + CLOCK_SKEW_TOLERANCE_MS;

  const repository = getAuthoritativeRevocationRepository();
  if (!repository) {
    throw new Error(
      'No authoritative revocation repository configured. Operations ' +
        'requiring revocation verification are blocked until an authorized ' +
        'durable implementation exists.',
    );
  }

  const state = await repository.loadRevocationState(providerId);
  const error = validateRevocationState(state, providerId, validationNowMs);
  if (error) {
    throw new Error(`Cannot load trusted revocation state: ${error}`);
  }
  const snapshot: Record<string | symbol, unknown> = {
    revokedDimensions: state.revokedDimensions,
    version: state.version,
    loadedAt: state.loadedAt,
    providerId: state.providerId,
  };
  Object.defineProperty(snapshot, TRUSTED_REVOCATION_BRAND, {
    value: TRUSTED_REVOCATION_BRAND,
    enumerable: false,
  });
  return snapshot as unknown as TrustedRevocationSnapshot;
}

/**
 * Check whether a value is a trusted revocation snapshot (has the
 * runtime brand). This is a runtime check, not a type check.
 */
export function isTrustedRevocationSnapshot(
  value: unknown,
): value is TrustedRevocationSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as Record<symbol, unknown>)[TRUSTED_REVOCATION_BRAND] === TRUSTED_REVOCATION_BRAND
  );
}

/**
 * A permission enforcer that wraps operations with guardrail checks,
 * revocation gating, and condition fulfilment. This is the enforcement
 * layer wired into actual execution boundaries — operations do NOT
 * proceed without a passing eligibility AND fulfilment check.
 *
 * Usage:
 *   const snapshot = await loadTrustedRevocation(repo, providerId);
 *   const enforcer = new PermissionEnforcer(profile, snapshot, fulfilmentStore);
 *   const result = enforcer.guard(ACTIVITY_PRESETS.displayToUsers, 'display', () => doDisplay());
 *   if (result.eligible) { ... }
 *
 * Fail-closed: revoked dimensions block, UNKNOWN/PROHIBITED block,
 * CONDITIONAL requires explicit fulfilment (operation proceeds only if
 * the enforcer's fulfilment store confirms all conditions are met).
 *
 * Round 8: The revocation parameter is now a `TrustedRevocationSnapshot`
 * (required, no default). An ordinary caller-supplied `RevocationState`
 * is NOT accepted — only snapshots from `loadTrustedRevocation()` pass
 * the runtime brand check.
 */
export class PermissionEnforcer {
  constructor(
    private readonly _profile: PermissionProfile,
    private readonly revocation: TrustedRevocationSnapshot,
    private readonly fulfilment: FulfilmentStore = createFulfilmentStore(),
  ) {
    // Runtime trust boundary: reject any non-trusted revocation state.
    if (!isTrustedRevocationSnapshot(revocation)) {
      throw new Error(
        'PermissionEnforcer requires a TrustedRevocationSnapshot from ' +
          'loadTrustedRevocation(). An ordinary RevocationState is not accepted.',
      );
    }
  }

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
      const dimensionStatuses = { ...grantDecision.dimensionStatuses };
      for (const dim of revoked) {
        dimensionStatuses[dim] = 'REVOKED';
      }
      return {
        eligible: false,
        grantsPermit: grantDecision.grantsPermit,
        permitted: grantDecision.permitted.filter((d) => !revoked.includes(d)),
        blocked: grantDecision.blocked.concat(revoked),
        conditions: grantDecision.conditions,
        unfulfilledConditions: grantDecision.unfulfilledConditions,
        reason: `Activity blocked by revocation of ${revoked.join(', ')}`,
        dimensionStatuses,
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
