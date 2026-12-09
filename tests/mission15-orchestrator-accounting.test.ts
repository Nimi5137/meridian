import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';
/**
 * Mission015 Round 2 — Orchestrator cumulative accounting tests.
 *
 * Requirements:
 *   - Counts must accumulate cumulatively across pages (NOT overwrite).
 *   - recordsProcessed must increase cumulatively after each page.
 *   - Resume preserves prior cumulative count.
 *   - Failed/partial pages must not advance checkpoint incorrectly.
 *   - Retry must not double-count committed records.
 *   - Idempotency preserved.
 */

import { describe, it, expect } from 'vitest';
import {
  IngestionOrchestrator,
  type OrchestratorOptions,
} from '../src/lib/jobs/mission15/ingestion-orchestrator';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import { createProvider, type ProviderRegistration } from '../src/lib/jobs/mission15/provider-registry';
import {
  grant,
  ALL_PERMISSION_DIMENSIONS,
} from '../src/lib/jobs/mission15/permissions';
import { createRevocationState} from '../src/lib/jobs/mission15/guardrails';
import type {
  RawFetchedRecord,
  FetchPage,
  JobDataAdapter,
  AdapterContext,
  AdapterHealth,
} from '../src/lib/jobs/mission15/adapter-contract';
import type { PermissionDimension, PermissionGrant } from '../src/lib/jobs/mission15/permissions';

// ── Test fixtures ────────────────────────────────────────────────────────

function makeProvider(overrides: Partial<Omit<ProviderRegistration, 'permissions'>> & { permissions?: Partial<Record<PermissionDimension, PermissionGrant>> } = {}): ProviderRegistration {
  void 0;
  return createProvider({
    id: 'test-src',
    displayName: 'Test Source',
    category: 'feed',
    sourceType: 'json_feed',
    authType: 'none',
    syncMode: 'incremental_feed',
    paginationStrategy: 'cursor',
    removalCapability: 'snapshot_only',
    updateFrequency: 'hourly',
    maxBatch: 100,
    status: 'enabled',
    operationalReadiness: 'pilot',
    adapterId: 'test-adapter',
    capabilities: {
      storage: {
        canStoreMetadata: true,
        canStoreFullDescription: false,
        canStoreOriginalSourceData: false,
        estimatedBytesPerRecord: null,
      },
      processing: {
          canSearch: false,
          canDeduplicate: false,
          canEnrichAi: false,
          canDeriveAnalytics: false,
          canDisplayUserFacing: false,
          canFacilitateApplication: false,
          canDeepLink: false,
      },
    },
    permissions: Object.fromEntries(
      ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'ok')]),
    ) as Partial<Record<PermissionDimension, PermissionGrant>>,
    ...overrides,
  } as unknown as Parameters<typeof createProvider>[0]);
}

function makeRawRecord(i: number, opts: { title?: string } = {}): RawFetchedRecord {
  return {
    sourceJobId: `job-${i}`,
    canonicalUrl: `https://example.com/job/${i}`,
    originalUrl: `https://example.com/job/${i}`,
    employerName: `Company ${i}`,
    employerId: null,
    title: opts.title ?? `Job ${i}`,
    location: 'Budapest',
    country: 'HU',
    description: `Description for job ${i}`,
    employmentType: 'full_time',
    postedAt: `2026-11-21T00:00:00.000Z`,
    expiresAt: null,
    removed: false,
    raw: {},
  };
}

/** A mock adapter that returns pages from a pre-built list. */
class MockAdapter implements JobDataAdapter {
  readonly id = 'test-adapter';
  readonly syncMode = 'incremental_feed' as const;
  readonly paginationStrategy = 'cursor' as const;
  pages: FetchPage[];
  calls = 0;
  constructor(pages: FetchPage[]) {
    this.pages = pages;
  }
  async init(): Promise<void> {}
  async health(): Promise<AdapterHealth> {
    return { healthy: true, detail: 'ok', rateLimits: null, initialized: true };
  }
  async fetch(_ctx: AdapterContext): Promise<FetchPage> {
    const page = this.pages[this.calls];
    this.calls += 1;
    return page;
  }
  async delete(_sid: string, _ctx: AdapterContext): Promise<boolean> { return true; }
  async getCheckpoint(_scope: string): Promise<{ value: string; exhausted: boolean } | null> { return null; }
  async saveCheckpoint(_scope: string, _cursor: { value: string; exhausted: boolean }): Promise<void> {}
  async getRateLimits(): Promise<null> { return null; }
}

function makePage(records: RawFetchedRecord[], nextCursor: string, exhausted: boolean): FetchPage {
  return {
    records,
    nextCursor: { value: nextCursor, exhausted },
    total: null,
    skipped: 0,
    partial: false,
    partialReason: null,
    rateLimitInfo: null,
  };
}

function makeOpts(): OrchestratorOptions {
  return {
    repository: new InMemoryJobRepository(),
    pageSize: 100,
    maxRetries: 2,
    backoffMs: 1,
    maxBackoffMs: 10,
    fetchTimeoutMs: 5000,
  };
}

function makeMeta() {
  return {
    source: 'test-src',
    sourceType: 'feed',
    fetchedAt: new Date().toISOString(),
  } as never;
}


function makeProfileWith(overrides: Partial<Record<PermissionDimension, { status: 'ALLOWED' | 'CONDITIONAL' | 'PROHIBITED' | 'UNKNOWN'; reason?: string }>>): Partial<Record<PermissionDimension, PermissionGrant>> {
  return Object.fromEntries(
    ALL_PERMISSION_DIMENSIONS.map((d) => {
      const ov = overrides[d];
      return [d, grant(d, ov?.status ?? 'ALLOWED', ov?.reason ?? 'ok')];
    }),
  ) as Partial<Record<PermissionDimension, PermissionGrant>>;
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('mission15 orchestrator — cumulative counting across pages', () => {
  it('counts accumulate cumulatively across 3+ pages (not overwritten)', async () => {
    const adapter = new MockAdapter([
      makePage(
        [
          makeRawRecord(1, { title: 'Job A1' }),
          makeRawRecord(2, { title: 'Job A2' }),
          makeRawRecord(3, { title: 'Job A3' }),
          makeRawRecord(4, { title: 'Job A4' }),
          { ...makeRawRecord(5, { title: '' }), sourceJobId: '' }, // invalid
        ],
        'cursor-1', false,
      ),
      makePage(
        [
          makeRawRecord(11, { title: 'Job B1' }),
          { ...makeRawRecord(1, { title: 'Job A1' }), sourceJobId: 'job-12' }, // same content, different source_job_id → merged
          makeRawRecord(13, { title: 'Job B3' }),
          makeRawRecord(1, { title: 'Job A1' }), // same source_job_id → unchanged
          makeRawRecord(15, { title: 'Job B5' }),
        ],
        'cursor-2', false,
      ),
      makePage(
        [
          makeRawRecord(21, { title: 'Job C1' }),
          makeRawRecord(22, { title: 'Job C2' }),
          { ...makeRawRecord(23, { title: '' }), sourceJobId: '' }, // invalid
          { ...makeRawRecord(24, { title: '' }), sourceJobId: '' }, // invalid
          makeRawRecord(25, { title: 'Job C5' }),
        ],
        'cursor-3', true,
      ),
    ]);

    const provider = makeProvider();
    const opts = makeOpts();
    opts.repository = new InMemoryJobRepository();
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);

    const result = await orchestrator.runProvider(provider, adapter, makeMeta());

    expect(result.counts.fetched).toBe(15);
    expect(result.counts.validated).toBe(12);
    expect(result.counts.accepted).toBe(10);
    expect(result.counts.merged).toBe(1);
    expect(result.counts.unchanged).toBe(1);
    expect(result.counts.rejected).toBe(3);
    expect(result.counts.invalid).toBe(3);
    expect(result.counts.pagesFetched).toBe(3);
    expect(result.counts.completed).toBe(true);
  });

  it('recordsProcessed increases cumulatively after each page', async () => {
    const adapter = new MockAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'c1', false),
      makePage([makeRawRecord(3), makeRawRecord(4)], 'c2', false),
      makePage([makeRawRecord(5), makeRawRecord(6)], 'c3', true),
    ]);

    const provider = makeProvider();
    const repository = new InMemoryJobRepository();
    const opts = makeOpts();
    opts.repository = repository;
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);

    const result = await orchestrator.runProvider(provider, adapter, makeMeta());
    expect(result.counts.recordsFetched).toBe(6);

    const cp = await repository.getCheckpoint(`ingestion:${provider.id}`);
    expect(cp).not.toBeNull();
    expect(cp!.recordsProcessed).toBe(6);
    expect(cp!.cursorValue).toBe('c3');
    expect(cp!.cursorExhausted).toBe(true);
  });

  it('resume preserves prior cumulative count', async () => {
    const provider = makeProvider();
    const repository = new InMemoryJobRepository();

    // Run 1: 2 pages of 2 records.
    const adapter1 = new MockAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'c1', false),
      makePage([makeRawRecord(3), makeRawRecord(4)], 'c2', false),
    ]);
    const opts1 = makeOpts();
    opts1.repository = repository;
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch1 = new IngestionOrchestrator(opts1);
    const r1 = await orch1.runProvider(provider, adapter1, makeMeta());
    expect(r1.counts.recordsFetched).toBe(4);

    // Run 2 (resume): 1 page of 2 records.
    const adapter2 = new MockAdapter([
      makePage([makeRawRecord(5), makeRawRecord(6)], 'c3', true),
    ]);
    const opts2 = makeOpts();
    opts2.repository = repository;
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch2 = new IngestionOrchestrator(opts2);
    const r2 = await orch2.runProvider(provider, adapter2, makeMeta());

    expect(r2.counts.recordsFetched).toBe(2);
    const cp = await repository.getCheckpoint(`ingestion:${provider.id}`);
    expect(cp!.recordsProcessed).toBe(6);
  });

  it('failed page does not advance checkpoint', async () => {
    const failingAdapter = new MockAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'c1', false),
    ]) as JobDataAdapter & { calls: number };
    // Make it throw on the second call.
    (failingAdapter as unknown as { fetch: typeof failingAdapter.fetch }).fetch = async (_ctx: AdapterContext) => {
      failingAdapter.calls += 1;
      if (failingAdapter.calls === 1) {
        return makePage([makeRawRecord(1), makeRawRecord(2)], 'c1', false);
      }
      throw new Error('Network error');
    };

    const provider = makeProvider();
    const repository = new InMemoryJobRepository();
    const opts = makeOpts();
    opts.repository = repository;
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);

    const result = await orchestrator.runProvider(provider, failingAdapter, makeMeta());

    expect(result.error).toContain('Network error');
    expect(result.partial).toBe(true);
    expect(result.counts.recordsFetched).toBe(2);

    const cp = await repository.getCheckpoint(`ingestion:${provider.id}`);
    expect(cp!.recordsProcessed).toBe(2);
    expect(cp!.cursorValue).toBe('c1');
    expect(cp!.cursorExhausted).toBe(false);
  });

  it('retry does not double-count committed records in the store', async () => {
    const provider = makeProvider();
    const repository = new InMemoryJobRepository();

    // Run 1: page 1 success, page 2 fails.
    const failingAdapter1 = new MockAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'c1', false),
    ]) as JobDataAdapter & { calls: number };
    (failingAdapter1 as unknown as { fetch: typeof failingAdapter1.fetch }).fetch = async (_ctx: AdapterContext) => {
      failingAdapter1.calls += 1;
      if (failingAdapter1.calls === 1) {
        return makePage([makeRawRecord(1), makeRawRecord(2)], 'c1', false);
      }
      throw new Error('Network error');
    };
    const opts1 = makeOpts();
    opts1.repository = repository;
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch1 = new IngestionOrchestrator(opts1);
    const r1 = await orch1.runProvider(provider, failingAdapter1, makeMeta());
    expect(r1.counts.recordsFetched).toBe(2);

    // Run 2 (retry): re-fetch from the checkpoint cursor 'c1'.
    const retryAdapter = new MockAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'c2', true),
    ]);
    const opts2 = makeOpts();
    opts2.repository = repository;
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch2 = new IngestionOrchestrator(opts2);
    const r2 = await orch2.runProvider(provider, retryAdapter, makeMeta());

    expect(r2.counts.recordsFetched).toBe(2);
    const cp = await repository.getCheckpoint(`ingestion:${provider.id}`);
    expect(cp!.recordsProcessed).toBe(4);

    // Store should still have only 2 unique jobs (idempotent).
    const count = await repository.countJobs();
    expect(count).toBe(2);
  });
});

describe('mission15 orchestrator — permission enforcement at boundary', () => {
  it('blocks commercial ingestion without commercial_use permission', async () => {
    const provider = makeProvider({
      permissions: makeProfileWith({ commercial_use: { status: 'PROHIBITED', reason: 'not permitted' } }),
    });
    const adapter = new MockAdapter([
      makePage([makeRawRecord(1)], 'c1', true),
    ]);
    const opts = makeOpts();
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);
    const result = await orchestrator.runProvider(provider, adapter, makeMeta());
    expect(result.blocked).toBe(true);
    expect(result.error).toContain('guardrail');
    expect(result.counts.fetched).toBe(0);
  });

  it('blocks ingestion when full_description_storage is UNKNOWN and capability is true', async () => {
    const provider = makeProvider({
      capabilities: {
        storage: {
          canStoreMetadata: true,
          canStoreFullDescription: true,
          canStoreOriginalSourceData: false,
          estimatedBytesPerRecord: null,
        },
        processing: {
          canSearch: false,
          canDeduplicate: false,
          canEnrichAi: false,
          canDeriveAnalytics: false,
          canDisplayUserFacing: false,
          canFacilitateApplication: false,
          canDeepLink: false,
        },
      },
      permissions: makeProfileWith({ full_description_storage: { status: 'UNKNOWN', reason: 'unknown' } }),
    });
    const adapter = new MockAdapter([
      makePage([makeRawRecord(1)], 'c1', true),
    ]);
    const opts = makeOpts();
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);
    const result = await orchestrator.runProvider(provider, adapter, makeMeta());
    expect(result.blocked).toBe(true);
    expect(result.error).toContain('guardrail');
  });

  it('permits ingestion when all required permissions are satisfied', async () => {
    const provider = makeProvider();
    const adapter = new MockAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'c1', true),
    ]);
    const opts = makeOpts();
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);
    const result = await orchestrator.runProvider(provider, adapter, makeMeta());
    expect(result.blocked).toBe(false);
    expect(result.counts.fetched).toBe(2);
    expect(result.counts.completed).toBe(true);
    expect(result.completedAt).not.toBeNull();
  });
});

describe('mission15 orchestrator — completedAt timestamp', () => {
  it('sets completedAt on successful completion', async () => {
    const provider = makeProvider();
    const adapter = new MockAdapter([
      makePage([makeRawRecord(1)], 'c1', true),
    ]);
    const opts = makeOpts();
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);
    const result = await orchestrator.runProvider(provider, adapter, makeMeta());
    expect(result.completedAt).not.toBeNull();
    expect(result.completedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('does not set completedAt on blocked run', async () => {
    const provider = makeProvider({
      permissions: makeProfileWith({ automated_access: { status: 'PROHIBITED', reason: 'no' } }),
    });
    const adapter = new MockAdapter([
      makePage([makeRawRecord(1)], 'c1', true),
    ]);
    const opts = makeOpts();
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);
    const result = await orchestrator.runProvider(provider, adapter, makeMeta());
    expect(result.completedAt).toBeNull();
  });

  it('does not set completedAt on partial run', async () => {
    const failingAdapter = new MockAdapter([
      makePage([makeRawRecord(1)], 'c1', false),
    ]) as JobDataAdapter & { calls: number };
    (failingAdapter as unknown as { fetch: typeof failingAdapter.fetch }).fetch = async (_ctx: AdapterContext) => {
      failingAdapter.calls += 1;
      if (failingAdapter.calls === 1) {
        return makePage([makeRawRecord(1)], 'c1', false);
      }
      throw new Error('Network error');
    };
    const provider = makeProvider();
    const opts = makeOpts();
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orchestrator = new IngestionOrchestrator(opts);
    const result = await orchestrator.runProvider(provider, failingAdapter, makeMeta());
    expect(result.partial).toBe(true);
    expect(result.completedAt).toBeNull();
  });
});
