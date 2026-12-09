/**
 * Mission015 — Canonical job data model (Workstream C).
 *
 * This module defines the canonical, provider-neutral job record that the
 * ingestion boundary produces. It REUSES the existing `NormalizedListing`
 * from `normalize.ts` (Mission012) where the fields are appropriate, and
 * extends it with the semantic distinctions Mission015 requires:
 *
 *   - **unknown** — the provider did not provide the field, and we have no
 *     way to determine it. Stored as null.
 *   - **not_provided** — the field exists in the provider's schema but this
 *     record omits it. Stored as null, but distinguishable from unknown
 *     via an explicit presence flag where it matters.
 *   - **not_applicable** — the field is structurally irrelevant for this
 *     record (e.g. `expires_at` for a listing that has no expiry). Stored
 *     as null with a `notApplicable` marker.
 *   - **explicitly_absent** — the provider explicitly signalled that the
 *     field is absent/removed (e.g. a description that was withdrawn).
 *
 * The model also carries provenance (source, source_job_id, original data)
 * and lifecycle state, and distinguishes the canonical record from its
 * source representations.
 *
 * The existing `NormalizedListing` already preserves `original` sub-objects
 * and uses null for missing. This module adds an explicit `presence` layer
 * so the semantic distinctions are queryable and testable, while keeping
 * the existing null-for-missing convention for backward compatibility.
 */

import type { NormalizedListing } from '../normalize';

/**
 * Semantic presence of a field. The default for most fields is
 * `unknown` (we don't know if the provider omitted it intentionally or
 * simply didn't expose it). Explicit markers are used where the distinction
 * is operationally meaningful.
 */
export type FieldPresence =
  | 'present'
  | 'unknown'
  | 'not_provided'
  | 'not_applicable'
  | 'explicitly_absent';

/**
 * A field value with its semantic presence. Used for fields where the
 * unknown/not-provided/not-applicable/explicitly-absent distinction is
 * operationally significant (e.g. expiry dates, salary, description).
 */
export interface FieldValue<T> {
  value: T | null;
  presence: FieldPresence;
}

/**
 * Provenance for a canonical job record: the source representations it was
 * traced from. Reuses the `SourceLink` shape from `dedupe.ts` for
 * compatibility with the existing dedupe/pipeline.
 */
export interface JobProvenanceLink {
  source_id: string;
  source_job_id: string;
  canonical_url: string;
  original_url: string;
  first_seen_at: string;
  last_seen_at: string;
  /** Whether this source representation is currently withdrawn/removed. */
  withdrawn: boolean;
  /** Reason for withdrawal, if explicitly signalled. */
  withdrawal_reason: string | null;
}

/**
 * Lifecycle status for a canonical job record. This is the Mission015
 * vocabulary (distinct from Mission012's `JobStatus` but mapped to it
 * at the integration boundary). The mission specifies:
 *   Discovered / Active / Updated / Unchanged / Expired / Removed /
 *   Reinstated / Rejected-invalid
 */
export type JobLifecycleStatus =
  | 'DISCOVERED'
  | 'ACTIVE'
  | 'UPDATED'
  | 'UNCHANGED'
  | 'EXPIRED'
  | 'REMOVED'
  | 'REINSTATED'
  | 'REJECTED_INVALID';

/**
 * Lifecycle transition: an explicit, auditable change between statuses.
 * The lifecycle state machine (Workstream F) validates that every
 * transition is allowed.
 */
export interface LifecycleTransition {
  from: JobLifecycleStatus;
  to: JobLifecycleStatus;
  at: string;
  reason: string;
  /** Evidence for the transition (e.g. "source snapshot absence", "reposting"). */
  evidence: string | null;
}

/**
 * The canonical job record. This is the record the ingestion boundary
 * produces and the store persists. It embeds a `NormalizedListing` (the
 * normalized data) and adds lifecycle, provenance, and semantic-presence
 * layers.
 */
export interface CanonicalJobRecord {
  /** Stable internal id (null until persisted/assigned). */
  internal_id: string | null;
  /** Canonical dedupe key (employer|title|location). */
  dedupe_key: string;

  // ---- Normalized data (from NormalizedListing) ----
  /** The normalized listing data. */
  listing: NormalizedListing;

  // ---- Lifecycle ----
  status: JobLifecycleStatus;
  /** Full transition history (auditable, append-only). */
  transitions: LifecycleTransition[];
  /** ISO timestamp of the last transition. */
  last_transition_at: string | null;

  // ---- Provenance ----
  /** All source representations traced to this canonical record. */
  provenance: JobProvenanceLink[];
  /** Number of distinct sources confirming this record. */
  source_count: number;

  // ---- Semantic presence (for fields where the distinction matters) ----
  /** Presence semantics for the expiry date. */
  expires_at_presence: FieldPresence;
  /** Presence semantics for the salary/compensation. */
  compensation_presence: FieldPresence;
  /** Presence semantics for the description. */
  description_presence: FieldPresence;

  // ---- Quality ----
  /** Overall quality score in [0,1], derived from field completeness. */
  quality_score: number;
  /** Per-field completeness flags (field name → present/missing). */
  completeness: Record<string, boolean>;

  // ---- Timestamps ----
  first_discovered_at: string;
  last_fetched_at: string | null;
  last_verified_at: string | null;
  last_changed_at: string | null;
  next_verification_at: string | null;
}

/**
 * Create an empty completeness record for a listing. Every field in the
 * canonical model is tracked; missing/null fields are false.
 */
export function computeCompleteness(listing: NormalizedListing): Record<string, boolean> {
  return {
    title: Boolean(listing.title_normalized),
    employer: Boolean(listing.employer_name),
    location_country: Boolean(listing.location?.country),
    location_city: Boolean(listing.location?.city),
    employment_type: Boolean(listing.employment_type),
    seniority: Boolean(listing.seniority),
    description: Boolean(listing.description_clean),
    posted_at: Boolean(listing.posted_at),
    skills: Array.isArray(listing.skills) && listing.skills.length > 0,
    languages: Array.isArray(listing.languages) && listing.languages.length > 0,
    compensation_min: listing.compensation?.min != null,
    compensation_max: listing.compensation?.max != null,
    compensation_currency: Boolean(listing.compensation?.currency),
    canonical_url: Boolean(listing.canonical_url),
  };
}

/**
 * Compute a quality score in [0,1] from a completeness record.
 * Weighted: identity fields (title, employer, location) weigh more than
 * optional fields (salary, skills). Deterministic.
 */
export function computeQualityScore(completeness: Record<string, boolean>): number {
  const weights: Record<string, number> = {
    title: 0.2,
    employer: 0.2,
    location_country: 0.15,
    location_city: 0.05,
    employment_type: 0.05,
    seniority: 0.05,
    description: 0.15,
    posted_at: 0.05,
    skills: 0.05,
    languages: 0.025,
    compensation_min: 0.025,
    compensation_max: 0.025,
    compensation_currency: 0.025,
    canonical_url: 0.05,
  };
  let total = 0;
  let score = 0;
  for (const [field, weight] of Object.entries(weights)) {
    total += weight;
    if (completeness[field]) score += weight;
  }
  return total === 0 ? 0 : Math.round((score / total) * 1000) / 1000;
}

/**
 * Determine the semantic presence of a field from a value and context.
 * - null with no signal → 'unknown'
 * - explicit signal → use the signal
 */
export function presenceOf(
  value: unknown,
  explicit: FieldPresence | undefined = undefined,
): FieldPresence {
  if (explicit !== undefined) return explicit;
  return value == null ? 'unknown' : 'present';
}
