import { describe, it, expect } from 'vitest';
import {
  checkEligibility,
  isDimensionPermitted,
  isDimensionBlocked,
  applyGuardrail,
  ACTIVITY_PRESETS,
  validateActivity,
  createFulfilmentStore,
  recordFulfilment,
} from '../src/lib/jobs/mission15/guardrails';
import {
  buildProfile,
  grant,
  ALL_PERMISSION_DIMENSIONS,
  type PermissionProfile,
} from '../src/lib/jobs/mission15/permissions';

function profileWith(grants: Partial<Record<string, ReturnType<typeof grant>>>): PermissionProfile {
  return buildProfile('test-provider', grants as never, '2026-11-21T00:00:00.000Z');
}

describe('guardrails — eligibility check', () => {
  it('permits an activity when all dimensions are ALLOWED', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'public API'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'CC0'),
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.fetch);
    expect(decision.eligible).toBe(true);
    expect(decision.blocked).toEqual([]);
    expect(decision.permitted).toContain('automated_access');
  });

  it('blocks an activity when a dimension is UNKNOWN (fail closed)', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'public API'),
      // metadata_storage defaults to UNKNOWN
    });
    const decision = checkEligibility(profile, ['automated_access', 'metadata_storage']);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('metadata_storage');
    expect(decision.blocked.length).toBe(1);
  });

  it('blocks an activity when a dimension is PROHIBITED', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'PROHIBITED', 'terms forbid automated access'),
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.fetch);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('automated_access');
  });

  it('CONDITIONAL permits but surfaces conditions (with fulfilment)', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'CONDITIONAL', 'terms allow with attribution', {
        conditions: ['attribution required', 'non-commercial only'],
      }),
    });
    const fulfilment = createFulfilmentStore();
    recordFulfilment(fulfilment, {
      providerId: profile.providerId,
      dimension: 'automated_access',
      condition: 'attribution required',
      activity: 'fetch',
      fulfilledAt: '2026-11-21T00:00:00.000Z',
      expiresAt: null,
      evidence: 'Attribution applied to all fetched records',
    });
    recordFulfilment(fulfilment, {
      providerId: profile.providerId,
      dimension: 'automated_access',
      condition: 'non-commercial only',
      activity: 'fetch',
      fulfilledAt: '2026-11-21T00:00:00.000Z',
      expiresAt: null,
      evidence: 'No commercial use; internal use only',
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.fetch, fulfilment, 'fetch');
    expect(decision.eligible).toBe(true);
    expect(decision.conditions).toHaveLength(2);
    expect(decision.conditions[0]).toContain('automated_access');
  });

  it('CONDITIONAL without fulfilment fails closed (unfulfilled conditions block)', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'CONDITIONAL', 'terms allow with attribution', {
        conditions: ['attribution required'],
      }),
    });
    // No fulfilment store → conditions are unfulfilled → fail closed.
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.fetch);
    expect(decision.eligible).toBe(false);
    expect(decision.unfulfilledConditions).toHaveLength(1);
    expect(decision.unfulfilledConditions[0]).toContain('attribution required');
  });

  it('a missing dimension in the profile is treated as blocked (fail closed)', () => {
    // Build a profile with only one grant; the rest default to UNKNOWN.
    const profile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
    });
    // Request an activity with a dimension not in the profile's explicit grants.
    const decision = checkEligibility(profile, ['automated_access', 'redistribution']);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('redistribution');
  });
});

describe('guardrails — dimension helpers', () => {
  it('isDimensionPermitted returns true only for ALLOWED/CONDITIONAL', () => {
    const allowed = profileWith({ automated_access: grant('automated_access', 'ALLOWED', 'ok') });
    expect(isDimensionPermitted(allowed, 'automated_access')).toBe(true);
    expect(isDimensionPermitted(allowed, 'ai_processing')).toBe(false); // UNKNOWN

    const conditional = profileWith({ automated_access: grant('automated_access', 'CONDITIONAL', 'ok', { conditions: ['x'] }) });
    expect(isDimensionPermitted(conditional, 'automated_access')).toBe(true);
  });

  it('isDimensionBlocked returns true for PROHIBITED/UNKNOWN/missing', () => {
    const profile = profileWith({ automated_access: grant('automated_access', 'PROHIBITED', 'no') });
    expect(isDimensionBlocked(profile, 'automated_access')).toBe(true);
    expect(isDimensionBlocked(profile, 'ai_processing')).toBe(true); // UNKNOWN
  });
});

describe('guardrails — applyGuardrail', () => {
  it('returns ELIGIBLE code when all allowed and no conditions', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'ok'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'ok'),
    });
    const result = applyGuardrail(profile, ['automated_access', 'metadata_storage']);
    expect(result.code).toBe('ELIGIBLE');
    expect(result.eligible).toBe(true);
  });

  it('returns CONDITIONAL code when conditions apply and are fulfilled', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'CONDITIONAL', 'ok', { conditions: ['attribution'] }),
    });
    const fulfilment = createFulfilmentStore();
    recordFulfilment(fulfilment, {
      providerId: profile.providerId,
      dimension: 'automated_access',
      condition: 'attribution',
      activity: 'fetch',
      fulfilledAt: '2026-11-21T00:00:00.000Z',
      expiresAt: null,
      evidence: 'Attribution applied',
    });
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch, fulfilment, 'fetch');
    expect(result.code).toBe('CONDITIONAL');
    expect(result.eligible).toBe(true);
  });

  it('returns CONDITIONAL_UNFULFILLED code when conditions are unfulfilled', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'CONDITIONAL', 'ok', { conditions: ['attribution'] }),
    });
    // No fulfilment store → condition is unfulfilled → fail closed.
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch);
    expect(result.code).toBe('CONDITIONAL_UNFULFILLED');
    expect(result.eligible).toBe(false);
    expect(result.unfulfilledConditions).toHaveLength(1);
  });

  it('returns BLOCKED code when any dimension blocks', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'UNKNOWN', 'not verified'),
    });
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch);
    expect(result.code).toBe('BLOCKED');
    expect(result.eligible).toBe(false);
  });

  it('reason is safe to log (no secrets)', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'PROHIBITED', 'terms forbid'),
    });
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.fetch);
    expect(result.reason).toContain('PROHIBITED');
    expect(result.reason).not.toContain('secret');
    expect(result.reason).not.toContain('token');
  });
});

describe('guardrails — activity validation', () => {
  it('validateActivity accepts known dimensions', () => {
    expect(validateActivity(ACTIVITY_PRESETS.fetch)).toEqual([]);
    expect(validateActivity(ACTIVITY_PRESETS.aiEnrich)).toEqual([]);
  });

  it('validateActivity rejects unknown dimensions', () => {
    const errors = validateActivity(['not_a_dimension' as never]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toContain('Unknown permission dimension');
  });
});

describe('guardrails — NAV AI-enrichment restriction preservation', () => {
  it('blocks ai_processing when UNKNOWN (the NAV scenario)', () => {
    // NAV's AI-processing scope is unconfirmed → UNKNOWN → blocked.
    const navProfile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'contractual API'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'contractual API'),
      full_description_storage: grant('full_description_storage', 'ALLOWED', 'contractual API'),
      user_facing_display: grant('user_facing_display', 'ALLOWED', 'contractual API'),
      // ai_processing left UNKNOWN
    });
    const result = applyGuardrail(navProfile, ACTIVITY_PRESETS.aiEnrich);
    expect(result.eligible).toBe(false);
    expect(result.code).toBe('BLOCKED');
  });
});

// Ensure all dimensions are covered by the presets somewhere.
describe('guardrails — preset coverage', () => {
  it('all ten dimensions are referenced across the presets', () => {
    const all = new Set<string>();
    for (const preset of Object.values(ACTIVITY_PRESETS)) {
      for (const d of preset) all.add(d);
    }
    for (const d of ALL_PERMISSION_DIMENSIONS) {
      expect(all.has(d)).toBe(true);
    }
  });
});

describe('guardrails — deep-linking dimension', () => {
  it('UNKNOWN deep_linking blocks deep-linking (fail closed)', () => {
    // deep_linking left UNKNOWN (default).
    const profile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'public API'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'CC0'),
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.deepLink);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('deep_linking');
  });

  it('PROHIBITED deep_linking blocks deep-linking', () => {
    const profile = profileWith({
      deep_linking: grant('deep_linking', 'PROHIBITED', 'terms forbid deep-linking to original pages'),
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.deepLink);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('deep_linking');
  });

  it('ALLOWED deep_linking permits deep-linking when other required permissions are satisfied', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'public API'),
      metadata_storage: grant('metadata_storage', 'ALLOWED', 'CC0'),
      deep_linking: grant('deep_linking', 'ALLOWED', 'terms permit deep-linking'),
    });
    const decision = checkEligibility(profile, ACTIVITY_PRESETS.deepLink);
    expect(decision.eligible).toBe(true);
    expect(decision.permitted).toContain('deep_linking');
    expect(decision.blocked).toEqual([]);
  });

  it('application_facilitation does NOT automatically grant deep_linking', () => {
    // application_facilitation is ALLOWED but deep_linking is UNKNOWN.
    const profile = profileWith({
      application_facilitation: grant('application_facilitation', 'ALLOWED', 'apply flows permitted'),
    });
    // The facilitateApplication preset is satisfied...
    const facDecision = checkEligibility(profile, ACTIVITY_PRESETS.facilitateApplication);
    expect(facDecision.eligible).toBe(true);
    // ...but deep-linking is independently blocked.
    const linkDecision = checkEligibility(profile, ACTIVITY_PRESETS.deepLink);
    expect(linkDecision.eligible).toBe(false);
    expect(linkDecision.blocked).toContain('deep_linking');
  });

  it('deep_linking ALLOWED does NOT automatically grant application_facilitation', () => {
    const profile = profileWith({
      deep_linking: grant('deep_linking', 'ALLOWED', 'linking permitted'),
    });
    const linkDecision = checkEligibility(profile, ACTIVITY_PRESETS.deepLink);
    expect(linkDecision.eligible).toBe(true);
    const facDecision = checkEligibility(profile, ACTIVITY_PRESETS.facilitateApplication);
    expect(facDecision.eligible).toBe(false);
    expect(facDecision.blocked).toContain('application_facilitation');
  });

  it('permission revocation (PROHIBITED) blocks a subsequent deep-linking operation', () => {
    // First: ALLOWED permits.
    const allowed = profileWith({
      deep_linking: grant('deep_linking', 'ALLOWED', 'initially permitted'),
    });
    expect(checkEligibility(allowed, ACTIVITY_PRESETS.deepLink).eligible).toBe(true);

    // Revoke: rebuild the profile with PROHIBITED.
    const revoked = profileWith({
      deep_linking: grant('deep_linking', 'PROHIBITED', 'revoked by terms update'),
    });
    const decision = checkEligibility(revoked, ACTIVITY_PRESETS.deepLink);
    expect(decision.eligible).toBe(false);
    expect(decision.blocked).toContain('deep_linking');
  });

  it('applyGuardrail returns BLOCKED for UNKNOWN deep_linking', () => {
    const profile = profileWith({
      automated_access: grant('automated_access', 'ALLOWED', 'public API'),
    });
    const result = applyGuardrail(profile, ACTIVITY_PRESETS.deepLink);
    expect(result.eligible).toBe(false);
    expect(result.code).toBe('BLOCKED');
  });
});
