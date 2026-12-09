/**
 * Mission015 Round 3 — Condition fulfilment adversarial tests.
 *
 * Tests the explicit condition-fulfilment mechanism: every conditional
 * grant preserves conditions, each condition has a verifiable
 * fulfilment record, unfulfilled condition blocks the operation,
 * fulfilment is tied to provider/dimension/activity, revocation
 * overrides fulfilment, expired/revoked fulfilment blocks, and
 * unknown/ambiguous conditions fail closed.
 *
 * Adversarial dimensions (10):
 *   1. Conditional commercial use without fulfilment → blocked
 *   2. Conditional storage without fulfilment → blocked
 *   3. Conditional grant WITH fulfilment → permitted
 *   4. Revocation after fulfilment → blocked
 *   5. Missing evidence → blocked
 *   6. Conditions applying to one activity, not another
 *   7. Expired fulfilment → blocked
 *   8. Fulfilment for wrong dimension → blocked
 *   9. Fulfilment for wrong provider → blocked
 *  10. Unknown/ambiguous condition text → fail closed
 */

import { describe, it, expect } from 'vitest';
import {
  PermissionEnforcer,
  applyGuardrail,
  checkEligibility,
  createFulfilmentStore,
  createRevocationState,
  revokeDimension,
  revokeFulfilment,
  revokeAllFulfilments,
  recordFulfilment,
  areConditionsFulfilled,
  isConditionFulfilled,
  ACTIVITY_PRESETS,
  loadTrustedRevocation,
  type TrustedRevocationSnapshot,
} from '../src/lib/jobs/mission15/guardrails';
import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';
import {
  buildProfile,
  grant,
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

function makeProfile(grants: Partial<Record<string, ReturnType<typeof grant>>>): PermissionProfile {
  return buildProfile('test-provider', grants as never, '2026-11-21T00:00:00.000Z');
}

/** Helper to create a fulfilled condition record. */
function fulfill(
  store: ReturnType<typeof createFulfilmentStore>,
  providerId: string,
  dimension: string,
  condition: string,
  activity: string,
  opts: { expiresAt?: string | null; evidence?: string } = {},
) {
  return recordFulfilment(store, {
    providerId,
    dimension: dimension as never,
    condition,
    activity,
    fulfilledAt: '2026-11-21T00:00:00.000Z',
    expiresAt: opts.expiresAt ?? null,
    evidence: opts.evidence ?? 'Evidence of fulfilment',
  });
}

describe('R3 — condition fulfilment: conditional commercial use no fulfilment', () => {
  it('blocks commercial use when CONDITIONAL grant has no fulfilment', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional terms', {
        conditions: ['must-attribute-source'],
      }),
    });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    const decision = enforcer.check(ACTIVITY_PRESETS.commercialUse, 'commercial-use');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('commercial_use: must-attribute-source');
  });

  it('applyGuardrail returns CONDITIONAL_UNFULFILLED for unfulfilled conditional commercial use', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional terms', {
        conditions: ['must-attribute-source'],
      }),
    });
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.commercialUse, undefined, 'commercial-use');
    expect(result.code).toBe('CONDITIONAL_UNFULFILLED');
    expect(result.eligible).toBe(false);
  });
});

describe('R3 — condition fulfilment: conditional storage no fulfilment', () => {
  it('blocks full description storage when CONDITIONAL grant has no fulfilment', async () => {
    const profile = makeProfile({
      full_description_storage: grant('full_description_storage', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution-on-display'],
      }),
    });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    const decision = enforcer.check(ACTIVITY_PRESETS.storeDescriptions, 'ingestion');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('full_description_storage: attribution-on-display');
  });

  it('blocks metadata storage when CONDITIONAL grant has no fulfilment', async () => {
    const profile = makeProfile({
      metadata_storage: grant('metadata_storage', 'CONDITIONAL', 'conditional', {
        conditions: ['no-redistribution'],
      }),
    });
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'));
    const decision = enforcer.check(ACTIVITY_PRESETS.storeMetadata, 'ingestion');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('metadata_storage: no-redistribution');
  });
});

describe('R3 — condition fulfilment: fulfilled conditions permit', () => {
  it('permits commercial use when all CONDITIONAL conditions are fulfilled', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional terms', {
        conditions: ['must-attribute-source', 'non-commercial-core'],
      }),
    });
    const store = createFulfilmentStore();
    fulfill(store, profile.providerId, 'commercial_use', 'must-attribute-source', 'commercial-use');
    fulfill(store, profile.providerId, 'commercial_use', 'non-commercial-core', 'commercial-use');
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'), store);
    const decision = enforcer.check(ACTIVITY_PRESETS.commercialUse, 'commercial-use');
    expect(decision.eligible).toBe(true);
    expect(decision.unfulfilledConditions).toHaveLength(0);
  });

  it('guard() executes the operation when conditions are fulfilled', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    fulfill(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use');
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'), store);
    const result = enforcer.guard(ACTIVITY_PRESETS.commercialUse, () => 'operation-result', 'commercial-use');
    expect(result.eligible).toBe(true);
    expect(result.result).toBe('operation-result');
  });

  it('guard() does NOT execute when conditions are unfulfilled', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    // No fulfilment recorded.
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'), store);
    const result = enforcer.guard(ACTIVITY_PRESETS.commercialUse, () => 'should-not-run', 'commercial-use');
    expect(result.eligible).toBe(false);
    expect(result.result).toBeNull();
  });
});

describe('R3 — condition fulfilment: revocation overrides fulfilment', () => {
  it('revoked dimension blocks even after fulfilment', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'ALLOWED', 'allowed'),
    });
    const store = createFulfilmentStore();
    const rev = await trustedRevocation('test-src');
    const enforcer = new PermissionEnforcer(profile, rev, store);

    // Before revocation: eligible.
    expect(enforcer.check(ACTIVITY_PRESETS.commercialUse).eligible).toBe(true);

    // Revoke commercial_use.
    revokeDimension(rev, 'commercial_use');
    revokeFulfilment(store, profile.providerId, 'commercial_use');

    // After revocation: blocked.
    const decision = enforcer.check(ACTIVITY_PRESETS.commercialUse);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('commercial_use');
  });

  it('revokeAllFulfilments clears all fulfilment for a provider', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution', 'non-commercial'],
      }),
      ai_processing: grant('ai_processing', 'CONDITIONAL', 'conditional', {
        conditions: ['data-minimization'],
      }),
    });
    const store = createFulfilmentStore();
    fulfill(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use');
    fulfill(store, profile.providerId, 'commercial_use', 'non-commercial', 'commercial-use');
    fulfill(store, profile.providerId, 'ai_processing', 'data-minimization', 'ai-enrich');

    // All fulfilled initially.
    expect(isConditionFulfilled(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use')).toBe(true);

    // Revoke all fulfilments.
    revokeAllFulfilments(store, profile.providerId);

    // All now unfulfilled.
    expect(isConditionFulfilled(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use')).toBe(false);
    expect(isConditionFulfilled(store, profile.providerId, 'ai_processing', 'data-minimization', 'ai-enrich')).toBe(false);
  });
});

describe('R3 — condition fulfilment: missing evidence', () => {
  it('a condition with no fulfilment record is blocked (fail closed)', async () => {
    const profile = makeProfile({
      automated_access: grant('automated_access', 'CONDITIONAL', 'conditional', {
        conditions: ['rate-limit-respected'],
      }),
    });
    const store = createFulfilmentStore();
    // Store exists but no fulfilment for this condition.
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'), store);
    const decision = enforcer.check(ACTIVITY_PRESETS.fetch, 'fetch');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('automated_access: rate-limit-respected');
  });

  it('multiple conditions: one fulfilled, one not → blocked', async () => {
    const profile = makeProfile({
      automated_access: grant('automated_access', 'CONDITIONAL', 'conditional', {
        conditions: ['rate-limit-respected', 'attribution-on-fetch'],
      }),
    });
    const store = createFulfilmentStore();
    fulfill(store, profile.providerId, 'automated_access', 'rate-limit-respected', 'fetch');
    // attribution-on-fetch is NOT fulfilled.
    const enforcer = new PermissionEnforcer(profile, await trustedRevocation('test-src'), store);
    const decision = enforcer.check(ACTIVITY_PRESETS.fetch, 'fetch');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('automated_access: attribution-on-fetch');
    expect(decision.unfulfilledConditions).not.toContain('automated_access: rate-limit-respected');
  });
});

describe('R3 — condition fulfilment: conditions apply per activity', () => {
  it('fulfilment for activity A does NOT permit activity B', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    // Fulfilment recorded for 'commercial-use' activity.
    fulfill(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use');

    // Checking for 'display' activity should NOT match.
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.commercialUse, store, 'display');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('commercial_use: attribution');
  });

  it('fulfilment for ingestion does NOT permit display', async () => {
    const profile = makeProfile({
      user_facing_display: grant('user_facing_display', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution-on-display'],
      }),
    });
    const store = createFulfilmentStore();
    fulfill(store, profile.providerId, 'user_facing_display', 'attribution-on-display', 'ingestion');

    // Checking for 'display' activity should NOT match.
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.displayToUsers, store, 'display');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('user_facing_display: attribution-on-display');
  });
});

describe('R3 — condition fulfilment: expired fulfilment', () => {
  it('expired fulfilment blocks the operation', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    fulfill(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use', {
      expiresAt: '2026-11-20T00:00:00.000Z',
    });
    // Check at a time after expiry.
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.commercialUse, store, 'commercial-use', '2026-11-22T00:00:00.000Z');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toContain('commercial_use: attribution');
  });

  it('non-expired fulfilment permits at the current time', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    fulfill(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use', {
      expiresAt: '2026-12-01T00:00:00.000Z',
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.commercialUse, store, 'commercial-use', '2026-11-22T00:00:00.000Z');
    expect(decision.eligible).toBe(true);
  });

  it('fulfilment expiring exactly at check time is blocked (<=)', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    const expiry = '2026-11-22T00:00:00.000Z';
    fulfill(store, profile.providerId, 'commercial_use', 'attribution', 'commercial-use', {
      expiresAt: expiry,
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.commercialUse, store, 'commercial-use', expiry);
    expect(decision.eligible).toBe(false);
  });
});

describe('R3 — condition fulfilment: fulfilment tied to provider/dimension', () => {
  it('fulfilment for wrong provider does NOT match', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    // Fulfilment for a DIFFERENT provider.
    fulfill(store, 'other-provider', 'commercial_use', 'attribution', 'commercial-use');
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.commercialUse, store, 'commercial-use');
    expect(decision.eligible).toBe(false);
  });

  it('fulfilment for wrong dimension does NOT match', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const store = createFulfilmentStore();
    // Fulfilment for a different dimension.
    fulfill(store, profile.providerId, 'ai_processing', 'attribution', 'commercial-use');
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.commercialUse, store, 'commercial-use');
    expect(decision.eligible).toBe(false);
  });
});

describe('R3 — condition fulfilment: unknown/ambiguous conditions fail closed', () => {
  it('condition with empty string fails closed', async () => {
    const profile = makeProfile({
      commercial_use: grant('commercial_use', 'CONDITIONAL', 'conditional', {
        conditions: [''],
      }),
    });
    const store = createFulfilmentStore();
    // Round 5: An empty string is a malformed condition — validateConditions
    // rejects it. The dimension is blocked with a validation error.
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.commercialUse, store, 'commercial-use');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions.some(
      (u) => u.startsWith('commercial_use:') && u.includes('empty'),
    )).toBe(true);
  });

  it('condition with whitespace-only text fails closed without fulfilment', async () => {
    const profile = makeProfile({
      metadata_storage: grant('metadata_storage', 'CONDITIONAL', 'conditional', {
        conditions: ['   '],
      }),
    });
    const store = createFulfilmentStore();
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.storeMetadata, store, 'ingestion');
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toHaveLength(1);
  });
});

describe('R3 — condition fulfilment: areConditionsFulfilled helper', () => {
  it('returns fulfilled=true when all conditions are fulfilled', async () => {
    const store = createFulfilmentStore();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'CONDITIONAL', 'conditional', {
        conditions: ['a', 'b'],
      }),
    });
    fulfill(store, profile.providerId, 'automated_access', 'a', 'fetch');
    fulfill(store, profile.providerId, 'automated_access', 'b', 'fetch');
    const result = areConditionsFulfilled(store, profile.providerId, 'automated_access', ['a', 'b'], 'fetch');
    expect(result.fulfilled).toBe(true);
    expect(result.missing).toHaveLength(0);
  });

  it('returns fulfilled=false and lists missing conditions', async () => {
    const store = createFulfilmentStore();
    const profile = makeProfile({
      automated_access: grant('automated_access', 'CONDITIONAL', 'conditional', {
        conditions: ['a', 'b', 'c'],
      }),
    });
    fulfill(store, profile.providerId, 'automated_access', 'a', 'fetch');
    const result = areConditionsFulfilled(store, profile.providerId, 'automated_access', ['a', 'b', 'c'], 'fetch');
    expect(result.fulfilled).toBe(false);
    expect(result.missing).toEqual(['b', 'c']);
  });
});

describe('R3 — condition fulfilment: checkEligibility without fulfilment store', () => {
  it('CONDITIONAL grant without fulfilment store is ineligible (fail closed)', async () => {
    const profile = makeProfile({
      automated_access: grant('automated_access', 'CONDITIONAL', 'conditional', {
        conditions: ['attribution'],
      }),
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.fetch);
    expect(decision.eligible).toBe(false);
    expect(decision.grantsPermit).toBe(true); // Grants permit, but conditions unfulfilled.
    expect(decision.unfulfilledConditions).toHaveLength(1);
  });
});
