import { describe, it, expect } from 'vitest';
import {
  ProviderRegistry,
  createProvider,
  validateProvider,
  defaultRetryPolicy,
  unknownRateLimits,
  type ProviderRegistration,
} from '../src/lib/jobs/mission15/provider-registry';
import { grant, ALL_PERMISSION_DIMENSIONS } from '../src/lib/jobs/mission15/permissions';

function fullPermissions() {
  return Object.fromEntries(
    ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', `verified ${d}`)]),
  );
}

function makeProvider(overrides: Partial<Parameters<typeof createProvider>[0]> = {}): ProviderRegistration {
  return createProvider({
    id: 'test-provider',
    displayName: 'Test Provider',
    category: 'feed',
    sourceType: 'json_feed',
    authType: 'api_key',
    syncMode: 'incremental_feed',
    paginationStrategy: 'cursor',
    removalCapability: 'snapshot_only',
    updateFrequency: 'hourly',
    maxBatch: 100,
    status: 'enabled',
    operationalReadiness: 'pilot',
    adapterId: 'test-adapter',
    permissions: fullPermissions(),
    ...overrides,
  });
}

describe('provider-registry — createProvider', () => {
  it('creates a provider with defaults filled in', () => {
    const p = makeProvider();
    expect(p.id).toBe('test-provider');
    expect(p.geoCoverage).toEqual([]);
    expect(p.languages).toEqual([]);
    expect(p.rateLimits).toEqual(unknownRateLimits());
    expect(p.retryPolicy.maxAttempts).toBe(3);
    expect(p.credentialsEnv).toEqual([]);
    expect(p.documentationUrl).toBeNull();
  });

  it('fills missing permission dimensions with UNKNOWN (fail closed)', () => {
    const p = createProvider({
      id: 'p',
      displayName: 'P',
      category: 'feed',
      sourceType: 'json_feed',
      authType: 'none',
      syncMode: 'full_snapshot',
      paginationStrategy: 'none',
      removalCapability: 'none',
      updateFrequency: 'daily',
      maxBatch: 50,
      status: 'pilot',
      operationalReadiness: 'experimental',
      adapterId: 'a',
      permissions: { automated_access: grant('automated_access', 'ALLOWED', 'public') },
    });
    expect(p.permissions.grants.automated_access.status).toBe('ALLOWED');
    expect(p.permissions.grants.ai_processing.status).toBe('UNKNOWN');
  });

  it('default retry policy is exponential with 3 attempts', () => {
    const r = defaultRetryPolicy();
    expect(r.maxAttempts).toBe(3);
    expect(r.strategy).toBe('exponential');
    expect(r.retryOnTimeout).toBe(true);
    expect(r.retryOnServerError).toBe(true);
    expect(r.retryOnRateLimit).toBe(true);
  });
});

describe('provider-registry — validation', () => {
  it('validateProvider returns no errors for a valid provider', () => {
    expect(validateProvider(makeProvider())).toEqual([]);
  });

  it('validateProvider flags missing required fields', () => {
    const p = makeProvider({ id: '', displayName: '' });
    const errors = validateProvider(p);
    expect(errors.some((e) => e.includes('id is required'))).toBe(true);
    expect(errors.some((e) => e.includes('displayName is required'))).toBe(true);
  });

  it('validateProvider flags capabilities exceeding permissions', () => {
    // ai_processing UNKNOWN but canEnrichAi true.
    const p = makeProvider({
      permissions: {
        ...fullPermissions(),
        ai_processing: grant('ai_processing', 'UNKNOWN', 'not verified'),
      },
      capabilities: {
        processing: { canSearch: true, canDeduplicate: true, canEnrichAi: true, canDeriveAnalytics: false, canDisplayUserFacing: false, canFacilitateApplication: false, canDeepLink: false },
      },
    });
    const errors = validateProvider(p);
    expect(errors.some((e) => e.includes('capabilities') && e.includes('ai_processing'))).toBe(true);
  });

  it('validateProvider flags empty credential env names', () => {
    const p = makeProvider({ credentialsEnv: [''] });
    const errors = validateProvider(p);
    expect(errors.some((e) => e.includes('empty env var name'))).toBe(true);
  });
});

describe('provider-registry — ProviderRegistry', () => {
  it('registers and retrieves providers', () => {
    const reg = new ProviderRegistry();
    const p = makeProvider();
    reg.register(p);
    expect(reg.has('test-provider')).toBe(true);
    expect(reg.get('test-provider')).toBe(p);
    expect(reg.get('nonexistent')).toBeNull();
  });

  it('filter returns providers matching a predicate', () => {
    const reg = new ProviderRegistry();
    reg.register(makeProvider({ id: 'a', status: 'enabled' }));
    reg.register(makeProvider({ id: 'b', status: 'disabled' }));
    const enabled = reg.filter((p) => p.status === 'enabled');
    expect(enabled).toHaveLength(1);
    expect(enabled[0].id).toBe('a');
  });

  it('validateAll returns errors only for invalid providers', () => {
    const reg = new ProviderRegistry();
    reg.register(makeProvider({ id: 'valid' }));
    reg.register(makeProvider({ id: '', displayName: '' }));
    const errors = reg.validateAll();
    expect(Object.keys(errors)).toContain('');
    expect(Object.keys(errors)).not.toContain('valid');
  });

  it('size counts registered providers', () => {
    const reg = new ProviderRegistry();
    expect(reg.size()).toBe(0);
    reg.register(makeProvider({ id: 'a' }));
    reg.register(makeProvider({ id: 'b' }));
    expect(reg.size()).toBe(2);
  });
});

describe('provider-registry — credential separation', () => {
  it('credentialsEnv stores names, not values', () => {
    const p = makeProvider({ credentialsEnv: ['USAJOBS_API_KEY', 'NAV_FEED_TOKEN'] });
    expect(p.credentialsEnv).toEqual(['USAJOBS_API_KEY', 'NAV_FEED_TOKEN']);
    // The registration itself must not contain the secret values.
    const serialized = JSON.stringify(p);
    expect(serialized).not.toContain('api_key_value');
  });
});
