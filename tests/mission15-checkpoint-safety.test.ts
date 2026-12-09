/**
 * Mission015 Round 3 — Partial-page checkpoint safety.
 *
 * Tests that the ingestion orchestrator does NOT advance the checkpoint
 * for partial or failed pages, and that the cursor contract is correct:
 *
 *   1. Successful page advances checkpoint after records persisted.
 *   2. Partial page does NOT advance checkpoint.
 *   3. Failed page does NOT advance checkpoint.
 *   4. Retry resumes from last committed cursor.
 *   5. Checkpoint recordsProcessed consistent with recordsProcessed.
 *   6. Partial records are not lost (processed but cursor not advanced).
 *   7. Idempotency: re-processing a partial page does not double-count.
 */

import { describe, it, expect } from 'vitest';
import { IngestionOrchestrator } from '../src/lib/jobs/mission15/ingestion-orchestrator';
import { InMemoryJobRepository } from '../src/lib/jobs/mission15/persistence-boundary';
import { createProvider, type ProviderRegistration } from '../src/lib/jobs/mission15/provider-registry';
import { buildProfile, grant, ALL_PERMISSION_DIMENSIONS } from '../src/lib/jobs/mission15/permissions';
import { createRevocationState } from '../src/lib/jobs/mission15/guardrails';
import { installAuthoritativeRevocationForTest } from '../src/lib/jobs/mission15/revocation-bootstrap';
import type { JobDataAdapter, AdapterContext, FetchPage, AdapterHealth, Cursor } from '../src/lib/jobs/mission15/adapter-contract';
import type { RawFetchedRecord } from '../src/lib/jobs/mission15/adapter-contract';

function makeAllAllowedProfile() {
  return buildProfile('src-a', Object.fromEntries(
    ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'test-allow')]),
  ), '2026-11-22T00:00:00.000Z');
}

function makeRegistration(): ProviderRegistration {
  return createProvider({
    id: 'src-a',
    displayName: 'Src A',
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
    adapterId: 'a',
    permissions: Object.fromEntries(
      ALL_PERMISSION_DIMENSIONS.map((d) => [d, grant(d, 'ALLOWED', 'test-allow')]),
    ),
  });
}

/** A mock adapter that returns configurable pages. */
class MockCheckpointAdapter implements JobDataAdapter {
  readonly id = 'src-a';
  readonly syncMode = 'incremental_feed' as const;
  readonly paginationStrategy = 'cursor' as const;
  pages: FetchPage[] = [];
  calls = 0;
  private initCalled = false;

  constructor(pages: FetchPage[] = []) {
    this.pages = pages;
  }

  async init(): Promise<void> {
    this.initCalled = true;
  }

  async health(): Promise<AdapterHealth> {
    return { healthy: true, detail: 'ok', rateLimits: null, initialized: this.initCalled };
  }

  async fetch(_ctx: AdapterContext): Promise<FetchPage> {
    if (this.calls >= this.pages.length) {
      return {
        records: [],
        nextCursor: { value: null, exhausted: true },
        total: 0,
        skipped: 0,
        partial: false,
        partialReason: null,
        rateLimitInfo: null,
      };
    }
    const page = this.pages[this.calls];
    this.calls += 1;
    return page;
  }

  async delete(_sid: string, _ctx: AdapterContext): Promise<boolean> {
    return true;
  }

  async getCheckpoint(_scope: string): Promise<Cursor | null> {
    return null;
  }

  async saveCheckpoint(_scope: string, _cursor: Cursor): Promise<void> {}

  async getRateLimits(): Promise<null> {
    return null;
  }
}

function makeRawRecord(id: number): RawFetchedRecord {
  return {
    sourceJobId: `board:${id}`,
    canonicalUrl: `https://example.com/job/${id}`,
    originalUrl: `https://example.com/job/${id}`,
    employerName: 'Test Co',
    employerId: null,
    title: `Job ${id}`,
    location: 'Berlin',
    country: 'DE',
    description: `Description for job ${id}`,
    employmentType: 'full_time',
    postedAt: '2026-11-21T00:00:00.000Z',
    expiresAt: null,
    removed: false,
    raw: {},
  };
}

function makePage(records: RawFetchedRecord[], nextCursor: string, exhausted: boolean, partial: boolean = false, partialReason: string | null = null): FetchPage {
  return {
    records,
    nextCursor: { value: nextCursor, exhausted },
    total: records.length,
    skipped: 0,
    partial,
    partialReason,
    rateLimitInfo: null,
  };
}


function makeMeta(): import('../src/lib/jobs/normalize').NormalizeMeta {
  return {
    source: 'src-a',
    board: 'board-a',
    company: 'Test Co',
    now: '2026-11-22T00:00:00.000Z',
  };
}

function makeOrchestrator(adapter: MockCheckpointAdapter, repo?: InMemoryJobRepository) {
  const repository = repo ?? new InMemoryJobRepository();
  installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
  const orch = new IngestionOrchestrator({
    repository,
    pageSize: 100,
    maxRetries: 2,
    backoffMs: 1,
    maxBackoffMs: 10,
    fetchTimeoutMs: 5000,
  });
  return { orch, repository, adapter };
}

describe('R3 — checkpoint safety: successful page advances checkpoint', () => {
  it('successful page advances cursor and saves checkpoint', async () => {
    const adapter = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'cursor-1', true),
    ]);
    const { orch, repository } = makeOrchestrator(adapter);
    const result = await orch.runProvider(makeRegistration(), adapter, makeMeta());

    expect(result.blocked).toBe(false);
    expect(result.counts.completed).toBe(true);
    expect(result.finalCursor).toBe('cursor-1');

    const checkpoint = await repository.getCheckpoint('ingestion:src-a');
    expect(checkpoint).not.toBeNull();
    expect(checkpoint!.cursorValue).toBe('cursor-1');
    expect(checkpoint!.recordsProcessed).toBe(2);
  });
});

describe('R3 — checkpoint safety: partial page does NOT advance checkpoint', () => {
  it('partial page does not advance cursor or save checkpoint', async () => {
    const adapter = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'cursor-1', false, true, 'rate limited'),
    ]);
    const { orch, repository } = makeOrchestrator(adapter);
    const result = await orch.runProvider(makeRegistration(), adapter, makeMeta());

    expect(result.blocked).toBe(false);
    expect(result.partial).toBe(true);
    expect(result.error).toContain('rate limited');

    // Checkpoint should NOT be saved (cursor not advanced).
    const checkpoint = await repository.getCheckpoint('ingestion:src-a');
    expect(checkpoint).toBeNull();
  });

  it('partial page records are still processed and stored', async () => {
    const adapter = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'cursor-1', false, true, 'rate limited'),
    ]);
    const { orch, repository } = makeOrchestrator(adapter);
    const result = await orch.runProvider(makeRegistration(), adapter, makeMeta());

    // Records were processed.
    expect(result.counts.recordsFetched).toBe(2);
    expect(result.counts.accepted).toBe(2);

    // Records are in the store.
    const all = repository.all();
    expect(all.length).toBe(2);

    // But checkpoint was not advanced.
    const checkpoint = await repository.getCheckpoint('ingestion:src-a');
    expect(checkpoint).toBeNull();
  });
});

describe('R3 — checkpoint safety: failed page does NOT advance checkpoint', () => {
  it('fetch error does not advance cursor beyond last safe page', async () => {
    const adapter = new MockCheckpointAdapter([
      makePage([makeRawRecord(1)], 'cursor-1', false),
      // Second fetch will fail.
    ]);
    // Override fetch to throw on the second call.
    const originalFetch = adapter.fetch.bind(adapter);
    let callCount = 0;
    adapter.fetch = async (_ctx: AdapterContext) => {
      callCount += 1;
      if (callCount > 1) {
        throw new Error('Network error');
      }
      return originalFetch(_ctx);
    };

    const { orch, repository } = makeOrchestrator(adapter);
    const result = await orch.runProvider(makeRegistration(), adapter, makeMeta());

    expect(result.blocked).toBe(false);
    expect(result.partial).toBe(true);

    // Checkpoint should have the first page's cursor (successful page
    // before the failure).
    const checkpoint = await repository.getCheckpoint('ingestion:src-a');
    expect(checkpoint).not.toBeNull();
    expect(checkpoint!.cursorValue).toBe('cursor-1');
  });
});

describe('R3 — checkpoint safety: retry resumes from last committed cursor', () => {
  it('second run resumes from the last safe checkpoint cursor', async () => {
    const repo = new InMemoryJobRepository();

    // First run: one successful page, then partial.
    const adapter1 = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'cursor-1', false),
      makePage([makeRawRecord(3)], 'cursor-2', false, true, 'rate limited'),
    ]);
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch1 = new IngestionOrchestrator({
      repository: repo,
      pageSize: 100,
      maxRetries: 2,
      backoffMs: 1,
      maxBackoffMs: 10,
      fetchTimeoutMs: 5000,
    });
    const r1 = await orch1.runProvider(makeRegistration(), adapter1, makeMeta());
    expect(r1.partial).toBe(true);

    // Checkpoint should be at cursor-1 (not cursor-2).
    const cp1 = await repo.getCheckpoint('ingestion:src-a');
    expect(cp1).not.toBeNull();
    expect(cp1!.cursorValue).toBe('cursor-1');
    expect(cp1!.recordsProcessed).toBe(2);

    // Second run: should resume from cursor-1.
    const adapter2 = new MockCheckpointAdapter([
      makePage([makeRawRecord(4)], 'cursor-3', true),
    ]);
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch2 = new IngestionOrchestrator({
      repository: repo,
      pageSize: 100,
      maxRetries: 2,
      backoffMs: 1,
      maxBackoffMs: 10,
      fetchTimeoutMs: 5000,
    });
    const r2 = await orch2.runProvider(makeRegistration(), adapter2, makeMeta());
    expect(r2.counts.completed).toBe(true);

    // Final checkpoint should be cursor-3.
    const cp2 = await repo.getCheckpoint('ingestion:src-a');
    expect(cp2).not.toBeNull();
    expect(cp2!.cursorValue).toBe('cursor-3');
  });
});

describe('R3 — checkpoint safety: recordsProcessed consistency', () => {
  it('checkpoint recordsProcessed matches actual records processed', async () => {
    const adapter = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2), makeRawRecord(3)], 'cursor-1', false),
      makePage([makeRawRecord(4), makeRawRecord(5)], 'cursor-2', true),
    ]);
    const { orch, repository } = makeOrchestrator(adapter);
    const result = await orch.runProvider(makeRegistration(), adapter, makeMeta());

    expect(result.counts.completed).toBe(true);
    expect(result.counts.recordsFetched).toBe(5);

    const checkpoint = await repository.getCheckpoint('ingestion:src-a');
    expect(checkpoint).not.toBeNull();
    expect(checkpoint!.recordsProcessed).toBe(5);
  });
});

describe('R3 — checkpoint safety: partial records not lost', () => {
  it('records from a partial page are persisted even though cursor is not advanced', async () => {
    const adapter = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'cursor-1', false),
      makePage([makeRawRecord(3), makeRawRecord(4)], 'cursor-2', false, true, 'partial fetch'),
    ]);
    const { orch, repository } = makeOrchestrator(adapter);
    const result = await orch.runProvider(makeRegistration(), adapter, makeMeta());

    // All 4 records should be in the store.
    const all = repository.all();
    expect(all.length).toBe(4);

    // Checkpoint only reflects the first page.
    const checkpoint = await repository.getCheckpoint('ingestion:src-a');
    expect(checkpoint).not.toBeNull();
    expect(checkpoint!.recordsProcessed).toBe(2);
    expect(checkpoint!.cursorValue).toBe('cursor-1');
  });
});

describe('R3 — checkpoint safety: idempotency', () => {
  it('re-processing the same page does not double-count records', async () => {
    const repo = new InMemoryJobRepository();
    const adapter = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'cursor-1', false),
    ]);
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch = new IngestionOrchestrator({
      repository: repo,
      pageSize: 100,
      maxRetries: 2,
      backoffMs: 1,
      maxBackoffMs: 10,
      fetchTimeoutMs: 5000,
    });
    const r1 = await orch.runProvider(makeRegistration(), adapter, makeMeta());
    expect(r1.counts.accepted).toBe(2);

    // Reset adapter to replay the same page.
    const adapter2 = new MockCheckpointAdapter([
      makePage([makeRawRecord(1), makeRawRecord(2)], 'cursor-1', false),
    ]);
    installAuthoritativeRevocationForTest({ loadRevocationState: async (providerId: string) => createRevocationState(providerId) });
    const orch2 = new IngestionOrchestrator({
      repository: repo,
      pageSize: 100,
      maxRetries: 2,
      backoffMs: 1,
      maxBackoffMs: 10,
      fetchTimeoutMs: 5000,
    });
    const r2 = await orch2.runProvider(makeRegistration(), adapter2, makeMeta());
    // Records are unchanged (unchanged category, not new accepted).
    expect(r2.counts.accepted).toBe(0);
    expect(r2.counts.unchanged).toBe(2);

    // Total records in store is still 2.
    expect(repo.all().length).toBe(2);
  });
});
