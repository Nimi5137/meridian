/**
 * Mission15 Round10 — Adversarial Revocation Trust Boundary Tests
 *
 * Verifies that:
 * - `composeRevocationBoundary` is the ONLY public entry point for
 *   configuring the authoritative revocation repository.
 * - The old `configureRevocationRepository` is no longer exported.
 * - Ordinary callers cannot manufacture trusted snapshots.
 * - No silent fallback to test/noop repository exists.
 * - Failed reconfiguration attempts fail closed.
 * - Fake repositories, empty states, stale states, future timestamps,
 *   and revocations are all handled correctly.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createRevocationState,
  composeRevocationBoundary,
  loadTrustedRevocation,
  isTrustedRevocationSnapshot,
  NoopRevocationRepository,
  revokeDimension,
  EXPECTED_REVOCATION_VERSION,
  type RevocationRepository,
  type RevocationState,
  type TrustedRevocationSnapshot,
} from '../src/lib/jobs/mission15/guardrails';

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
      for (const d of dims) revokeDimension(state, d as never);
      return state;
    },
  };
}

describe('Round10: Revocation Trust Boundary — Adversarial', () => {
  beforeEach(() => {
    // Clear any prior configuration before each test.
    composeRevocationBoundary(null);
  });

  afterEach(() => {
    // Restore clean state after each test.
    composeRevocationBoundary(null);
  });

  // ─── Export surface ──────────────────────────────────────────────────

  it('composeRevocationBoundary is the ONLY exported configuration function', async () => {
    // The module should NOT export configureRevocationRepository.
    const mod = await import('../src/lib/jobs/mission15/guardrails') as unknown as Record<string, unknown>;
    expect(mod.configureRevocationRepository).toBeUndefined();
    expect(typeof mod.composeRevocationBoundary).toBe('function');
  });

  it('getAuthoritativeRevocationRepository is NOT publicly exported', async () => {
    const mod = await import('../src/lib/jobs/mission15/guardrails') as unknown as Record<string, unknown>;
    expect(mod.getAuthoritativeRevocationRepository).toBeUndefined();
  });

  // ─── Fail-closed when no repository is configured ───────────────────

  it('loadTrustedRevocation throws when no repository is configured', async () => {
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(
      /No authoritative revocation repository/,
    );
  });

  it('NoopRevocationRepository throws on load (no silent fallback)', async () => {
    const noop = new NoopRevocationRepository();
    await expect(noop.loadRevocationState('src-a')).rejects.toThrow(
      /No durable revocation repository/,
    );
  });

  it('production path cannot fall back to Noop — loadTrustedRevocation does not use Noop', async () => {
    // Even if Noop is imported, loadTrustedRevocation with no config
    // must throw — it does NOT silently use a Noop repository.
    composeRevocationBoundary(null);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow();
  });

  // ─── Fake repositories ──────────────────────────────────────────────

  it('fake repository returning empty state is accepted only through valid validation', async () => {
    composeRevocationBoundary(makeValidRepo());
    const snap = await loadTrustedRevocation('src-a');
    expect(isTrustedRevocationSnapshot(snap)).toBe(true);
    expect(snap.revokedDimensions.size).toBe(0);
  });

  it('fake repository with wrong providerId is rejected', async () => {
    const fakeRepo: RevocationRepository = {
      async loadRevocationState() {
        return createRevocationState('other-provider', EXPECTED_REVOCATION_VERSION);
      },
    };
    composeRevocationBoundary(fakeRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(
      /provider mismatch/,
    );
  });

  it('fake repository with wrong version is rejected', async () => {
    const fakeRepo: RevocationRepository = {
      async loadRevocationState(pid: string) {
        return createRevocationState(pid, 'v99');
      },
    };
    composeRevocationBoundary(fakeRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(
      /version mismatch/,
    );
  });

  it('fake repository that throws is rejected (fail closed)', async () => {
    const throwingRepo: RevocationRepository = {
      async loadRevocationState() {
        throw new Error('database unavailable');
      },
    };
    composeRevocationBoundary(throwingRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(
      /database unavailable/,
    );
  });

  it('fake repository returning malformed state is rejected', async () => {
    const malformedRepo: RevocationRepository = {
      async loadRevocationState() {
        return { not_a_valid_state: true } as unknown as RevocationState;
      },
    };
    composeRevocationBoundary(malformedRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow();
  });

  // ─── Stale and future timestamps ───────────────────────────────────

  it('stale state (>10 minutes) is rejected', async () => {
    const staleRepo: RevocationRepository = {
      async loadRevocationState(pid: string) {
        const state = createRevocationState(pid, EXPECTED_REVOCATION_VERSION);
        state.loadedAt = new Date(Date.now() - 11 * 60 * 1000).toISOString();
        return state;
      },
    };
    composeRevocationBoundary(staleRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(/stale/i);
  });

  it('future timestamp (>1 second ahead) is rejected', async () => {
    const futureRepo: RevocationRepository = {
      async loadRevocationState(pid: string) {
        const state = createRevocationState(pid, EXPECTED_REVOCATION_VERSION);
        state.loadedAt = new Date(Date.now() + 5000).toISOString();
        return state;
      },
    };
    composeRevocationBoundary(futureRepo);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(/future/i);
  });

  it('just-now timestamp (within tolerance) is accepted', async () => {
    composeRevocationBoundary(makeValidRepo());
    const snap = await loadTrustedRevocation('src-a');
    expect(snap.loadedAt).toBeTruthy();
  });

  // ─── Revocation ─────────────────────────────────────────────────────

  it('revoked dimensions are preserved in the trusted snapshot', async () => {
    composeRevocationBoundary(makeRevokedRepo(['commercial_use']));
    const snap = await loadTrustedRevocation('src-a');
    expect(snap.revokedDimensions.has('commercial_use')).toBe(true);
  });

  it('empty revocation (no dimensions revoked) is valid', async () => {
    composeRevocationBoundary(makeValidRepo());
    const snap = await loadTrustedRevocation('src-a');
    expect(snap.revokedDimensions.size).toBe(0);
  });

  // ─── Reconfiguration ───────────────────────────────────────────────

  it('reconfiguration to null causes subsequent loads to fail closed', async () => {
    composeRevocationBoundary(makeValidRepo());
    const snap1 = await loadTrustedRevocation('src-a');
    expect(isTrustedRevocationSnapshot(snap1)).toBe(true);

    // Reconfigure to null — next load must fail.
    composeRevocationBoundary(null);
    await expect(loadTrustedRevocation('src-a')).rejects.toThrow(
      /No authoritative revocation repository/,
    );
  });

  it('reconfiguration replaces the previous repository', async () => {
    composeRevocationBoundary(makeValidRepo());
    const snap1 = await loadTrustedRevocation('src-a');
    expect(snap1.revokedDimensions.size).toBe(0);

    // Replace with a revoked repo.
    composeRevocationBoundary(makeRevokedRepo(['metadata_storage']));
    const snap2 = await loadTrustedRevocation('src-a');
    expect(snap2.revokedDimensions.has('metadata_storage')).toBe(true);
  });

  // ─── Cannot manufacture trusted snapshots ───────────────────────────

  it('plain RevocationState is NOT a TrustedRevocationSnapshot', () => {
    const state = createRevocationState('src-a', EXPECTED_REVOCATION_VERSION);
    expect(isTrustedRevocationSnapshot(state)).toBe(false);
  });

  it('object with copied fields but no brand is NOT trusted', () => {
    composeRevocationBoundary(makeValidRepo());
    const snap = (async () => await loadTrustedRevocation('src-a'))();
    // Simulate a caller trying to copy the snapshot.
    const fake = {
      revokedDimensions: new Set(),
      version: EXPECTED_REVOCATION_VERSION,
      loadedAt: new Date().toISOString(),
      providerId: 'src-a',
    };
    expect(isTrustedRevocationSnapshot(fake)).toBe(false);
    // Clean up the async call.
    void snap;
  });
});
