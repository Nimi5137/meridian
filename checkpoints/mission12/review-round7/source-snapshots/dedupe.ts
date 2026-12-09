/**
 * Mission012 — deterministic job deduplication.
 *
 * Recognizes the same vacancy across sources using multiple signals
 * (employer identity, canonical URL, title+location, description similarity,
 * posting dates) while avoiding merging genuinely different vacancies.
 *
 * Matching is deterministic: thresholds are fixed and every decision reports
 * which signals matched, so results are reproducible and testable. Original
 * source provenance is preserved — a merged listing retains every source
 * representation it was traced from.
 */

import type { NormalizedListing } from './normalize';

export interface SourceLink {
  source_id: string;
  source_job_id: string;
  canonical_url: string;
  original_url: string;
  first_seen_at: string;
  last_seen_at: string;
}

export interface DedupeDecision {
  isDuplicate: boolean;
  /** Canonical listing's source_job_id when a duplicate is found. */
  canonical_source_job_id: string | null;
  confidence: number;
  signals: string[];
  reason: string;
}

export interface DedupeOptions {
  /** Jaccard similarity required to treat descriptions as matching. Default 0.85. */
  descriptionThreshold?: number;
  /** Minimum combined signal score to merge. Default 0.6. */
  mergeThreshold?: number;
}

export interface MergedProvenance {
  canonical_source_job_id: string;
  canonical_url: string;
  sources: SourceLink[];
}

const DEFAULT_DESCRIPTION_THRESHOLD = 0.85;
const DEFAULT_MERGE_THRESHOLD = 0.6;

function tokens(value: string): Set<string> {
  return new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((t) => t.length > 1),
  );
}

/** Jaccard similarity over token sets, in [0,1]. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  const union = ta.size + tb.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Deterministic canonical identity key for a listing. Combines the strongest
 * stable signals; used for exact-match fast paths and indexing.
 */
export function canonicalKey(listing: NormalizedListing): string {
  const employer = listing.employer_name.toLowerCase().replace(/\s+/g, '-');
  const title = listing.title_normalized.replace(/\s+/g, '-');
  const location = `${listing.location.country ?? ''}-${listing.location.city ?? ''}`.toLowerCase();
  return `${employer}|${title}|${location}`;
}

function sameLocation(a: NormalizedListing, b: NormalizedListing): boolean {
  if (a.location.remote_eligible && b.location.remote_eligible) return true;
  const city = a.location.city && b.location.city && a.location.city.toLowerCase() === b.location.city.toLowerCase();
  if (city) return true;
  const country = a.location.country && b.location.country && a.location.country === b.location.country;
  return Boolean(country);
}

/**
 * Decide whether `candidate` is the same vacancy as `existing`. Deterministic
 * and conservative: it prefers strong identity signals and refuses to merge
 * different employers or different locations without corroborating evidence.
 */
export function findDuplicate(
  existing: NormalizedListing,
  candidate: NormalizedListing,
  options: DedupeOptions = {},
): DedupeDecision {
  const descriptionThreshold = options.descriptionThreshold ?? DEFAULT_DESCRIPTION_THRESHOLD;
  const mergeThreshold = options.mergeThreshold ?? DEFAULT_MERGE_THRESHOLD;
  const signals: string[] = [];
  let score = 0;

  // Different employers are treated as different vacancies outright.
  if (
    existing.employer_name.toLowerCase() !== candidate.employer_name.toLowerCase() &&
    !(existing.employer_id && existing.employer_id === candidate.employer_id)
  ) {
    return {
      isDuplicate: false,
      canonical_source_job_id: null,
      confidence: 0,
      signals: ['different-employer'],
      reason: 'Different employer identity; not merged',
    };
  }

  if (existing.canonical_url && existing.canonical_url === candidate.canonical_url) {
    signals.push('canonical-url');
    score = 1;
  } else if (
    existing.canonical_url &&
    candidate.canonical_url &&
    existing.canonical_url.replace(/\/+$/, '') === candidate.canonical_url.replace(/\/+$/, '')
  ) {
    signals.push('canonical-url-trailing-slash');
    score = 1;
  }

  if (existing.title_normalized === candidate.title_normalized) {
    signals.push('title');
    score = Math.max(score, 0.5);
  }

  if (sameLocation(existing, candidate)) {
    signals.push('location');
    score = Math.max(score, 0.6);
  }

  const desc = similarity(existing.description_clean, candidate.description_clean);
  if (desc >= descriptionThreshold) {
    signals.push('description-similar');
    score = Math.max(score, 0.9);
  } else if (desc > 0) {
    signals.push(`description-partial:${desc.toFixed(2)}`);
  }

  const postedMatch =
    existing.posted_at && candidate.posted_at && existing.posted_at === candidate.posted_at;
  if (postedMatch) {
    signals.push('posted-date');
    score = Math.max(score, 0.7);
  }

  // Require description corroboration unless there is strong identity evidence
  // (a matching canonical URL). Two distinct cases are blocked here:
  //  - different locations with insufficient description match (original guard);
  //  - same employer/title/location but genuinely different descriptions and no
  //    URL signal — title and location alone are not strong enough to merge two
  //    distinct vacancies that happen to share an employer, role and city.
  const locationMatch = signals.includes('location');
  const hasUrlSignal = signals.includes('canonical-url') || signals.includes('canonical-url-trailing-slash');
  if (desc < descriptionThreshold && (!locationMatch || !hasUrlSignal)) {
    return {
      isDuplicate: false,
      canonical_source_job_id: null,
      confidence: score,
      signals,
      reason:
        locationMatch
          ? 'Same employer/title/location but descriptions differ and no URL match; not merged without corroborating evidence'
          : 'Same employer/title but different locations and insufficient description match; not merged',
    };
  }

  const isDuplicate = score >= mergeThreshold && signals.length > 0;
  return {
    isDuplicate,
    canonical_source_job_id: isDuplicate ? existing.source_job_id : null,
    confidence: Math.round(score * 1000) / 1000,
    signals,
    reason: isDuplicate
      ? `Duplicate confirmed by signals: ${signals.join(', ')}`
      : `Not a duplicate (score ${score.toFixed(2)} < ${mergeThreshold})`,
  };
}

/**
 * Merge provenance: append the candidate's source link to the canonical
 * listing's link set without dropping any existing representation.
 */
export function mergeProvenance(
  canonical: NormalizedListing,
  candidate: NormalizedListing,
  now: string,
  existingLinks: SourceLink[] = [],
): MergedProvenance {
  const links = [...existingLinks];
  const idx = links.findIndex(
    (l) => l.source_id === candidate.source_id && l.source_job_id === candidate.source_job_id,
  );
  if (idx >= 0) {
    links[idx] = { ...links[idx], last_seen_at: now };
  } else {
    links.push({
      source_id: candidate.source_id,
      source_job_id: candidate.source_job_id,
      canonical_url: candidate.canonical_url,
      original_url: candidate.original_url,
      first_seen_at: now,
      last_seen_at: now,
    });
  }
  return {
    canonical_source_job_id: canonical.source_job_id,
    canonical_url: canonical.canonical_url || candidate.canonical_url,
    sources: links,
  };
}
