import { describe, it, expect } from 'vitest';
import {
  PERMISSION_DIMENSIONS,
  ALL_PERMISSION_DIMENSIONS,
  BLOCKING_STATUSES,
  grant,
  buildProfile,
  permits,
  blocks,
  hasBlockingGrant,
  blockingDimensions,
  validateProfile,
  type PermissionProfile,
} from '../src/lib/jobs/mission15/permissions';

describe('permissions — dimension model', () => {
  it('defines exactly ten permission dimensions', () => {
    expect(PERMISSION_DIMENSIONS).toHaveLength(10);
    expect(ALL_PERMISSION_DIMENSIONS).toContain('automated_access');
    expect(ALL_PERMISSION_DIMENSIONS).toContain('ai_processing');
    expect(ALL_PERMISSION_DIMENSIONS).toContain('redistribution');
    expect(ALL_PERMISSION_DIMENSIONS).toContain('deep_linking');
    expect(ALL_PERMISSION_DIMENSIONS).toContain('application_facilitation');
  });

  it('treats UNKNOWN and PROHIBITED as blocking', () => {
    expect(BLOCKING_STATUSES.has('UNKNOWN')).toBe(true);
    expect(BLOCKING_STATUSES.has('PROHIBITED')).toBe(true);
    expect(BLOCKING_STATUSES.has('ALLOWED')).toBe(false);
    expect(BLOCKING_STATUSES.has('CONDITIONAL')).toBe(false);
  });

  it('permits only ALLOWED and CONDITIONAL', () => {
    expect(permits('ALLOWED')).toBe(true);
    expect(permits('CONDITIONAL')).toBe(true);
    expect(permits('PROHIBITED')).toBe(false);
    expect(permits('UNKNOWN')).toBe(false);
  });

  it('blocks on PROHIBITED and UNKNOWN', () => {
    expect(blocks('PROHIBITED')).toBe(true);
    expect(blocks('UNKNOWN')).toBe(true);
    expect(blocks('ALLOWED')).toBe(false);
  });
});

describe('permissions — grant and profile', () => {
  it('grant creates a grant with defaults', () => {
    const g = grant('ai_processing', 'ALLOWED', 'CC0 license verified');
    expect(g.dimension).toBe('ai_processing');
    expect(g.status).toBe('ALLOWED');
    expect(g.conditions).toEqual([]);
    expect(g.effectiveFrom).toBeTruthy();
  });

  it('buildProfile fills missing dimensions with UNKNOWN (fail closed)', () => {
    const profile = buildProfile('test-provider', {
      automated_access: grant('automated_access', 'ALLOWED', 'public API'),
    }, '2026-11-21T00:00:00.000Z');

    expect(profile.grants.automated_access.status).toBe('ALLOWED');
    // All other dimensions default to UNKNOWN.
    expect(profile.grants.ai_processing.status).toBe('UNKNOWN');
    expect(profile.grants.redistribution.status).toBe('UNKNOWN');
    expect(profile.grants.user_facing_display.status).toBe('UNKNOWN');
  });

  it('hasBlockingGrant returns true when any dimension is blocking', () => {
    const withUnknown = buildProfile('p', {}, '2026-11-21T00:00:00.000Z');
    expect(hasBlockingGrant(withUnknown)).toBe(true);

    const allAllowed = buildProfile('p', {
      ...Object.fromEntries(ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'verified')])),
    }, '2026-11-21T00:00:00.000Z') as PermissionProfile;
    expect(hasBlockingGrant(allAllowed)).toBe(false);
  });

  it('blockingDimensions lists the blocking dimensions', () => {
    const profile = buildProfile('p', {
      automated_access: grant('automated_access', 'ALLOWED', 'public API'),
      ai_processing: grant('ai_processing', 'PROHIBITED', 'terms forbid AI'),
    }, '2026-11-21T00:00:00.000Z');
    const blocked = blockingDimensions(profile);
    expect(blocked).toContain('ai_processing');
    expect(blocked).toContain('redistribution'); // default UNKNOWN
    expect(blocked).not.toContain('automated_access');
  });
});

describe('permissions — profile validation', () => {
  it('validateProfile returns no errors for a complete valid profile', () => {
    const profile = buildProfile('p', {
      ...Object.fromEntries(ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'verified evidence')])),
    }, '2026-11-21T00:00:00.000Z') as PermissionProfile;
    expect(validateProfile(profile)).toEqual([]);
  });

  it('validateProfile flags missing evidence for non-UNKNOWN grants', () => {
    const profile = buildProfile('p', {
      automated_access: grant('automated_access', 'ALLOWED', ''),
    }, '2026-11-21T00:00:00.000Z') as PermissionProfile;
    const errors = validateProfile(profile);
    expect(errors.some((e) => e.includes('Evidence required'))).toBe(true);
  });

  it('validateProfile flags CONDITIONAL without conditions', () => {
    const profile = buildProfile('p', {
      automated_access: grant('automated_access', 'CONDITIONAL', 'terms allow with conditions'),
    }, '2026-11-21T00:00:00.000Z') as PermissionProfile;
    const errors = validateProfile(profile);
    expect(errors.some((e) => e.includes('CONDITIONAL') && e.includes('condition'))).toBe(true);
  });
});
