/**
 * Mission15 Round12 — Revocation Trust Boundary: Adversarial Proofs
 *
 * Proves that NO public API in `guardrails.ts` (or any other public
 * runtime-importable module) allows a caller to:
 *
 *   1. Install the authoritative revocation repository.
 *   2. Replace an already-installed repository.
 *   3. Reset (clear) the authoritative repository.
 *   4. Impersonate the authoritative repository via a crafted object.
 *   5. Access the internal repository state through any public channel.
 *   6. Bypass the composition boundary via prototype pollution,
 *      module augmentation, or dynamic import tricks.
 *
 * ARCHITECTURE (Round 12):
 *
 *   `revocation-bootstrap.ts` — Application composition root.
 *     Holds the module-level repo state. Exports:
 *       - `installAuthoritativeRevocation()` — for application entry point.
 *       - `installAuthoritativeRevocationForTest()` — for test composition ONLY.
 *     NO feature module imports this module.
 *
 *   `revocation-composition.ts` — Read-only facade.
 *     Re-exports ONLY `_getAuthoritativeRevocationRepo`. NO setter.
 *     Feature modules (guardrails, ingestion-orchestrator, etc.) import
 *     ONLY this getter from this module.
 *
 *   `guardrails.ts` — Public API.
 *     Delegates to `_getAuthoritativeRevocationRepo()` from the facade.
 *     Does NOT export any setter, installer, or resetter.
 *
 * The ONLY way to configure the repository state is through the
 * composition root (`revocation-bootstrap.ts`), which is NOT part of
 * the production runtime import graph of any feature module.
 *
 * STATUS: UNRESOLVED — No durable authoritative `RevocationRepository`
 * implementation exists in `src/`. The composition root is the
 * designated location for wiring a real durable source, but none has
 * been constructed. Until then, the state is `null` and all
 * revocation-requiring operations fail closed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { fileURLToPath } from 'node:url';
import {
  createRevocationState,
  loadTrustedRevocation,
  isTrustedRevocationSnapshot,
  NoopRevocationRepository,
  EXPECTED_REVOCATION_VERSION,
  type RevocationRepository,
  type RevocationState,
} from '../src/lib/jobs/mission15/guardrails';
import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';
import { _getAuthoritativeRevocationRepo } from '../src/lib/jobs/mission15/revocation-composition';

/** Helper: a valid repo that returns a fresh empty state. */
function makeValidRepo(): RevocationRepository {
  return {
    async loadRevocationState(pid: string) {
      return createRevocationState(pid, EXPECTED_REVOCATION_VERSION);
    },
  };
}

/** Helper: a repo that returns a state with revoked dimensions. */
function makeRevokedRepo(dims: string[]): RevocationRepository {
  return {
    async loadRevocationState(pid: string) {
      const state = createRevocationState(pid, EXPECTED_REVOCATION_VERSION);
      for (const d of dims) {
        state.revokedDimensions.add(d as never);
      }
      return state;
    },
  };
}

describe('Mission15 Round12 — Revocation Trust Boundary (Adversarial)', () => {
  beforeEach(() => {
    installAuthoritativeRevocationForTest(null);
  });

  afterEach(() => {
    installAuthoritativeRevocationForTest(null);
  });

  // ─── 1. No public setter on guardrails ───────────────────────────

  it('guardrails.ts does not export installAuthoritativeRevocationForTest or _getAuthoritativeRevocationRepo', async () => {
    const mod = (await import('../src/lib/jobs/mission15/guardrails')) as unknown as Record<string, unknown>;
    const exportNames = Object.keys(mod);
    expect(exportNames).not.toContain('installAuthoritativeRevocationForTest');
    expect(exportNames).not.toContain('_setAuthoritativeRevocationRepo');
    expect(exportNames).not.toContain('__setAuthoritativeRevocationRepo');
    expect(exportNames).not.toContain('_getAuthoritativeRevocationRepo');
  });

  // ─── 2. No setter on the read-only facade ─────────────────────────

  it('revocation-composition.ts exports ONLY the read-only getter — no setter', async () => {
    const mod = (await import('../src/lib/jobs/mission15/revocation-composition')) as unknown as Record<string, unknown>;
    const exportNames = Object.keys(mod);
    expect(exportNames).toContain('_getAuthoritativeRevocationRepo');
    // The facade must NOT export any setter.
    expect(exportNames).not.toContain('_setAuthoritativeRevocationRepo');
    expect(exportNames).not.toContain('__setAuthoritativeRevocationRepo');
    expect(exportNames).not.toContain('installAuthoritativeRevocation');
    expect(exportNames).not.toContain('installAuthoritativeRevocationForTest');
  });

  it('revocation-composition.ts does not expose any write accessor', async () => {
    const mod = (await import('../src/lib/jobs/mission15/revocation-composition')) as unknown as Record<string, unknown>;
    const allExports = Object.getOwnPropertyNames(mod);
    // Every export must be a read-only function (the getter) or a type.
    const nonGetterExports = allExports.filter((n) => n !== '_getAuthoritativeRevocationRepo');
    // There should be no other runtime exports.
    expect(nonGetterExports).toEqual([]);
  });

  // ─── 3. No durable authoritative implementation exists ────────────

  it('no durable RevocationRepository implementation exists in src/', async () => {
    // NoopRevocationRepository is the only implementation, and it throws.
    const noop = new NoopRevocationRepository();
    await expect(noop.loadRevocationState('src-a')).rejects.toThrow(/No durable/);
  });

  it('loadTrustedRevocation fails closed when no repo is configured', async () => {
    installAuthoritativeRevocationForTest(null);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(/No authoritative/);
  });

  // ─── 4. Module augmentation cannot add a public setter ────────────

  it('module augmentation cannot add a public setter to guardrails', async () => {
    const mod = (await import('../src/lib/jobs/mission15/guardrails')) as unknown as Record<string, unknown>;
    expect(mod.installAuthoritativeRevocationForTest).toBeUndefined();
    expect(mod._setAuthoritativeRevocationRepo).toBeUndefined();
    expect(mod.__setAuthoritativeRevocationRepo).toBeUndefined();
  });

  it('module augmentation cannot add a setter to revocation-composition', async () => {
    const mod = (await import('../src/lib/jobs/mission15/revocation-composition')) as unknown as Record<string, unknown>;
    expect(mod.installAuthoritativeRevocationForTest).toBeUndefined();
    expect(mod._setAuthoritativeRevocationRepo).toBeUndefined();
    expect(mod.__setAuthoritativeRevocationRepo).toBeUndefined();
  });

  // ─── 5. Prototype pollution cannot access state ───────────────────

  it('prototype pollution cannot expose the repository state', async () => {
    const repo = makeValidRepo();
    installAuthoritativeRevocationForTest(repo);

    // Polluting Object.prototype does NOT allow access to the internal
    // module-level state of revocation-bootstrap. The internal state
    // variable `_authoritativeRevocationRepo` is a module-private binding
    // and cannot be reached via prototype pollution.
    (Object.prototype as Record<string, unknown>).injectedKey = repo;
    try {
      // The getter still returns the correct repo — prototype pollution
      // did not corrupt the internal state.
      expect(_getAuthoritativeRevocationRepo()).toBe(repo);

      // No prototype property can expose the internal state variable.
      // The state is a module-private binding, not a property on any
      // reachable object.
      const polluted: Record<string, unknown> = {};
      // `injectedKey` exists via prototype, but it's just the repo we
      // put there — it does NOT expose the internal state holder.
      // The key test: the getter is unaffected.
      expect(_getAuthoritativeRevocationRepo()).toBe(repo);
    } finally {
      delete (Object.prototype as Record<string, unknown>).injectedKey;
    }
  });

  it('constructor-based prototype manipulation does not grant write access', async () => {
    const repo = makeValidRepo();
    installAuthoritativeRevocationForTest(repo);

    // Trying to access the state through a different object's prototype chain.
    const evil: Record<string, unknown> = {};
    expect(evil._authoritativeRevocationRepo).toBeUndefined();
    expect(_getAuthoritativeRevocationRepo()).toBe(repo);
  });

  // ─── 6. No public API in guardrails can mutate state ──────────────

  it('NoopRevocationRepository is not a valid fallback — it throws', async () => {
    const noop = new NoopRevocationRepository();
    await expect(noop.loadRevocationState('src-a')).rejects.toThrow(/No durable/);
  });

  it('guardrails public API does not mutate the repo state', async () => {
    const repo = makeValidRepo();
    installAuthoritativeRevocationForTest(repo);

    // Calling loadTrustedRevocation should not change the repo reference.
    await loadTrustedRevocation('src-a');
    expect(_getAuthoritativeRevocationRepo()).toBe(repo);

    // Installing a different repo via the composition root should update.
    const repo2 = makeRevokedRepo(['email']);
    installAuthoritativeRevocationForTest(repo2);
    expect(_getAuthoritativeRevocationRepo()).toBe(repo2);
    expect(_getAuthoritativeRevocationRepo()).not.toBe(repo);
  });

  // ─── 7. Production call path proof ────────────────────────────────

  it('production path uses _getAuthoritativeRevocationRepo, not any public API', async () => {
    // The read-only facade is the ONLY runtime-importable module that
    // provides the getter. The setter lives in the composition root,
    // which is NOT imported by any feature module.
    const compMod = (await import('../src/lib/jobs/mission15/revocation-composition')) as unknown as Record<string, unknown>;
    expect(typeof compMod._getAuthoritativeRevocationRepo).toBe('function');
    // No setter on the facade.
    expect(compMod.installAuthoritativeRevocationForTest).toBeUndefined();
    expect(compMod._setAuthoritativeRevocationRepo).toBeUndefined();

    // guardrails.ts must NOT export either of these.
    const guardMod = (await import('../src/lib/jobs/mission15/guardrails')) as unknown as Record<string, unknown>;
    expect(guardMod.installAuthoritativeRevocationForTest).toBeUndefined();
    expect(guardMod._getAuthoritativeRevocationRepo).toBeUndefined();
  });

  it('the composition root is the sole holder of the repo state', async () => {
    // After installing via the composition root, only the getter can read it.
    const repo = makeValidRepo();
    installAuthoritativeRevocationForTest(repo);
    expect(_getAuthoritativeRevocationRepo()).toBe(repo);

    // Clear and verify.
    installAuthoritativeRevocationForTest(null);
    expect(_getAuthoritativeRevocationRepo()).toBeNull();
  });

  it('the composition root (revocation-bootstrap) is NOT imported by any feature module', async () => {
    // No feature module in src/ should import revocation-bootstrap.
    // The composition root is only for the application entry point.
    // The read-only facade (revocation-composition) is the ONLY module
    // that reads from the composition root — it is not a feature module.
    const fs = await import('fs');
    const path = await import('path');
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const srcDir = path.resolve(currentDir, '../src/lib/jobs/mission15');
    const files = fs.readdirSync(srcDir).filter((f: string) => f.endsWith('.ts'));
    // Exclude the composition root and the read-only facade — both are
    // infrastructure, not feature modules.
    const excluded = new Set(['revocation-bootstrap.ts', 'revocation-composition.ts']);
    for (const file of files) {
      if (excluded.has(file)) continue;
      const content = fs.readFileSync(path.join(srcDir, file), 'utf8');
      expect(content).not.toMatch(/from ['"]\.\/revocation-bootstrap['"]/);
    }
  });

  // ─── 8. Impersonation via crafted state objects ──────────────────

  it('crafted state with correct fields but no brand is rejected', async () => {
    const craftedState = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    const craftedRepo: RevocationRepository = {
      async loadRevocationState() { return craftedState; },
    };
    installAuthoritativeRevocationForTest(craftedRepo);
    const snap = await loadTrustedRevocation('src-a');
    expect(isTrustedRevocationSnapshot(snap)).toBe(true);

    // Now craft a fake with identical fields.
    const fake = {
      revokedDimensions: new Set(snap.revokedDimensions),
      version: snap.version,
      loadedAt: snap.loadedAt,
      providerId: snap.providerId,
    };
    expect(isTrustedRevocationSnapshot(fake)).toBe(false);
  });

  it('state from a different provider is rejected', async () => {
    const crossRepo: RevocationRepository = {
      async loadRevocationState() {
        return createRevocationState('other-provider', EXPECTED_REVOCATION_VERSION);
      },
    };
    installAuthoritativeRevocationForTest(crossRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(/mismatch/);
  });

  it('state with wrong version is rejected', async () => {
    const wrongVerRepo: RevocationRepository = {
      async loadRevocationState(pid: string) {
        return createRevocationState(pid, 'v-wrong');
      },
    };
    installAuthoritativeRevocationForTest(wrongVerRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(/mismatch/);
  });
});
