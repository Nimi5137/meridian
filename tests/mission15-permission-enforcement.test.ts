/**
 * Mission015 Round 2 — Permission enforcement tests (all 10 dimensions).
 *
 * Each dimension must:
 *   - Block its operation when UNKNOWN or PROHIBITED.
 *   - Permit only when requirements are satisfied.
 *   - Support CONDITIONAL (surfaces conditions, does not silently fulfill).
 *   - Revocation blocks the next relevant operation.
 *
 * The 10 dimensions:
 *   automated_access, commercial_use, metadata_storage,
 *   full_description_storage, user_facing_display, ai_processing,
 *   derived_data, redistribution, deep_linking, application_facilitation.
 */

import { describe, it, expect } from 'vitest';
import {
  PermissionEnforcer,
  createRevocationState,
  revokeDimension,
  reinstateDimension,
  applyGuardrail,
  ACTIVITY_PRESETS,
  isDimensionBlocked,
  isDimensionPermitted,
  createFulfilmentStore,
  recordFulfilment,
  loadTrustedRevocation,
  type TrustedRevocationSnapshot,
} from '../src/lib/jobs/mission15/guardrails';
import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';
import {
  grant,
  ALL_PERMISSION_DIMENSIONS,
  type PermissionDimension,
  type PermissionProfile,
} from '../src/lib/jobs/mission15/permissions';


// Helper: create a trusted revocation snapshot for tests via the trusted boundary.
async function trustedRevocation(providerId: string = 'test-src'): Promise<TrustedRevocationSnapshot> {
  const repo = {
    async loadRevocationState(pid: string) {
      return createRevocationState(pid, 'v1');
    },
  };
  installAuthoritativeRevocationForTest(repo);
  return await loadTrustedRevocation(providerId);
}

function makeProfile(overrides: Partial<Record<PermissionDimension, { status: 'ALLOWED' | 'CONDITIONAL' | 'PROHIBITED' | 'UNKNOWN'; conditions?: string[]; reason?: string }>> = {}): PermissionProfile {
  const grants: Record<PermissionDimension, ReturnType<typeof grant>> = {} as Record<PermissionDimension, ReturnType<typeof grant>>;
  for (const dim of ALL_PERMISSION_DIMENSIONS) {
    const override = overrides[dim];
    if (override) {
      grants[dim] = grant(dim, override.status, override.reason ?? 'ok', {
        conditions: override.conditions ?? [],
      });
    } else {
      grants[dim] = grant(dim, 'ALLOWED', 'ok');
    }
  }
  return { providerId: 'test-src', grants } as PermissionProfile;
}

describe('mission15 permissions — all 10 dimensions block when UNKNOWN', () => {
  it('each dimension blocks its operation when UNKNOWN', async () => {
    for (const dim of ALL_PERMISSION_DIMENSIONS) {
      const profile = makeProfile({ [dim]: { status: 'UNKNOWN' } });
      const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
      const decision = enforcer.check([dim]);
      expect(decision.eligible).toBe(false);
      expect(decision.blocked).toContain(dim);
    }
  });

  it('each dimension blocks its operation when PROHIBITED', async () => {
    for (const dim of ALL_PERMISSION_DIMENSIONS) {
      const profile = makeProfile({ [dim]: { status: 'PROHIBITED' } });
      const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
      const decision = enforcer.check([dim]);
      expect(decision.eligible).toBe(false);
      expect(decision.blocked).toContain(dim);
    }
  });

  it('each dimension permits when ALLOWED', async () => {
    for (const dim of ALL_PERMISSION_DIMENSIONS) {
      const profile = makeProfile({ [dim]: { status: 'ALLOWED' } });
      const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
      const decision = enforcer.check([dim]);
      expect(decision.eligible).toBe(true);
      expect(decision.permitted).toContain(dim);
    }
  });

  it('CONDITIONAL without fulfilment fails closed (not silently fulfilled)', async () => {
    const profile = makeProfile({
      commercial_use: { status: 'CONDITIONAL', conditions: ['must-attribute-source'], reason: 'conditional' },
    });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    const decision = enforcer.check([ACTIVITY_PRESETS.commercialUse[0]]);
    // No fulfilment store → condition is unfulfilled → fail closed.
    expect(decision.eligible).toBe(false);
    expect(decision.conditions).toContain('commercial_use: must-attribute-source');
    expect(decision.unfulfilledConditions).toContain('commercial_use: must-attribute-source');
  });

  it('CONDITIONAL with fulfilled conditions permits the operation', async () => {
    const profile = makeProfile({
      commercial_use: { status: 'CONDITIONAL', conditions: ['must-attribute-source'], reason: 'conditional' },
    });
    const fulfilment = createFulfilmentStore();
    recordFulfilment(fulfilment, {
      providerId: profile.providerId,
      dimension: 'commercial_use',
      condition: 'must-attribute-source',
      activity: 'commercial-use',
      fulfilledAt: '2026-11-21T00:00:00.000Z',
      expiresAt: null,
      evidence: 'Attribution applied to all commercial outputs',
    });
    const rev = await trustedRevocation('test-src');
    const enforcer = new PermissionEnforcer(profile, rev, fulfilment);
    const decision = enforcer.check([ACTIVITY_PRESETS.commercialUse[0]], 'commercial-use');
    expect(decision.eligible).toBe(true);
    expect(decision.conditions).toContain('commercial_use: must-attribute-source');
  });

  it('isDimensionBlocked returns true for UNKNOWN and PROHIBITED', async () => {
    for (const status of ['UNKNOWN', 'PROHIBITED']) {
      const profile = makeProfile({ automated_access: { status: status as 'UNKNOWN' | 'PROHIBITED' } });
      expect(isDimensionBlocked(profile, 'automated_access')).toBe(true);
    }
  });

  it('isDimensionPermitted returns true only for ALLOWED/CONDITIONAL', async () => {
    const allowedProfile = makeProfile({ automated_access: { status: 'ALLOWED' } });
    expect(isDimensionPermitted(allowedProfile, 'automated_access')).toBe(true);
    const prohibitedProfile = makeProfile({ automated_access: { status: 'PROHIBITED' } });
    expect(isDimensionPermitted(prohibitedProfile, 'automated_access')).toBe(false);
  });
});

describe('mission15 permissions — revocation blocks next operation', () => {
  it('revoked dimension blocks the operation', async () => {
    const profile = makeProfile({ commercial_use: { status: 'ALLOWED' } });
    const rev = await trustedRevocation('test-src');
    const enforcer = new PermissionEnforcer(profile, rev);
    // Before revocation: eligible.
    expect(enforcer.check(ACTIVITY_PRESETS.commercialUse).eligible).toBe(true);
    // Revoke.
    revokeDimension(rev, 'commercial_use');
    // After revocation: blocked.
    const decision = enforcer.check(ACTIVITY_PRESETS.commercialUse);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('commercial_use');
  });

  it('reinstated dimension permits again', async () => {
    const profile = makeProfile({ metadata_storage: { status: 'ALLOWED' } });
    const rev = await trustedRevocation('test-src');
    const enforcer = new PermissionEnforcer(profile, rev);
    revokeDimension(rev, 'metadata_storage');
    expect(enforcer.check(ACTIVITY_PRESETS.storeMetadata).eligible).toBe(false);
    reinstateDimension(rev, 'metadata_storage');
    expect(enforcer.check(ACTIVITY_PRESETS.storeMetadata).eligible).toBe(true);
  });

  it('revocation of one dimension does not block another', async () => {
    const profile = makeProfile({
      commercial_use: { status: 'ALLOWED' },
      user_facing_display: { status: 'ALLOWED' },
    });
    const rev = await trustedRevocation('test-src');
    const enforcer = new PermissionEnforcer(profile, rev);
    revokeDimension(rev, 'commercial_use');
    // user_facing_display is still permitted.
    expect(enforcer.check(ACTIVITY_PRESETS.displayToUsers).eligible).toBe(true);
  });
});

describe('mission15 permissions — enforcer.guard executes or skips', () => {
  it('guard runs operation when eligible', async () => {
    const profile = makeProfile({ automated_access: { status: 'ALLOWED' } });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    let ran = false;
    const result = enforcer.guard(ACTIVITY_PRESETS.fetch, () => { ran = true; return 'ok'; });
    expect(result.eligible).toBe(true);
    expect(ran).toBe(true);
    expect(result.result).toBe('ok');
  });

  it('guard skips operation when blocked', async () => {
    const profile = makeProfile({ automated_access: { status: 'PROHIBITED' } });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    let ran = false;
    const result = enforcer.guard(ACTIVITY_PRESETS.fetch, () => { ran = true; return 'ok'; });
    expect(result.eligible).toBe(false);
    expect(ran).toBe(false);
    expect(result.result).toBeNull();
  });

  it('guard skips operation when revoked', async () => {
    const profile = makeProfile({ automated_access: { status: 'ALLOWED' } });
    const rev = await trustedRevocation('test-src');
    revokeDimension(rev, 'automated_access');
    const enforcer = new PermissionEnforcer(profile, rev);
    let ran = false;
    const result = enforcer.guard(ACTIVITY_PRESETS.fetch, () => { ran = true; return 'ok'; });
    expect(result.eligible).toBe(false);
    expect(ran).toBe(false);
  });
});

describe('mission15 permissions — multi-dimension activities', () => {
  it('ingestion requires all dimensions (fetch + storeMetadata + commercial_use)', async () => {
    // All ALLOWED.
    const profile = makeProfile({});
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    const activity = [...ACTIVITY_PRESETS.fetch, ...ACTIVITY_PRESETS.storeMetadata, ...ACTIVITY_PRESETS.commercialUse];
    expect(enforcer.check(activity).eligible).toBe(true);

    // One PROHIBITED.
    const profile2 = makeProfile({ commercial_use: { status: 'PROHIBITED' } });
    const enforcer2 = new PermissionEnforcer(profile2, await trustedRevocation('test-src'));
    expect(enforcer2.check(activity).eligible).toBe(false);
  });

  it('deep_linking is independent of application_facilitation', async () => {
    // deep_linking ALLOWED, application_facilitation PROHIBITED.
    const profile = makeProfile({
      deep_linking: { status: 'ALLOWED' },
      application_facilitation: { status: 'PROHIBITED' },
    });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    // Deep-linking is permitted even though application facilitation is prohibited.
    expect(enforcer.check(ACTIVITY_PRESETS.deepLink).eligible).toBe(true);
    // Application facilitation is blocked.
    expect(enforcer.check(ACTIVITY_PRESETS.facilitateApplication).eligible).toBe(false);
  });

  it('application_facilitation is independent of deep_linking', async () => {
    const profile = makeProfile({
      deep_linking: { status: 'PROHIBITED' },
      application_facilitation: { status: 'ALLOWED' },
    });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    expect(enforcer.check(ACTIVITY_PRESETS.deepLink).eligible).toBe(false);
    expect(enforcer.check(ACTIVITY_PRESETS.facilitateApplication).eligible).toBe(true);
  });

  it('ai_processing and derived_data are independent', async () => {
    const profile = makeProfile({
      ai_processing: { status: 'PROHIBITED' },
      derived_data: { status: 'ALLOWED' },
    });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    expect(enforcer.check(ACTIVITY_PRESETS.aiEnrich).eligible).toBe(false);
    expect(enforcer.check(ACTIVITY_PRESETS.deriveData).eligible).toBe(true);
  });
});

describe('mission15 permissions — applyGuardrail produces structured result', () => {
  it('applyGuardrail returns ELIGIBLE for all-ALLOWED', async () => {
    const profile = makeProfile({});
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch);
    expect(result.code).toBe('ELIGIBLE');
    expect(result.eligible).toBe(true);
  });

  it('applyGuardrail returns BLOCKED for PROHIBITED', async () => {
    const profile = makeProfile({ automated_access: { status: 'PROHIBITED' } });
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch);
    expect(result.code).toBe('BLOCKED');
    expect(result.eligible).toBe(false);
  });

  it('applyGuardrail returns CONDITIONAL for CONDITIONAL with fulfilled conditions', async () => {
    const profile = makeProfile({
      automated_access: { status: 'CONDITIONAL', conditions: ['rate-limit-respected'], reason: 'conditional' },
    });
    const fulfilment = createFulfilmentStore();
    recordFulfilment(fulfilment, {
      providerId: profile.providerId,
      dimension: 'automated_access',
      condition: 'rate-limit-respected',
      activity: 'fetch',
      fulfilledAt: '2026-11-21T00:00:00.000Z',
      expiresAt: null,
      evidence: 'Rate limit of 100 req/min respected',
    });
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch, fulfilment, 'fetch');
    expect(result.code).toBe('CONDITIONAL');
    expect(result.eligible).toBe(true);
    expect(result.conditions).toContain('automated_access: rate-limit-respected');
  });

  it('applyGuardrail returns CONDITIONAL_UNFULFILLED for CONDITIONAL without fulfilment', async () => {
    const profile = makeProfile({
      automated_access: { status: 'CONDITIONAL', conditions: ['rate-limit-respected'], reason: 'conditional' },
    });
    // No fulfilment → fail closed.
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch);
    expect(result.code).toBe('CONDITIONAL_UNFULFILLED');
    expect(result.eligible).toBe(false);
    expect(result.unfulfilledConditions).toContain('automated_access: rate-limit-respected');
  });
});

describe('mission15 permissions — fail closed on missing profile entries', () => {
  it('missing grant is treated as UNKNOWN (fail closed)', async () => {
    const profile: PermissionProfile = {
      providerId: 'test-src',
      grants: {},
    } as PermissionProfile;
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    const decision = enforcer.check(ACTIVITY_PRESETS.fetch);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('automated_access');
  });
});
