/**
 * Mission012 correction-round integration test — operator source registry.
 *
 * Verifies onboarding validation, dynamic registration without per-board
 * code, per-source scheduling, and large-config handling. No network.
 */

import { describe, it, expect } from 'vitest';

import { SourceRegistry, validateSource, buildRegistry, type SourceRegistration } from '../src/lib/jobs/source-registry';

function atsReg(overrides: Partial<SourceRegistration> = {}): SourceRegistration {
  return {
    id: 'greenhouse:acme',
    kind: 'ats',
    adapterId: 'greenhouse',
    board: 'acme',
    company: 'Acme',
    accessMethod: 'Greenhouse public board JSON',
    requiresAuthorization: false,
    schedule: { intervalMinutes: 60, enabled: true },
    ...overrides,
  };
}

function feedReg(overrides: Partial<SourceRegistration> = {}): SourceRegistration {
  return {
    id: 'feed:gov-jobs',
    kind: 'public_feed',
    adapterId: 'feed-gov',
    board: 'gov',
    company: 'Government Board',
    accessMethod: 'Public JSON feed',
    requiresAuthorization: false,
    schedule: { intervalMinutes: 30, enabled: true },
    url: 'https://feed.example.com/jobs.json',
    mapping: { itemsPath: 'items', fieldMap: { id: 'id', title: 'name', url: 'link' } },
    ...overrides,
  };
}

describe('validateSource', () => {
  it('accepts a valid ATS registration', () => {
    expect(validateSource(atsReg()).ok).toBe(true);
  });
  it('accepts a valid feed registration', () => {
    expect(validateSource(feedReg()).ok).toBe(true);
  });
  it('rejects an invalid id', () => {
    expect(validateSource(atsReg({ id: 'bad id!' })).ok).toBe(false);
  });
  it('rejects a missing company', () => {
    expect(validateSource(atsReg({ company: '' })).ok).toBe(false);
  });
  it('rejects a non-positive schedule interval', () => {
    expect(validateSource(atsReg({ schedule: { intervalMinutes: 0, enabled: true } })).ok).toBe(false);
  });
  it('rejects a feed without a mapping', () => {
    expect(validateSource(feedReg({ mapping: undefined })).ok).toBe(false);
  });
  it('rejects a non-HTTPS feed url', () => {
    expect(validateSource(feedReg({ url: 'http://insecure.example.com' })).ok).toBe(false);
  });
  it('rejects a not_implemented source from being enabled', () => {
    const res = validateSource(atsReg({ id: 'workday:x', kind: 'not_implemented' }));
    expect(res.ok).toBe(false);
    expect(res.errors.join()).toMatch(/not implemented/);
  });
});

describe('SourceRegistry', () => {
  it('registers and retrieves sources', () => {
    const reg = new SourceRegistry();
    reg.register(atsReg());
    expect(reg.get('greenhouse:acme')?.board).toBe('acme');
    expect(reg.size()).toBe(1);
  });

  it('rejects invalid registrations without registering', () => {
    const reg = new SourceRegistry();
    const { registered } = reg.tryRegister(atsReg({ id: 'bad id!' }));
    expect(registered).toBe(false);
    expect(reg.size()).toBe(0);
  });

  it('lists enabled and disabled sources separately', () => {
    const reg = new SourceRegistry();
    reg.register(atsReg({ id: 'a' }));
    reg.register(atsReg({ id: 'b', schedule: { intervalMinutes: 60, enabled: false } }));
    expect(reg.list()).toHaveLength(2);
    expect(reg.enabled().map((s) => s.id)).toEqual(['a']);
  });

  it('supports many boards without per-board code changes', () => {
    const reg = new SourceRegistry();
    for (let i = 0; i < 50; i += 1) {
      reg.register(atsReg({ id: `greenhouse:board${i}`, board: `board${i}`, company: `Co${i}` }));
    }
    expect(reg.size()).toBe(50);
    expect(reg.enabled().length).toBe(50);
  });

  it('removes sources', () => {
    const reg = new SourceRegistry();
    reg.register(atsReg());
    expect(reg.remove('greenhouse:acme')).toBe(true);
    expect(reg.get('greenhouse:acme')).toBeNull();
  });
});

describe('buildRegistry', () => {
  it('accepts valid entries and reports rejected ones without failing', () => {
    const { registry, accepted, rejected } = buildRegistry([
      atsReg({ id: 'a' }),
      atsReg({ id: 'bad id!' }),
      feedReg({ id: 'f' }),
    ]);
    expect(registry.size()).toBe(2);
    expect(accepted.map((s) => s.id).sort()).toEqual(['a', 'f']);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].id).toBe('bad id!');
  });
});
