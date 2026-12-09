/**
 * Mission015 — Layered deduplication (Workstream E).
 *
 * Three-layer deduplication strategy, built on the existing deterministic
 * `findDuplicate` from `dedupe.ts` (Mission012):
 *
 *   Layer 1 — **Exact identity**: canonical URL match, or composite
 *     (source, source_job_id) identity. Highest confidence; always merge.
 *
 *   Layer 2 — **Strong deterministic similarity**: multi-signal scoring
 *     (employer, title, location, description Jaccard, posted date) using
 *     the existing `findDuplicate` logic. Merge only when confidence
 *     exceeds a threshold AND corroborating evidence exists (URL or
 *     strong description match). Never merges different employers.
 *
 *   Layer 3 — **Optional probabilistic candidate matching**: a
 *     configurable, explicitly-enabled layer that produces CANDIDATE
 *     matches with a confidence score. Candidates are NOT auto-merged;
 *     they are surfaced for human/review decision. This layer is off by
 *     default and must be explicitly enabled.
 *
 * Critical rules:
 *   - **Never auto-merge uncertain matches.** Layer 3 candidates are
 *     reported, never merged, unless an explicit, auditable decision
 *     confirms the merge.
 *   - **Preserve all provenance.** Every merge appends the candidate's
 *     source representation to the canonical's provenance; no source
 *     representation is ever discarded.
 *   - **Reversible / auditable merges.** Every merge records the decision
 *     (signals, confidence, reason) so it can be reviewed or reversed.
 *   - **Explainable.** Every decision reports which signals matched and
 *     a confidence score.
 */

import {
  canonicalKey,
  findDuplicate,
  mergeProvenance,
  similarity,
  type DedupeDecision,
  type SourceLink,
} from '../dedupe';
import type { NormalizedListing } from '../normalize';
import type { CanonicalJobRecord } from './job-model';

/** Layer identifier. */
export type DedupeLayer = 'exact' | 'deterministic' | 'probabilistic';

/**
 * A merge decision produced by the dedupe layer. Includes the layer that
 * produced it, the confidence, the signals, and a human-readable reason.
 */
export interface MergeDecision {
  layer: DedupeLayer;
  isDuplicate: boolean;
  confidence: number;
  signals: string[];
  reason: string;
  /** The canonical record's dedupe_key (for audit). */
  canonicalKey: string;
}

/**
 * A probabilistic candidate match (Layer 3). This is a CANDIDATE only —
 * it is NOT merged automatically. The caller must explicitly confirm.
 */
export interface ProbabilisticCandidate {
  /** The candidate canonical record. */
  record: CanonicalJobRecord;
  /** Similarity score in [0,1]. */
  score: number;
  /** Signals that contributed to the score. */
  signals: string[];
  /** Recommendation: 'merge' | 'review' | 'distinct'. */
  recommendation: 'merge' | 'review' | 'distinct';
}

/** Options for the dedupe layer. */
export interface DedupeLayerOptions {
  /**
   * Whether Layer 3 (probabilistic) is enabled. Off by default. Even when
   * enabled, it only produces candidates; it never auto-merges.
   */
  probabilisticEnabled?: boolean;
  /** Confidence threshold for deterministic merges. Default 0.6. */
  mergeThreshold?: number;
  /** Description similarity threshold. Default 0.85. */
  descriptionThreshold?: number;
  /** Probabilistic candidate threshold (score above this = 'review'). Default 0.5. */
  probabilisticReviewThreshold?: number;
  /** Probabilistic candidate threshold (score above this = 'merge' recommendation). Default 0.8. */
  probabilisticMergeThreshold?: number;
}

const DEFAULT_OPTS: Required<DedupeLayerOptions> = {
  probabilisticEnabled: false,
  mergeThreshold: 0.6,
  descriptionThreshold: 0.85,
  probabilisticReviewThreshold: 0.5,
  probabilisticMergeThreshold: 0.8,
};

/**
 * Layer 1: exact identity match.
 * Checks canonical URL and composite (source, source_job_id) identity.
 * Returns a MergeDecision with isDuplicate=true if either matches.
 */
export function exactMatch(
  existing: NormalizedListing,
  candidate: NormalizedListing,
): MergeDecision {
  const signals: string[] = [];

  // Canonical URL match (strongest exact signal).
  if (
    existing.canonical_url &&
    candidate.canonical_url &&
    existing.canonical_url.replace(/\/+$/, '') === candidate.canonical_url.replace(/\/+$/, '')
  ) {
    signals.push('canonical-url');
  }

  // Composite identity: same source + source_job_id.
  if (
    existing.source_id === candidate.source_id &&
    existing.source_job_id === candidate.source_job_id
  ) {
    signals.push('source-identity');
  }

  const isDuplicate = signals.length > 0;
  return {
    layer: 'exact',
    isDuplicate,
    confidence: isDuplicate ? 1 : 0,
    signals,
    reason: isDuplicate
      ? `Exact identity match via: ${signals.join(', ')}`
      : 'No exact identity match',
    canonicalKey: canonicalKey(existing),
  };
}

/**
 * Layer 2: strong deterministic similarity. Uses the existing
 * `findDuplicate` logic. Returns a MergeDecision.
 */
export function deterministicMatch(
  existing: NormalizedListing,
  candidate: NormalizedListing,
  opts: DedupeLayerOptions = {},
): MergeDecision {
  const o = { ...DEFAULT_OPTS, ...opts };
  const decision: DedupeDecision = findDuplicate(existing, candidate, {
    descriptionThreshold: o.descriptionThreshold,
    mergeThreshold: o.mergeThreshold,
  });
  return {
    layer: 'deterministic',
    isDuplicate: decision.isDuplicate,
    confidence: decision.confidence,
    signals: decision.signals,
    reason: decision.reason,
    canonicalKey: canonicalKey(existing),
  };
}

/**
 * Layer 3: probabilistic candidate matching. Produces candidates with a
 * score and recommendation. NEVER auto-merges — the caller must confirm.
 *
 * Only runs when `probabilisticEnabled` is true. The score is a
 * weighted combination of title similarity, location similarity, and
 * description Jaccard, with employer match as a gate (different
 * employers → no candidate).
 */
export function probabilisticCandidates(
  candidate: NormalizedListing,
  records: CanonicalJobRecord[],
  opts: DedupeLayerOptions = {},
): ProbabilisticCandidate[] {
  const o = { ...DEFAULT_OPTS, ...opts };
  if (!o.probabilisticEnabled) return [];

  const out: ProbabilisticCandidate[] = [];
  for (const record of records) {
    const existing = record.listing;

    // Employer gate: different employers are not candidates.
    if (
      existing.employer_name.toLowerCase() !== candidate.employer_name.toLowerCase() &&
      !(existing.employer_id && existing.employer_id === candidate.employer_id)
    ) {
      continue;
    }

    // Compute weighted score.
    const titleSim = similarity(existing.title_normalized, candidate.title_normalized);
    const descSim = similarity(existing.description_clean, candidate.description_clean);
    let locSim = 0;
    if (
      existing.location.remote_eligible &&
      candidate.location.remote_eligible
    ) {
      locSim = 1;
    } else if (
      existing.location.city &&
      candidate.location.city &&
      existing.location.city.toLowerCase() === candidate.location.city.toLowerCase()
    ) {
      locSim = 1;
    } else if (
      existing.location.country &&
      candidate.location.country &&
      existing.location.country === candidate.location.country
    ) {
      locSim = 0.5;
    }

    // Weighted combination.
    const score =
      titleSim * 0.35 + descSim * 0.4 + locSim * 0.25;

    const signals: string[] = [];
    if (titleSim > 0.8) signals.push(`title:${titleSim.toFixed(2)}`);
    if (descSim > 0.5) signals.push(`description:${descSim.toFixed(2)}`);
    if (locSim > 0) signals.push(`location:${locSim.toFixed(2)}`);

    let recommendation: ProbabilisticCandidate['recommendation'] = 'distinct';
    if (score >= o.probabilisticMergeThreshold) recommendation = 'merge';
    else if (score >= o.probabilisticReviewThreshold) recommendation = 'review';

    out.push({
      record,
      score: Math.round(score * 1000) / 1000,
      signals,
      recommendation,
    });
  }

  // Sort by score descending (deterministic).
  out.sort((a, b) => b.score - a.score);
  return out;
}

/**
 * The full layered dedupe decision. Runs Layer 1, then Layer 2 (if
 * Layer 1 did not match). Layer 3 is available via `probabilisticCandidates`
 * separately and is never auto-applied here.
 *
 * Returns the first matching layer's decision, or a not-duplicate
 * decision if no layer matched.
 */
export function layeredDedupe(
  existing: NormalizedListing,
  candidate: NormalizedListing,
  opts: DedupeLayerOptions = {},
): MergeDecision {
  // Layer 1: exact.
  const exact = exactMatch(existing, candidate);
  if (exact.isDuplicate) return exact;

  // Layer 2: deterministic.
  const det = deterministicMatch(existing, candidate, opts);
  return det;
}

/**
 * Merge provenance for a confirmed duplicate, with an audit record.
 * Appends the candidate's source link to the canonical's provenance,
 * preserving all existing representations. Returns the merged provenance
 * and the audit entry.
 */
export function mergeWithAudit(
  canonical: CanonicalJobRecord,
  candidate: NormalizedListing,
  decision: MergeDecision,
  now: string,
): { provenance: SourceLink[]; audit: MergeDecision } {
  const merged = mergeProvenance(
    canonical.listing,
    candidate,
    now,
    canonical.provenance as unknown as SourceLink[],
  );
  // Preserve withdrawal state on existing links.
  const links: SourceLink[] = merged.sources.map((l) => {
    const existing = (canonical.provenance as unknown as SourceLink[]).find(
      (el) => el.source_id === l.source_id && el.source_job_id === l.source_job_id,
    );
    return existing ? { ...l, ...existing } : l;
  });
  return { provenance: links, audit: decision };
}

/**
 * A merge is "confident" when the decision comes from Layer 1 or Layer 2
 * with a confidence above the merge threshold. Layer 3 candidates are
 * never confident (they require explicit confirmation).
 */
export function isConfidentMerge(decision: MergeDecision, opts: DedupeLayerOptions = {}): boolean {
  const o = { ...DEFAULT_OPTS, ...opts };
  if (decision.layer === 'exact') return true;
  if (decision.layer === 'deterministic') return decision.isDuplicate && decision.confidence >= o.mergeThreshold;
  // Probabilistic: never auto-confident.
  return false;
}
