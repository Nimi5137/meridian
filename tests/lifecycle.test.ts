import { describe, it, expect } from 'vitest';
import {
  evaluateLifecycle,
  initialState,
  nextVerificationAt,
} from '../src/lib/jobs/lifecycle';

const NOW = '2026-11-21T00:00:00.000Z';

describe('initial state', () => {
  it('starts a newly discovered listing as ACTIVE_UNVERIFIED', () => {
    const state = initialState('2026-11-01T00:00:00.000Z', NOW);
    expect(state.status).toBe('ACTIVE_UNVERIFIED');
    expect(state.last_verified_at).toBeNull();
    expect(state.next_verification_at).not.toBeNull();
    expect(state.posted_at).toBe('2026-11-01T00:00:00.000Z');
  });
});

describe('lifecycle transitions', () => {
  it('does not verify a new listing automatically', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const r = evaluateLifecycle({ current: s, event: 'DISCOVERED', now: NOW });
    expect(r.status).toBe('ACTIVE_UNVERIFIED');
  });

  it('promotes to ACTIVE_VERIFIED on a verified-active event', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const r = evaluateLifecycle({ current: s, event: 'VERIFIED_ACTIVE', now: NOW });
    expect(r.status).toBe('ACTIVE_VERIFIED');
    expect(r.state.last_verified_at).toBe(NOW);
    expect(r.changed).toBe(true);
  });

  it('never closes a listing on a single missed crawl', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const r = evaluateLifecycle({ current: s, event: 'VERIFICATION_MISS', now: NOW });
    expect(r.status).not.toBe('CLOSED');
    expect(r.state.miss_count).toBe(1);
  });

  it('closes only after repeated consecutive misses', () => {
    let s = initialState('2026-11-01T00:00:00.000Z', NOW);
    s = evaluateLifecycle({ current: s, event: 'VERIFICATION_MISS', now: NOW }).state;
    s = evaluateLifecycle({ current: s, event: 'VERIFICATION_MISS', now: NOW }).state;
    const r = evaluateLifecycle({ current: s, event: 'VERIFICATION_MISS', now: NOW });
    expect(r.status).toBe('CLOSED');
    expect(r.state.closure_evidence).toContain('3 consecutive');
  });

  it('does not mass-expire during a temporary source outage', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const r = evaluateLifecycle({ current: s, event: 'SOURCE_OUTAGE', now: NOW });
    expect(r.status).toBe('SOURCE_UNAVAILABLE');
    // Recovering returns to active (verified if it was verified before).
    const rec = evaluateLifecycle({ current: r.state, event: 'SOURCE_RECOVERED', now: NOW });
    expect(rec.status).toBe('ACTIVE_UNVERIFIED');
  });

  it('does not restore ACTIVE_VERIFIED after recovery from an old verification (requires fresh verification)', () => {
    let s = initialState('2026-11-01T00:00:00.000Z', NOW);
    s = evaluateLifecycle({ current: s, event: 'VERIFIED_ACTIVE', now: NOW }).state;
    s = evaluateLifecycle({ current: s, event: 'SOURCE_OUTAGE', now: NOW }).state;
    const rec = evaluateLifecycle({ current: s, event: 'SOURCE_RECOVERED', now: NOW });
    // Section 4D: SOURCE_RECOVERED must not trust a stale verification
    // timestamp; the listing must be re-verified before ACTIVE_VERIFIED.
    expect(rec.status).toBe('ACTIVE_UNVERIFIED');
    expect(rec.state.outage_count).toBe(0);
  });

  it('marks EXPIRED by date and CLOSED by evidence', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const exp = evaluateLifecycle({ current: s, event: 'EXPIRATION_REACHED', now: NOW, evidence: 'expiry' });
    expect(exp.status).toBe('EXPIRED');
    const cl = evaluateLifecycle({ current: s, event: 'CLOSURE_CONFIRMED', now: NOW, evidence: 'reposting removed' });
    expect(cl.status).toBe('CLOSED');
    expect(cl.state.closure_evidence).toBe('reposting removed');
  });

  it('reopens on source evidence but re-verifies (does not trust)', () => {
    let s = initialState('2026-11-01T00:00:00.000Z', NOW);
    s = evaluateLifecycle({ current: s, event: 'CLOSURE_CONFIRMED', now: NOW }).state;
    const r = evaluateLifecycle({ current: s, event: 'REOPENED', now: NOW });
    expect(r.status).toBe('ACTIVE_UNVERIFIED');
    expect(r.state.closure_evidence).toBeNull();
  });

  it('rejects a listing', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const r = evaluateLifecycle({ current: s, event: 'REJECTED', now: NOW });
    expect(r.status).toBe('REJECTED');
    expect(r.state.next_verification_at).toBeNull();
  });

  it('preserves the original posting date across refreshes (never resets age)', () => {
    let s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const later = '2026-12-21T00:00:00.000Z';
    s = evaluateLifecycle({ current: s, event: 'REFRESHED', now: later }).state;
    expect(s.posted_at).toBe('2026-11-01T00:00:00.000Z');
    expect(s.last_fetched_at).toBe(later);
  });

  it('marks a listing STALE when unverified beyond the staleness window', () => {
    const s = initialState('2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    const r = evaluateLifecycle({
      current: s,
      event: 'REFRESHED',
      now: NOW,
      staleAfterDays: 14,
    });
    expect(r.status).toBe('STALE');
  });

  it('ignores a verified-active event for a closed listing', () => {
    let s = initialState('2026-11-01T00:00:00.000Z', NOW);
    s = evaluateLifecycle({ current: s, event: 'CLOSURE_CONFIRMED', now: NOW }).state;
    const r = evaluateLifecycle({ current: s, event: 'VERIFIED_ACTIVE', now: NOW });
    expect(r.status).toBe('CLOSED');
    expect(r.changed).toBe(false);
  });
});

describe('adaptive verification scheduling', () => {
  it('schedules unverified listings sooner than verified ones', () => {
    const unverified = initialState('2026-11-20T00:00:00.000Z', NOW);
    const verified = evaluateLifecycle({ current: unverified, event: 'VERIFIED_ACTIVE', now: NOW }).state;
    const unvNext = nextVerificationAt(unverified, NOW);
    const verNext = nextVerificationAt(verified, NOW);
    expect(unvNext).not.toBeNull();
    expect(verNext).not.toBeNull();
    expect(new Date(unvNext!).getTime()).toBeLessThanOrEqual(new Date(verNext!).getTime());
  });

  it('schedules no verification for closed listings', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const closed = evaluateLifecycle({ current: s, event: 'EXPIRATION_REACHED', now: NOW }).state;
    expect(nextVerificationAt(closed, NOW)).toBeNull();
  });

  it('retries a recovered-outage listing promptly', () => {
    const s = initialState('2026-11-01T00:00:00.000Z', NOW);
    const outage = evaluateLifecycle({ current: s, event: 'SOURCE_OUTAGE', now: NOW }).state;
    const next = nextVerificationAt(outage, NOW);
    expect(next).not.toBeNull();
    expect(new Date(next!).getTime() - Date.parse(NOW)).toBe(86_400_000);
  });
});
