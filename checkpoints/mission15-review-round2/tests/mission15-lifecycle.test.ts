import { describe, it, expect } from 'vitest';
import {
  evaluateLifecycleM15,
  isTransitionAllowed,
  ALLOWED_TRANSITIONS,
  isTerminal,
  isLive,
  EVENT_TARGET,
  type LifecycleEventM15,
} from '../src/lib/jobs/mission15/lifecycle-state';
import type { JobLifecycleStatus } from '../src/lib/jobs/mission15/job-model';

const NOW = '2026-11-22T00:00:00.000Z';

describe('lifecycle — allowed transitions', () => {
  it('DISCOVERED can transition to ACTIVE', () => {
    expect(isTransitionAllowed('DISCOVERED', 'ACTIVE')).toBe(true);
  });

  it('ACTIVE can transition to EXPIRED, REMOVED, UPDATED, UNCHANGED', () => {
    expect(isTransitionAllowed('ACTIVE', 'EXPIRED')).toBe(true);
    expect(isTransitionAllowed('ACTIVE', 'REMOVED')).toBe(true);
    expect(isTransitionAllowed('ACTIVE', 'UPDATED')).toBe(true);
    expect(isTransitionAllowed('ACTIVE', 'UNCHANGED')).toBe(true);
  });

  it('EXPIRED/REMOVED can transition to REINSTATED', () => {
    expect(isTransitionAllowed('EXPIRED', 'REINSTATED')).toBe(true);
    expect(isTransitionAllowed('REMOVED', 'REINSTATED')).toBe(true);
  });

  it('REJECTED_INVALID is terminal (only idempotent self-transition)', () => {
    expect(isTransitionAllowed('REJECTED_INVALID', 'ACTIVE')).toBe(false);
    expect(isTransitionAllowed('REJECTED_INVALID', 'REJECTED_INVALID')).toBe(true);
    expect(isTerminal('REJECTED_INVALID')).toBe(true);
  });

  it('DISCOVERED cannot jump directly to REMOVED', () => {
    expect(isTransitionAllowed('DISCOVERED', 'REMOVED')).toBe(false);
  });
});

describe('lifecycle — event targets', () => {
  it('maps events to their default target status', () => {
    expect(EVENT_TARGET.DISCOVERED).toBe('ACTIVE');
    expect(EVENT_TARGET.EXPLICIT_REMOVAL).toBe('REMOVED');
    expect(EVENT_TARGET.EXPIRATION_REACHED).toBe('EXPIRED');
    expect(EVENT_TARGET.REINSTATED).toBe('REINSTATED');
    expect(EVENT_TARGET.REJECTED_INVALID).toBe('REJECTED_INVALID');
  });

  it('every event has a target', () => {
    const events: LifecycleEventM15[] = [
      'DISCOVERED', 'ACTIVE', 'VERIFIED', 'UPDATED', 'UNCHANGED',
      'EXPIRATION_REACHED', 'EXPIRED', 'EXPLICIT_REMOVAL', 'SNAPSHOT_ABSENCE',
      'TIMEOUT_REMOVAL', 'REINSTATED', 'REJECTED_INVALID', 'RECOVERED',
    ];
    for (const e of events) {
      expect(EVENT_TARGET[e]).not.toBeNull();
    }
  });
});

describe('lifecycle — evaluateLifecycleM15', () => {
  it('applies DISCOVERED → ACTIVE', () => {
    const result = evaluateLifecycleM15({
      current: 'DISCOVERED',
      event: 'DISCOVERED',
      now: NOW,
    });
    expect(result.applied).toBe(true);
    expect(result.status).toBe('ACTIVE');
    expect(result.transition?.to).toBe('ACTIVE');
  });

  it('is idempotent when target equals current', () => {
    const result = evaluateLifecycleM15({
      current: 'ACTIVE',
      event: 'ACTIVE',
      now: NOW,
    });
    expect(result.idempotent).toBe(true);
    expect(result.applied).toBe(false);
    expect(result.status).toBe('ACTIVE');
  });

  it('quarantines invalid transitions', () => {
    const result = evaluateLifecycleM15({
      current: 'DISCOVERED',
      event: 'EXPLICIT_REMOVAL',
      now: NOW,
    });
    expect(result.quarantined).toBe(true);
    expect(result.applied).toBe(false);
    expect(result.status).toBe('DISCOVERED');
  });

  it('applies explicit removal', () => {
    const result = evaluateLifecycleM15({
      current: 'ACTIVE',
      event: 'EXPLICIT_REMOVAL',
      now: NOW,
    });
    expect(result.applied).toBe(true);
    expect(result.status).toBe('REMOVED');
    expect(result.reason).toContain('explicit');
  });

  it('distinguishes snapshot-policy removal in the reason', () => {
    const result = evaluateLifecycleM15({
      current: 'ACTIVE',
      event: 'SNAPSHOT_ABSENCE',
      now: NOW,
      isSnapshotAbsence: true,
    });
    expect(result.applied).toBe(true);
    expect(result.reason).toContain('snapshot');
  });

  it('distinguishes timeout removal in the reason', () => {
    const result = evaluateLifecycleM15({
      current: 'ACTIVE',
      event: 'TIMEOUT_REMOVAL',
      now: NOW,
      isTimeout: true,
    });
    expect(result.applied).toBe(true);
    expect(result.reason).toContain('timeout');
  });

  it('reinstates an expired listing', () => {
    const result = evaluateLifecycleM15({
      current: 'EXPIRED',
      event: 'REINSTATED',
      now: NOW,
    });
    expect(result.applied).toBe(true);
    expect(result.status).toBe('REINSTATED');
  });

  it('rejects an invalid listing', () => {
    const result = evaluateLifecycleM15({
      current: 'ACTIVE',
      event: 'REJECTED_INVALID',
      now: NOW,
    });
    expect(result.applied).toBe(true);
    expect(result.status).toBe('REJECTED_INVALID');
  });
});

describe('lifecycle — multi-source removal rule', () => {
  it('one source removal does NOT remove a multi-source job', () => {
    const result = evaluateLifecycleM15({
      current: 'ACTIVE',
      event: 'EXPLICIT_REMOVAL',
      now: NOW,
      multiSourceConfirmed: true,
    });
    expect(result.applied).toBe(false);
    expect(result.status).toBe('ACTIVE');
    expect(result.reason).toContain('multiple sources');
  });

  it('single-source removal applies', () => {
    const result = evaluateLifecycleM15({
      current: 'ACTIVE',
      event: 'EXPLICIT_REMOVAL',
      now: NOW,
      multiSourceConfirmed: false,
    });
    expect(result.applied).toBe(true);
    expect(result.status).toBe('REMOVED');
  });
});

describe('lifecycle — live status', () => {
  it('ACTIVE/UPDATED/UNCHANGED/REINSTATED/DISCOVERED are live', () => {
    for (const s of ['ACTIVE', 'UPDATED', 'UNCHANGED', 'REINSTATED', 'DISCOVERED'] as JobLifecycleStatus[]) {
      expect(isLive(s)).toBe(true);
    }
  });

  it('EXPIRED/REMOVED/REJECTED_INVALID are not live', () => {
    for (const s of ['EXPIRED', 'REMOVED', 'REJECTED_INVALID'] as JobLifecycleStatus[]) {
      expect(isLive(s)).toBe(false);
    }
  });
});

describe('lifecycle — transition table integrity', () => {
  it('the allowed-transition table is non-trivial', () => {
    expect(ALLOWED_TRANSITIONS.size).toBeGreaterThan(20);
  });
});
