/**
 * Mission015 — Legal & operational permission model for global job data.
 *
 * Every provider ingestion is governed by a set of EXPLICIT permission
 * dimensions. Each dimension has one of four statuses:
 *
 *   ALLOWED     — the provider's terms (license/contract) expressly permit
 *                 the activity unconditionally.
 *   CONDITIONAL — the provider permits the activity subject to stated
 *                 conditions (attribution, scope, purpose, etc.). The
 *                 conditions are recorded as evidence.
 *   PROHIBITED  — the provider's terms forbid the activity, or the
 *                 activity exceeds the grant.
 *   UNKNOWN     — we have not verified the provider's terms for this
 *                 dimension. Fails closed.
 *
 * UNKNOWN is the dangerous state: an UNKNOWN dimension MUST NOT be treated
 * as permitted. The eligibility check in `guardrails.ts` treats UNKNOWN and
 * PROHIBITED identically (blocked) unless explicitly overridden by an
 * authorised, evidence-backed decision — and even then, overrides are
 * auditable and recorded.
 *
 * This module is deliberately SEPARATE from provider credentials. Permission
 * configuration lives in a registry metadata structure; credentials live in
 * environment variables / runtime secrets and are never stored in metadata,
 * logs, or tests.
 *
 * Design principles:
 *   - Fail closed: unknown ≠ permitted.
 *   - Evidence-backed: every non-ALLOWED status carries evidence (what we
 *     verified, when, from where) or an explicit note that it is unverified.
 *   - Auditable: status changes are recorded with an `effectiveFrom` date
 *     and a `reviewedBy` / `reviewNote` so the decision trail is reconstructable.
 *   - Vendor-neutral: dimension names are generic; provider-specific facts
 *     (license terms, contract clauses) live in evidence, not in the type.
 */

/** The ten permission dimensions from the mission spec. */
export const PERMISSION_DIMENSIONS = [
  'automated_access',
  'commercial_use',
  'metadata_storage',
  'full_description_storage',
  'user_facing_display',
  'ai_processing',
  'derived_data',
  'redistribution',
  'deep_linking',
  'application_facilitation',
] as const;

export type PermissionDimension = (typeof PERMISSION_DIMENSIONS)[number];

export const ALL_PERMISSION_DIMENSIONS: readonly PermissionDimension[] = PERMISSION_DIMENSIONS;

export type PermissionStatus = 'ALLOWED' | 'CONDITIONAL' | 'PROHIBITED' | 'UNKNOWN';

/**
 * Statuses that BLOCK an activity by default. UNKNOWN is included: unknown
 * terms are not permission. PROHIBITED and UNKNOWN are treated identically
 * by the fail-closed eligibility check.
 */
export const BLOCKING_STATUSES: ReadonlySet<PermissionStatus> = new Set([
  'PROHIBITED',
  'UNKNOWN',
]);

/**
 * A single permission grant for one dimension.
 *
 * `evidence` is a human-readable description of what was verified and from
 * where (e.g. "CC0 1.0 license, https://creativecommons.org/licenses/cc0/1.0/,
 * verified 2026-11-21"). It is NOT a secret, credential, or URL to a private
 * resource — it records the legal basis for the status.
 *
 * `conditions` lists the binding conditions when status is CONDITIONAL
 * (e.g. ["attribution required", "non-commercial only"]). Empty for other
 * statuses.
 */
export interface PermissionGrant {
  dimension: PermissionDimension;
  status: PermissionStatus;
  /** Human-readable legal basis for the status. Required for ALLOWED and CONDITIONAL; for UNKNOWN it records what was (or was not) checked. */
  evidence: string;
  /** Binding conditions when status === 'CONDITIONAL'. */
  conditions: string[];
  /** ISO date from which this grant is effective. */
  effectiveFrom: string;
  /** Who reviewed / recorded this grant (role or identity, never a secret). */
  reviewedBy: string;
  /** Free-text review note. */
  reviewNote: string;
}

/**
 * A provider's full permission profile: a grant for every dimension.
 *
 * The profile is a SNAPSHOT: it records the permission state at a point in
 * time. The registry stores the profile (or a reference to it) alongside
 * provider metadata; the eligibility check reads from this profile.
 */
export interface PermissionProfile {
  providerId: string;
  grants: Record<PermissionDimension, PermissionGrant>;
  /** ISO date the profile was last reviewed. */
  reviewedAt: string;
}

/**
 * Create a grant with sensible defaults. Tests and the registry use this to
 * build profiles deterministically.
 */
export function grant(
  dimension: PermissionDimension,
  status: PermissionStatus,
  evidence: string,
  opts: Partial<Pick<PermissionGrant, 'conditions' | 'effectiveFrom' | 'reviewedBy' | 'reviewNote'>> = {},
): PermissionGrant {
  return {
    dimension,
    status,
    evidence,
    conditions: opts.conditions ?? [],
    effectiveFrom: opts.effectiveFrom ?? '2026-11-21T00:00:00.000Z',
    reviewedBy: opts.reviewedBy ?? 'mission15-baseline',
    reviewNote: opts.reviewNote ?? '',
  };
}

/**
 * Build a complete permission profile from a partial record. Missing
 * dimensions default to UNKNOWN (fail closed) with evidence recording that
 * they were not specified.
 */
export function buildProfile(
  providerId: string,
  grants: Partial<Record<PermissionDimension, PermissionGrant>>,
  reviewedAt: string,
): PermissionProfile {
  const full: Record<PermissionDimension, PermissionGrant> = {
    automated_access: grants.automated_access ?? grant('automated_access', 'UNKNOWN', 'No permission information recorded for this dimension'),
    commercial_use: grants.commercial_use ?? grant('commercial_use', 'UNKNOWN', 'No permission information recorded for this dimension'),
    metadata_storage: grants.metadata_storage ?? grant('metadata_storage', 'UNKNOWN', 'No permission information recorded for this dimension'),
    full_description_storage: grants.full_description_storage ?? grant('full_description_storage', 'UNKNOWN', 'No permission information recorded for this dimension'),
    user_facing_display: grants.user_facing_display ?? grant('user_facing_display', 'UNKNOWN', 'No permission information recorded for this dimension'),
    ai_processing: grants.ai_processing ?? grant('ai_processing', 'UNKNOWN', 'No permission information recorded for this dimension'),
    derived_data: grants.derived_data ?? grant('derived_data', 'UNKNOWN', 'No permission information recorded for this dimension'),
    redistribution: grants.redistribution ?? grant('redistribution', 'UNKNOWN', 'No permission information recorded for this dimension'),
    deep_linking: grants.deep_linking ?? grant('deep_linking', 'UNKNOWN', 'No permission information recorded for this dimension'),
    application_facilitation: grants.application_facilitation ?? grant('application_facilitation', 'UNKNOWN', 'No permission information recorded for this dimension'),
  };
  return { providerId, grants: full, reviewedAt };
}

/**
 * Whether a status permits an activity. UNKNOWN and PROHIBITED both deny.
 * CONDITIONAL permits but requires the caller to honour conditions.
 */
export function permits(status: PermissionStatus): boolean {
  return status === 'ALLOWED' || status === 'CONDITIONAL';
}

/** Whether a status BLOCKS an activity (fail-closed). */
export function blocks(status: PermissionStatus): boolean {
  return BLOCKING_STATUSES.has(status);
}

/**
 * Whether a provider has ANY blocking (PROHIBITED or UNKNOWN) grant.
 * A provider with any blocking grant cannot proceed with the blocked
 * dimension's activity until the grant is resolved.
 */
export function hasBlockingGrant(profile: PermissionProfile): boolean {
  return ALL_PERMISSION_DIMENSIONS.some((d) => blocks(profile.grants[d].status));
}

/**
 * The set of dimensions that block (PROHIBITED or UNKNOWN) in a profile.
 * Used for observability and diagnostics.
 */
export function blockingDimensions(profile: PermissionProfile): PermissionDimension[] {
  return ALL_PERMISSION_DIMENSIONS.filter((d) => blocks(profile.grants[d].status));
}

/**
 * Validate a permission profile: every dimension present, statuses valid,
 * evidence non-empty for ALLOWED/CONDITIONAL/PROHIBITED (UNKNOWN may carry
 * a "not checked" note). Returns a list of validation errors (empty = valid).
 */
export function validateProfile(profile: PermissionProfile): string[] {
  const errors: string[] = [];
  for (const dim of ALL_PERMISSION_DIMENSIONS) {
    const g = profile.grants[dim];
    if (!g) {
      errors.push(`Missing grant for dimension "${dim}"`);
      continue;
    }
    if (!PERMISSION_DIMENSIONS.includes(g.dimension)) {
      errors.push(`Unknown dimension in grant: "${g.dimension}"`);
    }
    if (!['ALLOWED', 'CONDITIONAL', 'PROHIBITED', 'UNKNOWN'].includes(g.status)) {
      errors.push(`Invalid status "${g.status}" for dimension "${dim}"`);
    }
    if (g.status !== 'UNKNOWN' && !g.evidence.trim()) {
      errors.push(`Evidence required for non-UNKNOWN grant on "${dim}" (status ${g.status})`);
    }
    if (g.status === 'CONDITIONAL' && g.conditions.length === 0) {
      errors.push(`CONDITIONAL grant on "${dim}" must list at least one condition`);
    }
  }
  if (!profile.reviewedAt) {
    errors.push('Profile reviewedAt is required');
  }
  return errors;
}
