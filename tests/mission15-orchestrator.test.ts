import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';
import { describe, it, expect } from 'vitest';
import { IngestionOrchestrator } from '../src/lib/jobs/mission15/ingestion-orchestrator';
import { createProvider, type ProviderRegistration } from '../src/lib/jobs/mission15/provider-registry';
import { grant, ALL_PERMISSION_DIMENSIONS } from '../src/lib/jobs/mission15/permissions';
import { createRevocationState} from '../src/lib/jobs/mission15/guardrails';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import { FixtureAdapter, makeRecord } from './mission15-fixture-adapter';
import type { NormalizeMeta } from '../src/lib/jobs/normalize';
import { createCancelSignal } from '../src/lib/jobs/mission15/adapter-contract';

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
    credentialsEnv: ['TEST_API_KEY'],
    ...overrides,
  });
}

const meta: NormalizeMeta = {
  source: 'test-provider',
  board: 'test-board',
  company: 'Test Co',
  now: '2026-11-22T00:00:00.000Z',
};

function makeOrchestrator(repo = new InMemoryJobRepository()) {
  installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
  return new IngestionOrchestrator({
    repository: repo,
    pageSize: 10,
    maxRetries: 3,
    backoffMs: 1,
    maxBackoffMs: 2,
    fetchTimeoutMs: 5000,
  });
}

describe('orchestrator — guardrail gating', () => {
  it('blocks a provider whose permissions are UNKNOWN (fail closed)', async () => {
    const provider = makeProvider({
      permissions: { automated_access: grant('automated_access', 'UNKNOWN', 'not verified') },
    });
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord()],
    });
    const orch = makeOrchestrator();
    const result = await orch.runProvider(provider, adapter, meta);
    expect(result.blocked).toBe(true);
    expect(result.guardrail.code).toBe('BLOCKED');
    expect(result.error).toContain('guardrail');
  });

  it('blocks a disabled provider', async () => {
    const provider = makeProvider({ status: 'disabled' });
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord()],
    });
    const orch = makeOrchestrator();
    const result = await orch.runProvider(provider, adapter, meta);
    expect(result.blocked).toBe(true);
    expect(result.error).toContain('disabled');
  });

  it('does not fetch when blocked', async () => {
    const provider = makeProvider({
      permissions: { automated_access: grant('automated_access', 'PROHIBITED', 'forbidden') },
    });
    let fetchCalled = false;
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord()],
    });
    const origFetch = adapter.fetch.bind(adapter);
    adapter.fetch = async (ctx) => { fetchCalled = true; return origFetch(ctx); };
    const orch = makeOrchestrator();
    await orch.runProvider(provider, adapter, meta);
    expect(fetchCalled).toBe(false);
  });
});

describe('orchestrator — successful run', () => {
  it('fetches, processes, checkpoints, and completes', async () => {
    const provider = makeProvider();
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      // Distinct titles so the two records are distinct canonicals.
      records: [makeRecord({ sourceJobId: 'j1', title: 'Senior Engineer' }), makeRecord({ sourceJobId: 'j2', title: 'Data Analyst' })],
      pageSize: 10,
    });
    const repo = new InMemoryJobRepository();
    const orch = makeOrchestrator(repo);
    const result = await orch.runProvider(provider, adapter, meta);

    expect(result.blocked).toBe(false);
    expect(result.counts.completed).toBe(true);
    expect(result.counts.pagesFetched).toBe(1);
    expect(result.counts.recordsFetched).toBe(2);
    expect(result.counts.fetched).toBe(2);
    expect(result.counts.accepted).toBe(2);
    expect(await repo.countJobs()).toBe(2);

    // Checkpoint was persisted.
    const cp = await repo.getCheckpoint('ingestion:test-provider');
    expect(cp).not.toBeNull();
    expect(cp?.recordsProcessed).toBe(2);
  });

  it('pages through a large dataset', async () => {
    const provider = makeProvider();
    const records = Array.from({ length: 25 }, (_, i) => makeRecord({ sourceJobId: `j${i}` }));
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records,
      pageSize: 10,
    });
    const repo = new InMemoryJobRepository();
    const orch = makeOrchestrator(repo);
    // Orchestrator pageSize 10, so 25 records = 3 pages.
    const result = await orch.runProvider(provider, adapter, meta);
    expect(result.counts.pagesFetched).toBe(3);
    expect(result.counts.recordsFetched).toBe(25);
    expect(result.counts.completed).toBe(true);
  });

  it('is idempotent: re-running yields the same store state', async () => {
    const provider = makeProvider();
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord({ sourceJobId: 'j1' })],
    });
    const repo = new InMemoryJobRepository();
    const orch = makeOrchestrator(repo);
    await orch.runProvider(provider, adapter, meta);
    const count1 = await repo.countJobs();
    // Re-run with a fresh adapter (same data).
    const adapter2 = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord({ sourceJobId: 'j1' })],
    });
    await orch.runProvider(provider, adapter2, meta);
    const count2 = await repo.countJobs();
    expect(count1).toBe(count2);
  });
});

describe('orchestrator — error handling', () => {
  it('retries retryable errors and completes', async () => {
    const provider = makeProvider({
      retryPolicy: { maxAttempts: 3, backoffMs: 1, maxBackoffMs: 2, strategy: 'exponential', retryOnTimeout: true, retryOnServerError: true, retryOnRateLimit: true },
    });
    // Fail on the first call, succeed on the second.
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord({ sourceJobId: 'j1' })],
      failOnCall: 1,
      failureKind: 'RETRYABLE_SERVER_ERROR',
    });
    const orch = makeOrchestrator();
    const result = await orch.runProvider(provider, adapter, meta);
    expect(result.counts.retries).toBeGreaterThan(0);
    expect(result.counts.completed).toBe(true);
  });

  it('does not retry non-retryable errors (dead-letters)', async () => {
    const provider = makeProvider();
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord({ sourceJobId: 'j1' })],
      failOnCall: 1,
      failureKind: 'NON_RETRYABLE_AUTH',
    });
    const orch = makeOrchestrator();
    const result = await orch.runProvider(provider, adapter, meta);
    expect(result.counts.retries).toBe(0);
    expect(result.counts.completed).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('handles partial fetches', async () => {
    const provider = makeProvider();
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord({ sourceJobId: 'j1' })],
      partialOnCall: 1,
    });
    const orch = makeOrchestrator();
    const result = await orch.runProvider(provider, adapter, meta);
    expect(result.partial).toBe(true);
    expect(result.counts.completed).toBe(false);
    // Records from the partial page were still processed.
    expect(result.counts.recordsFetched).toBe(1);
  });

  it('handles an unhealthy adapter', async () => {
    const provider = makeProvider();
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord()],
      healthy: false,
    });
    const orch = makeOrchestrator();
    const result = await orch.runProvider(provider, adapter, meta);
    expect(result.error).toContain('unhealthy');
    expect(result.counts.completed).toBe(false);
  });
});

describe('orchestrator — cancellation', () => {
  it('stops when the cancel signal is set', async () => {
    const provider = makeProvider();
    const adapter = new FixtureAdapter({
      id: 'test-adapter',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: Array.from({ length: 25 }, (_, i) => makeRecord({ sourceJobId: `j${i}` })),
      pageSize: 10,
    });
    const orch = makeOrchestrator();
    const signal = createCancelSignal();
    signal.cancel();
    const result = await orch.runProvider(provider, adapter, meta, { signal });
    expect(result.error).toContain('cancelled');
    expect(result.counts.pagesFetched).toBe(0);
  });
});

describe('orchestrator — multi-provider isolation', () => {
  it('runs multiple providers with per-provider isolation', async () => {
    const providers = [
      makeProvider({ id: 'provider-a' }),
      makeProvider({ id: 'provider-b', status: 'disabled' }),
    ];
    const adapters = new Map([
      ['provider-a', new FixtureAdapter({
        id: 'adapter-a',
        syncMode: 'incremental_feed',
        paginationStrategy: 'cursor',
        records: [makeRecord({ sourceJobId: 'a1' })],
      })],
      ['provider-b', new FixtureAdapter({
        id: 'adapter-b',
        syncMode: 'incremental_feed',
        paginationStrategy: 'cursor',
        records: [makeRecord({ sourceJobId: 'b1' })],
      })],
    ]);
    const orch = makeOrchestrator();
    const results = await orch.runProviders(
      providers,
      adapters,
      (reg) => ({ ...meta, source: reg.id, board: `board-${reg.id}` }),
      { concurrency: 2 },
    );
    expect(results).toHaveLength(2);
    expect(results[0].providerId).toBe('provider-a');
    expect(results[0].counts.completed).toBe(true);
    expect(results[1].providerId).toBe('provider-b');
    expect(results[1].blocked).toBe(true);
  });
});
