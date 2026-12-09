# Mission015 — Lifecycle State Machine

## Statuses

`DISCOVERED → ACTIVE → UPDATED → UNCHANGED`
with branches to `EXPIRED`, `REMOVED`, `REINSTATED`, `REJECTED_INVALID`.

## Allowed transitions

The `ALLOWED_TRANSITIONS` table defines explicit status-to-status
transitions. Every other transition is quarantined (the event is
rejected, state unchanged). `REJECTED_INVALID` is terminal.

## Key rules

- **Incremental-miss ≠ deletion.** A listing missing from one
  incremental fetch does NOT become REMOVED. Removal requires an
  explicit removal signal or a snapshot-policy absence.
- **Snapshot-policy removal.** A listing absent from a fully successful
  full snapshot MAY be removed (after the absence threshold), but only
  if no other source confirms it.
- **Explicit removal vs. timeout.** These are distinct removal types,
  distinguished in the transition reason.
- **Expired ≠ active.** EXPIRED listings are not live and cannot serve
  user-facing display.
- **One provider's removal ≠ remove shared job.** If a job is confirmed
  by multiple sources, one source's removal only marks that source
  representation as withdrawn; the canonical job remains.
- **Provenance retained after withdrawal.** Withdrawn source
  representations are preserved (withdrawn=true), never deleted.
- **Idempotent.** Re-applying the same event yields the same state.
- **Invalid events quarantined.** Invalid transitions are rejected, not
  applied to state.

## Live status

`isLive()` returns true for DISCOVERED, ACTIVE, UPDATED, UNCHANGED,
REINSTATED. EXPIRED, REMOVED, REJECTED_INVALID are not live.
