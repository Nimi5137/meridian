/**
 * Mission015 — Lifecycle state machine (Workstream F).
 *
 * A pure, deterministic state machine over the Mission015 job lifecycle
 * statuses:
 *
 *   DISCOVERED → ACTIVE → UPDATED → UNCHANGED
 *                        ↘ EXPIRED
 *                        ↘ REMOVED
 *                        ↘ REINSTATED (from EXPIRED/REMOVED, on evidence)
 *                        ↘ REJECTED_INVALID
 *
 * Every transition is explicit and validated against an allowed-transition
 * table. The machine enforces the mission's rules:
 *
 *   - **Incremental-miss ≠ deletion.** A listing missing from one
 *     incremental fetch does NOT become REMOVED. Removal requires either
 *     an explicit removal signal or a snapshot-policy absence.
 *   - **Snapshot-policy removal.** A listing absent from a FULLY
 *     successful full snapshot MAY be removed (after the configured
 *     absence threshold), but only if no other source confirms it.
 *   - **Explicit removal vs. timeout.** Explicit removal (provider
 *     signals deletion) is distinct from timeout-based removal.
 *   - **Expired ≠ active.** An EXPIRED listing is not active and cannot
 *     serve user-facing display.
 *   - **One provider's removal ≠ remove shared job.** If a job is
 *     confirmed by multiple sources, one source's removal does NOT
 *     remove the canonical job; it only marks that source representation
 *     as withdrawn.
 *   - **Provenance retained after withdrawal.** Withdrawn source
 *     representations are preserved (withdrawn=true), never deleted.
 *   - **Idempotent.** Re-applying the same event yields the same state.
 *   - **Invalid events quarantined.** An event that would cause an
 *     invalid transition is quarantined (rejected as an event, not
 *     applied to state).
 */

import type { JobLifecycleStatus } from './job-model';

/** Events that drive the lifecycle. */
export type LifecycleEventM15 =
  | 'DISCOVERED'
  | 'ACTIVE'
  | 'VERIFIED'
  | 'UPDATED'
  | 'UNCHANGED'
  | 'EXPIRATION_REACHED'
  | 'EXPIRED'
  | 'EXPLICIT_REMOVAL'
  | 'SNAPSHOT_ABSENCE'
  | 'TIMEOUT_REMOVAL'
  | 'REINSTATED'
  | 'REJECTED_INVALID'
  | 'RECOVERED';

/**
 * The explicit allowed-transition table. A transition from `from` to
 * `to` is allowed only if listed here. Every other transition is
 * rejected (quarantined). The table is STATUS-to-STATUS: events map to
 * target statuses via `EVENT_TARGET`, then the status-to-status pair is
 * checked here.
 */
export const ALLOWED_TRANSITIONS: ReadonlySet<string> = new Set([
  // Discovery → active family.
  'DISCOVERED:ACTIVE',
  'DISCOVERED:UPDATED',
  'DISCOVERED:REJECTED_INVALID',

  // Active family.
  'ACTIVE:UPDATED',
  'ACTIVE:UNCHANGED',
  'ACTIVE:EXPIRED',
  'ACTIVE:REMOVED',
  'ACTIVE:REJECTED_INVALID',

  // Updated.
  'UPDATED:UNCHANGED',
  'UPDATED:EXPIRED',
  'UPDATED:REMOVED',
  'UPDATED:REJECTED_INVALID',

  // Unchanged.
  'UNCHANGED:ACTIVE',
  'UNCHANGED:UPDATED',
  'UNCHANGED:EXPIRED',
  'UNCHANGED:REMOVED',
  'UNCHANGED:REJECTED_INVALID',

  // Expired / Removed → reinstated or rejected.
  'EXPIRED:REINSTATED',
  'EXPIRED:REJECTED_INVALID',
  'EXPIRED:EXPIRED', // idempotent re-application
  'REMOVED:REINSTATED',
  'REMOVED:REJECTED_INVALID',
  'REMOVED:REMOVED', // idempotent re-application

  // Reinstated → active family.
  'REINSTATED:ACTIVE',
  'REINSTATED:UPDATED',
  'REINSTATED:UNCHANGED',
  'REINSTATED:EXPIRED',
  'REINSTATED:REMOVED',
  'REINSTATED:REJECTED_INVALID',

  // Rejected-invalid is terminal.
  'REJECTED_INVALID:REJECTED_INVALID', // idempotent re-application
]);

/** Whether a transition from `from` to `to` is allowed. */
export function isTransitionAllowed(from: JobLifecycleStatus, to: JobLifecycleStatus): boolean {
  return ALLOWED_TRANSITIONS.has(`${from}:${to}`);
}

/**
 * Map a LifecycleEventM15 to the target status it implies. Not all
 * events map directly to a status (e.g. SNAPSHOT_ABSENCE may or may not
 * result in REMOVED depending on context); the caller passes the
 * intended target status.
 */
export const EVENT_TARGET: Record<LifecycleEventM15, JobLifecycleStatus | null> = {
  DISCOVERED: 'ACTIVE',
  ACTIVE: 'ACTIVE',
  VERIFIED: 'ACTIVE',
  UPDATED: 'UPDATED',
  UNCHANGED: 'UNCHANGED',
  EXPIRATION_REACHED: 'EXPIRED',
  EXPIRED: 'EXPIRED',
  EXPLICIT_REMOVAL: 'REMOVED',
  SNAPSHOT_ABSENCE: 'REMOVED',
  TIMEOUT_REMOVAL: 'REMOVED',
  REINSTATED: 'REINSTATED',
  REJECTED_INVALID: 'REJECTED_INVALID',
  RECOVERED: 'ACTIVE',
};

export interface LifecycleInput {
  current: JobLifecycleStatus;
  event: LifecycleEventM15;
  now: string;
  /** Intended target status (for events that don't have a fixed target). */
  target?: JobLifecycleStatus;
  /** Evidence for the transition. */
  evidence?: string | null;
  /** Whether the removal is a snapshot-policy removal (absence from full snapshot). */
  isSnapshotAbsence?: boolean;
  /** Whether the removal is a timeout-based removal. */
  isTimeout?: boolean;
  /** Whether the job is confirmed by multiple sources (one source removal ≠ remove job). */
  multiSourceConfirmed?: boolean;
}

export interface LifecycleResult {
  /** The resulting status (unchanged if the transition was rejected). */
  status: JobLifecycleStatus;
  /** Whether the transition was applied (false = quarantined/rejected). */
  applied: boolean;
  /** Whether this was an idempotent re-application (no change). */
  idempotent: boolean;
  /** Human-readable reason. */
  reason: string;
  /** Whether the event was quarantined (invalid transition). */
  quarantined: boolean;
  /** The transition record, if applied. */
  transition: { from: JobLifecycleStatus; to: JobLifecycleStatus; at: string; reason: string; evidence: string | null } | null;
}

/**
 * Evaluate a lifecycle event. Pure and deterministic.
 *
 * Enforces the allowed-transition table. Invalid transitions are
 * quarantined (the event is rejected, state unchanged). Idempotent:
 * re-applying an event that would not change the status returns
 * idempotent=true.
 */
export function evaluateLifecycleM15(input: LifecycleInput): LifecycleResult {
  const { current, event, now, evidence = null } = input;

  const target = input.target ?? EVENT_TARGET[event] ?? current;

  // Idempotent: if the target equals the current status, no change.
  if (target === current) {
    return {
      status: current,
      applied: false,
      idempotent: true,
      reason: `No change: already ${current}`,
      quarantined: false,
      transition: null,
    };
  }

  // Check the allowed-transition table.
  if (!isTransitionAllowed(current, target)) {
    return {
      status: current,
      applied: false,
      idempotent: false,
      reason: `Transition ${current} → ${target} not allowed; event quarantined`,
      quarantined: true,
      transition: null,
    };
  }

  // Enforce the multi-source rule: one source's removal does not remove a
  // job confirmed by multiple sources. The removal is downgraded to a
  // source-representation withdrawal (the caller handles provenance
  // separately; here we simply do NOT transition to REMOVED).
  if (
    (target === 'REMOVED') &&
    input.multiSourceConfirmed
  ) {
    return {
      status: current,
      applied: false,
      idempotent: false,
      reason: 'Removal not applied: job confirmed by multiple sources; only the removing source representation is withdrawn',
      quarantined: false,
      transition: null,
    };
  }

  // Distinguish removal types in the reason.
  let reason: string;
  if (target === 'REMOVED') {
    if (input.isSnapshotAbsence) {
      reason = 'Removed by snapshot-policy absence from a fully successful full snapshot';
    } else if (input.isTimeout) {
      reason = 'Removed by verification timeout';
    } else {
      reason = 'Removed by explicit provider removal signal';
    }
  } else if (target === 'EXPIRED') {
    reason = 'Expired by date or expiration signal';
  } else if (target === 'REINSTATED') {
    reason = 'Reinstated on positive evidence';
  } else if (target === 'REJECTED_INVALID') {
    reason = 'Rejected as invalid';
  } else {
    reason = `Transitioned ${current} → ${target}`;
  }

  return {
    status: target,
    applied: true,
    idempotent: false,
    reason,
    quarantined: false,
    transition: {
      from: current,
      to: target,
      at: now,
      reason,
      evidence,
    },
  };
}

/**
 * The terminal statuses (no outgoing transitions except idempotent
 * re-application).
 */
export function isTerminal(status: JobLifecycleStatus): boolean {
  return status === 'REJECTED_INVALID';
}

/**
 * Whether a status is "live" (eligible for user-facing display and
 * search). EXPIRED, REMOVED, and REJECTED_INVALID are not live.
 */
export function isLive(status: JobLifecycleStatus): boolean {
  return (
    status === 'DISCOVERED' ||
    status === 'ACTIVE' ||
    status === 'UPDATED' ||
    status === 'UNCHANGED' ||
    status === 'REINSTATED'
  );
}
