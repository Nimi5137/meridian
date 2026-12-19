/**
 * Canonical provenance vocabulary for candidate profile facts.
 *
 * A source describes where a value came from. Review state describes whether
 * the candidate accepted the proposed value. Verification level describes
 * what has actually been checked. These are deliberately separate: a user
 * confirming a CV extraction does not make it independently verified.
 *
 * This contract is introduced before the persistence migration so profile,
 * CV-import and Career Agent code can converge on one vocabulary.
 */
export const PROFILE_FACT_SOURCES = [
  'manual',
  'cv_import',
  'conversation_proposal',
  'external_source',
  'inferred',
  'unknown',
] as const;

export type ProfileFactSource = (typeof PROFILE_FACT_SOURCES)[number];

export const PROFILE_REVIEW_STATES = ['pending', 'accepted', 'rejected'] as const;
export type ProfileReviewState = (typeof PROFILE_REVIEW_STATES)[number];

export const PROFILE_VERIFICATION_LEVELS = [
  'unverified',
  'user_confirmed',
  'independently_verified',
] as const;
export type ProfileVerificationLevel = (typeof PROFILE_VERIFICATION_LEVELS)[number];

export interface ProfileFactEvidence {
  /** Stable identifier of the source record, e.g. CV ID or conversation message ID. */
  sourceId?: string;
  /** Short excerpt supporting the fact; never use the entire source document. */
  excerpt?: string;
  /** Extractor/model version when AI produced the proposal. */
  extractorVersion?: string;
}

export interface ProfileFactProvenance {
  source: ProfileFactSource;
  reviewState: ProfileReviewState;
  verification: ProfileVerificationLevel;
  /** Model confidence is informational, never proof of truth. */
  confidence?: number;
  evidence?: ProfileFactEvidence;
}

/** New AI-derived facts are always pending and unverified until reviewed. */
export function proposedProfileFact(
  source: Extract<ProfileFactSource, 'cv_import' | 'conversation_proposal' | 'inferred'>,
  options: { confidence?: number; evidence?: ProfileFactEvidence } = {},
): ProfileFactProvenance {
  const confidence =
    typeof options.confidence === 'number' && Number.isFinite(options.confidence)
      ? Math.min(1, Math.max(0, options.confidence))
      : undefined;
  return {
    source,
    reviewState: 'pending',
    verification: 'unverified',
    ...(confidence === undefined ? {} : { confidence }),
    ...(options.evidence ? { evidence: options.evidence } : {}),
  };
}

/** User acceptance changes review state, not independent-verification status. */
export function acceptProfileFact(
  provenance: ProfileFactProvenance,
): ProfileFactProvenance {
  return {
    ...provenance,
    reviewState: 'accepted',
    verification:
      provenance.verification === 'independently_verified'
        ? 'independently_verified'
        : 'user_confirmed',
  };
}

/** Persisted status check shared by matching and review surfaces. */
export function isCandidateConfirmedStatus(
  reviewState: unknown,
  verification: unknown,
): boolean {
  return (
    reviewState === 'accepted' &&
    (verification === 'user_confirmed' || verification === 'independently_verified')
  );
}

/** A fact can be shown as candidate-confirmed without claiming external proof. */
export function isCandidateConfirmedFact(
  provenance: ProfileFactProvenance,
): boolean {
  return isCandidateConfirmedStatus(provenance.reviewState, provenance.verification);
}

/** Only an independent verification process may set this state. */
export function isIndependentlyVerifiedFact(
  provenance: ProfileFactProvenance,
): boolean {
  return (
    provenance.reviewState === 'accepted' &&
    provenance.verification === 'independently_verified'
  );
}


/** Filter persisted career facts to accepted candidate-confirmed assertions. */
export function confirmedProfileFacts<
  T extends { review_state?: unknown; verification_level?: unknown },
>(facts: readonly T[]): T[] {
  return facts.filter((fact) =>
    isCandidateConfirmedStatus(fact.review_state, fact.verification_level),
  );
}


export interface PersistedProfileFieldStatus {
  field: string;
  review_state?: unknown;
  verification_level?: unknown;
}

/**
 * Return only profile values that have an accepted provenance record.
 * Unknown/legacy values are withheld from AI and matching until the candidate
 * edits or otherwise explicitly confirms them.
 */
export function applyProfileFieldProvenance<T extends Record<string, unknown>>(
  profile: T,
  statuses: readonly PersistedProfileFieldStatus[],
): T {
  const byField = new Map(statuses.map((status) => [status.field, status]));
  const defaults: Record<string, unknown> = {
    full_name: '',
    headline: '',
    location: '',
    summary: '',
    skills: '',
    desired_roles: '',
    work_preferences: '',
    languages: [],
    licenses: [],
    certifications: [],
    work_authorization: null,
    employment_preferences: {
      workplace_type: '',
      employment_type: '',
      preferred_countries: [],
      relocation: false,
    },
    salary_expectations: '',
    career_goals: '',
    additional_qualifications: '',
  };
  const result: Record<string, unknown> = { ...profile };
  for (const [field, fallback] of Object.entries(defaults)) {
    const status = byField.get(field);
    if (!status || !isCandidateConfirmedStatus(status.review_state, status.verification_level)) {
      result[field] = fallback;
    }
  }
  return result as T;
}
