/**
 * Mission012 — deterministic job freshness and lifecycle.
 *
 * A pure state machine over lifecycle events. It never treats a successful
 * fetch as proof a vacancy is open, never closes a listing on a single
 * missed crawl, never mass-expires during a temporary source outage, preserves
 * the original posting date, and never resets a job's age on rediscovery.
 *
 * All decisions are deterministic and observable: every transition records the
 * reason and the evidence that produced it.
 */

export type JobStatus =
  | 'ACTIVE_VERIFIED'
  | 'ACTIVE_UNVERIFIED'
  | 'STALE'
  | 'CLOSED'
  | 'EXPIRED'
  | 'SOURCE_UNAVAILABLE'
  | 'REJECTED';

export type LifecycleEvent =
  | 'DISCOVERED'
  | 'VERIFIED_ACTIVE'
  | 'VERIFICATION_MISS'
  | 'SOURCE_OUTAGE'
  | 'SOURCE_RECOVERED'
  | 'CLOSURE_CONFIRMED'
  | 'EXPIRATION_REACHED'
  | 'REOPENED'
  | 'REJECTED'
  | 'REFRESHED';

export interface JobState {
  status: JobStatus;
  /** Original posting date — preserved across refreshes, never reset. */
  posted_at: string | null;
  discovered_at: string;
  last_fetched_at: string | null;
  last_verified_at: string | null;
  last_changed_at: string | null;
  next_verification_at: string | null;
  /** Consecutive crawls where the listing was absent. */
  miss_count: number;
  /** Consecutive source outages observed. */
  outage_count: number;
  /** Closure evidence (e.g. "reposting withdrawn", "404 confirmed"). */
  closure_evidence: string | null;
  /** Source confidence in [0,1]; lowered on repeated misses/outages. */
  source_confidence: number;
  /** Number of observed content changes. */
  change_count: number;
}

export interface EvaluateInput {
  current: JobState;
  event: LifecycleEvent;
  now: string;
  /** Consecutive misses required before a listing is closed. Default 3. */
  closeAfterMisses?: number;
  /** Days without verification before a listing becomes STALE. Default 14. */
  staleAfterDays?: number;
  /** Evidence string for closure/rejection, if any. */
  evidence?: string | null;
}

export interface EvaluateResult {
  status: JobStatus;
  state: JobState;
  changed: boolean;
  reason: string;
}

function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * 86_400_000).toISOString();
}

function maxIso(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

const CLOSED_STATUSES: ReadonlySet<JobStatus> = new Set<JobStatus>(['CLOSED', 'EXPIRED', 'REJECTED']);

/**
 * Adaptive verification schedule. Newer, verified listings are checked less
 * often; older or change-prone listings more often. This is a heuristic, not a
 * guarantee, and is fully deterministic for a given input.
 */
export function nextVerificationAt(state: JobState, now: string): string | null {
  if (CLOSED_STATUSES.has(state.status)) return null;
  if (state.status === 'SOURCE_UNAVAILABLE') {
    // Retry a recovered source promptly, but not instantly.
    return addDays(now, 1);
  }
  // Deterministic: derive age from the supplied `now`, never the wall clock.
  const nowMs = Date.parse(now);
  const ageDays = state.posted_at ? Math.max(0, (nowMs - Date.parse(state.posted_at)) / 86_400_000) : 9999;
  let intervalDays: number;
  if (state.status === 'ACTIVE_VERIFIED') {
    intervalDays = ageDays < 30 ? 3 : ageDays < 90 ? 7 : 14;
  } else if (state.status === 'STALE') {
    intervalDays = 1;
  } else {
    // ACTIVE_UNVERIFIED: verify quickly at first.
    intervalDays = Math.min(2, Math.max(1, Math.ceil(ageDays / 14)));
  }
  // More observed changes → verify more frequently.
  intervalDays = Math.max(1, Math.round(intervalDays / (1 + state.change_count * 0.25)));
  return addDays(now, intervalDays);
}

/** Reduce source confidence on repeated misses/outages, floored at 0.2. */
function adjustConfidence(state: JobState): number {
  const penalty = Math.min(0.6, state.miss_count * 0.1 + state.outage_count * 0.1);
  return Math.max(0.2, Math.round((state.source_confidence - penalty) * 1000) / 1000);
}

/** Detect staleness from verification recency without mutating closure. */
function withStaleness(state: JobState, now: string, staleAfterDays: number): JobStatus {
  if (CLOSED_STATUSES.has(state.status) || state.status === 'SOURCE_UNAVAILABLE') {
    return state.status;
  }
  // Staleness is measured from the last VERIFICATION, or (for never-verified
  // listings) from discovery. A re-fetch that does not verify must NOT reset
  // this clock, so last_fetched_at is deliberately not used here.
  const ref = state.last_verified_at ?? state.discovered_at;
  const days = (Date.parse(now) - Date.parse(ref)) / 86_400_000;
  if (days > staleAfterDays) return 'STALE';
  return state.status;
}

/**
 * Evaluate one lifecycle event against the current state. Returns the new
 * status, the updated state, whether anything changed, and a human-readable
 * reason. Pure and deterministic.
 */
export function evaluateLifecycle(input: EvaluateInput): EvaluateResult {
  const { current, event, now, evidence = null } = input;
  const closeAfterMisses = input.closeAfterMisses ?? 3;
  const staleAfterDays = input.staleAfterDays ?? 14;

  const next: JobState = { ...current };
  let reason: string = `No change: ${event}`;
  let changed = false;

  const markChanged = (detail: string) => {
    changed = true;
    reason = detail;
    next.last_changed_at = maxIso(next.last_changed_at, now);
  };

  switch (event) {
    case 'DISCOVERED':
      // A newly discovered listing is NOT automatically verified.
      if (next.status !== 'ACTIVE_UNVERIFIED' && next.status !== 'SOURCE_UNAVAILABLE') {
        next.status = 'ACTIVE_UNVERIFIED';
        markChanged('New listing discovered; pending verification');
      } else {
        reason = 'New listing already active/unverified';
      }
      next.discovered_at = next.discovered_at || now;
      next.last_fetched_at = now;
      next.next_verification_at = nextVerificationAt(next, now);
      break;

    case 'VERIFIED_ACTIVE':
      if (!CLOSED_STATUSES.has(next.status)) {
        next.status = 'ACTIVE_VERIFIED';
        next.last_verified_at = now;
        next.last_fetched_at = now;
        next.miss_count = 0;
        next.source_confidence = Math.min(1, Math.max(next.source_confidence, 0.9));
        markChanged('Listing verified active by source');
      } else {
        reason = 'Verified-active ignored for closed listing';
      }
      next.next_verification_at = nextVerificationAt(next, now);
      break;

    case 'VERIFICATION_MISS':
      // A missing listing in ONE crawl must NOT close the job.
      next.miss_count += 1;
      next.last_fetched_at = now;
      next.source_confidence = adjustConfidence(next);
      if (next.miss_count >= closeAfterMisses && !CLOSED_STATUSES.has(next.status)) {
        next.status = 'CLOSED';
        next.closure_evidence = evidence ?? `Absent from ${next.miss_count} consecutive crawls`;
        markChanged(`Closed after ${next.miss_count} consecutive misses`);
      } else {
        reason = `Miss recorded (${next.miss_count}/${closeAfterMisses}); not closed`;
      }
      next.next_verification_at = nextVerificationAt(next, now);
      break;

    case 'SOURCE_OUTAGE':
      // Temporary source failure: mark unavailable, never mass-expire.
      next.outage_count += 1;
      next.status = 'SOURCE_UNAVAILABLE';
      next.source_confidence = adjustConfidence(next);
      markChanged('Source outage; status set to SOURCE_UNAVAILABLE');
      next.next_verification_at = nextVerificationAt(next, now);
      break;

    case 'SOURCE_RECOVERED':
      // A source recovering does NOT prove previously listed vacancies are
      // still open. Return to a pending-verification state; a fresh
      // VERIFIED_ACTIVE event (with new verification evidence) is required to
      // restore ACTIVE_VERIFIED. Do not resurrect the old last_verified_at.
      if (next.status === 'SOURCE_UNAVAILABLE') {
        next.status = 'ACTIVE_UNVERIFIED';
        next.outage_count = 0;
        next.last_fetched_at = now;
        // Preserve the original posting date; do not reset age. Keep the old
        // last_verified_at only as historical context — it must not make the
        // listing appear freshly verified.
        markChanged('Source recovered; re-verification required before verified-active');
      } else {
        reason = 'Source-recovered ignored for non-outage status';
      }
      next.next_verification_at = nextVerificationAt(next, now);
      break;

    case 'CLOSURE_CONFIRMED':
      if (!CLOSED_STATUSES.has(next.status)) {
        next.status = 'CLOSED';
        next.closure_evidence = evidence ?? 'Closure confirmed by source';
        markChanged('Closure confirmed by source evidence');
      } else {
        reason = 'Closure already recorded';
      }
      next.next_verification_at = null;
      break;

    case 'EXPIRATION_REACHED':
      if (!CLOSED_STATUSES.has(next.status)) {
        next.status = 'EXPIRED';
        next.closure_evidence = evidence ?? 'Expiration date reached';
        markChanged('Listing expired by date');
      } else {
        reason = 'Expiration ignored for closed listing';
      }
      next.next_verification_at = null;
      break;

    case 'REOPENED':
      // Reopening requires positive source evidence; re-verify rather than trust.
      if (CLOSED_STATUSES.has(next.status)) {
        next.status = 'ACTIVE_UNVERIFIED';
        next.closure_evidence = null;
        next.miss_count = 0;
        next.last_fetched_at = now;
        markChanged('Reopened on source evidence; pending re-verification');
      } else {
        reason = 'Reopen ignored for non-closed listing';
      }
      next.next_verification_at = nextVerificationAt(next, now);
      break;

    case 'REJECTED':
      next.status = 'REJECTED';
      next.closure_evidence = evidence ?? 'Listing rejected';
      markChanged('Listing rejected');
      next.next_verification_at = null;
      break;

    case 'REFRESHED':
      next.last_fetched_at = now;
      // Preserve posted_at; never reset age.
      if (next.status !== 'SOURCE_UNAVAILABLE') {
        next.status = withStaleness(next, now, staleAfterDays);
      }
      next.next_verification_at = nextVerificationAt(next, now);
      reason = next.status === 'STALE' ? 'Refreshed; stale by verification age' : 'Refreshed';
      break;
  }

  if (!CLOSED_STATUSES.has(next.status) && next.status !== 'SOURCE_UNAVAILABLE') {
    next.status = withStaleness(next, now, staleAfterDays);
  }
  return { status: next.status, state: next, changed, reason };
}

/** Create the initial state for a freshly discovered listing. */
export function initialState(postedAt: string | null, discoveredAt: string): JobState {
  const s: JobState = {
    status: 'ACTIVE_UNVERIFIED',
    posted_at: postedAt,
    discovered_at: discoveredAt,
    last_fetched_at: discoveredAt,
    last_verified_at: null,
    last_changed_at: null,
    next_verification_at: null,
    miss_count: 0,
    outage_count: 0,
    closure_evidence: null,
    source_confidence: 1,
    change_count: 0,
  };
  s.next_verification_at = nextVerificationAt(s, discoveredAt);
  return s;
}
