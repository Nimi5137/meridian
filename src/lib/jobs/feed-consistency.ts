/**
 * Priority 4 — Feed / eligibility consistency.
 *
 * The personalized feed must be consistent with the deterministic eligibility
 * engine: a job the engine assesses as NOT_QUALIFIED must never be presented
 * as a strong or best match, and "saved" must be distinct from "applied".
 *
 * This module centralizes the categorization logic so it is unit-testable and
 * can be reused by the feed page (and any future consumer). The rules:
 *
 *   - QUALIFIED     → 'best'         (best matches)
 *   - NEEDS_REVIEW  → 'needs_review' (confirm the details)
 *   - NOT_QUALIFIED → 'not_qualified' (explicitly NOT a strong match)
 *   - unassessed    → 'recent'       (recently discovered, no verdict)
 *
 * Saved and applied are distinct states derived from the application status:
 *   - 'saved'      → a job the user bookmarked but has not submitted.
 *   - 'applied'    → a job whose application status is 'applied' (or beyond).
 * A saved-but-not-applied job is NEVER categorized as 'applied'.
 */

import type { Eligibility } from './eligibility';

export type FeedCategory =
  | 'all'
  | 'best'
  | 'needs_review'
  | 'not_qualified'
  | 'recent'
  | 'saved'
  | 'applied';

/** Application statuses that mean the user has actively submitted. */
export const APPLIED_STATUSES = new Set([
  'applied',
  'screening',
  'assessment',
  'interview',
  'offer',
]);

/** Application statuses that mean the user saved the job but has NOT submitted. */
export const SAVED_STATUSES = new Set([
  'saved',
  'preparing',
  'review_required',
  'action_required',
  'applying',
]);

/**
 * Classify an application status into its feed role.
 * Returns 'applied' for submission statuses, 'saved' for bookmark statuses,
 * and 'none' for unknown/archived/rejected/withdrawn/expired/failed statuses
 * (those are not surfaced as active saved or applied entries).
 */
export function applicationFeedRole(
  status: string | null | undefined,
): 'applied' | 'saved' | 'none' {
  if (!status) return 'none';
  const s = status.toLowerCase();
  if (APPLIED_STATUSES.has(s)) return 'applied';
  if (SAVED_STATUSES.has(s)) return 'saved';
  return 'none';
}

/**
 * Map an eligibility verdict to its feed category.
 * CRITICAL: NOT_QUALIFIED maps to 'not_qualified', NOT 'strong'. A job the
 * engine rejected must never appear as a strong or best match.
 */
export function eligibilityCategory(
  eligibility: Eligibility | null | undefined,
  hasAssessableRequirements = true,
): Exclude<FeedCategory, 'saved' | 'applied'> {
  // A job that has no centrally extracted requirements is not a user review
  // task. It stays in the all/recent inventory until job intelligence exists.
  if (!hasAssessableRequirements) return 'recent';
  switch (eligibility) {
    case 'QUALIFIED':
      return 'best';
    case 'NEEDS_REVIEW':
      return 'needs_review';
    case 'NOT_QUALIFIED':
      return 'not_qualified';
    default:
      return 'recent';
  }
}

/**
 * Determine the primary feed category for a card.
 *
 * Precedence (highest first):
 *   1. applied — the user has submitted (regardless of eligibility).
 *   2. saved   — the user bookmarked but has NOT submitted.
 *   3. eligibility verdict — QUALIFIED/NEEDS_REVIEW/NOT_QUALIFIED/recent.
 *
 * `isApplied` must be derived from the actual application status (not merely
 * "an application record exists"), so a saved-but-not-applied job is never
 * categorized as 'applied'.
 */
export function primaryCategory(
  eligibility: Eligibility | null | undefined,
  isSaved: boolean,
  isApplied: boolean,
  hasAssessableRequirements = true,
): FeedCategory {
  if (isApplied) return 'applied';
  if (isSaved) return 'saved';
  return eligibilityCategory(eligibility, hasAssessableRequirements);
}

/** The feed category labels for UI rendering. */
export const FEED_CATEGORY_META: Record<
  FeedCategory,
  { label: string; overline: string }
> = {
  all: { label: 'All opportunities', overline: 'THE FULL OPPORTUNITY MARKET' },
  best: { label: 'Best matches', overline: 'QUALIFIED FOR YOU' },
  needs_review: { label: 'Needs review', overline: 'CONFIRM THE DETAILS' },
  not_qualified: { label: 'Not qualified', overline: 'NOT A MATCH' },
  recent: { label: 'Recently discovered', overline: 'NEW IN THE PIPELINE' },
  saved: { label: 'Saved', overline: 'YOUR SAVED OPPORTUNITIES' },
  applied: { label: 'Applied', overline: 'SUBMITTED' },
};
