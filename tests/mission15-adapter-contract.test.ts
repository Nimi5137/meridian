import { describe, it, expect } from 'vitest';
import {
  runAdapterContractTests,
  adapterError,
  createCancelSignal,
  type AdapterContext,
  type JobDataAdapter,
} from '../src/lib/jobs/mission15/adapter-contract';
import { FixtureAdapter, makeRecord } from './mission15-fixture-adapter';

function makeContext(overrides: Partial<AdapterContext> = {}): AdapterContext {
  return {
    signal: createCancelSignal(),
    deadlineMs: Date.now() + 5000,
    cursor: { value: null, exhausted: false },
    pageSize: 10,
    ...overrides,
  };
}

describe('adapter-contract — error classification', () => {
  it('retryable errors have retryable=true', () => {
    for (const kind of ['RETRYABLE_TIMEOUT', 'RETRYABLE_RATE_LIMIT', 'RETRYABLE_SERVER_ERROR', 'RETRYABLE_CONNECTION'] as const) {
      const err = adapterError(kind, 'test');
      expect(err.retryable).toBe(true);
      expect(err.kind).toBe(kind);
    }
  });

  it('non-retryable errors have retryable=false', () => {
    for (const kind of ['NON_RETRYABLE_AUTH', 'NON_RETRYABLE_NOT_FOUND', 'NON_RETRYABLE_BAD_REQUEST', 'NON_RETRYABLE_UNSUPPORTED'] as const) {
      const err = adapterError(kind, 'test', 400);
      expect(err.retryable).toBe(false);
      expect(err.statusCode).toBe(400);
    }
  });

  it('CANCELLED is not retryable', () => {
    const err = adapterError('CANCELLED', 'cancelled');
    expect(err.retryable).toBe(false);
  });
});

describe('adapter-contract — cancel signal', () => {
  it('createCancelSignal starts uncancelled and cancels', () => {
    const sig = createCancelSignal();
    expect(sig.cancelled).toBe(false);
    const listener = vi.fn();
    sig.onCancel(listener);
    sig.cancel();
    expect(sig.cancelled).toBe(true);
    expect(listener).toHaveBeenCalledOnce();
  });

  it('cancel is idempotent', () => {
    const sig = createCancelSignal();
    sig.cancel();
    const listener = vi.fn();
    sig.onCancel(listener);
    sig.cancel();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('adapter-contract — contract tests', () => {
  it('a well-behaved fixture adapter passes all contract tests', async () => {
    const adapter = new FixtureAdapter({
      id: 'fixture',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      records: [makeRecord({ sourceJobId: 'j1' }), makeRecord({ sourceJobId: 'j2' })],
      pageSize: 10,
    });
    const result = await runAdapterContractTests({ adapter, makeContext });
    expect(result.failed).toEqual([]);
    expect(result.passed.length).toBeGreaterThan(0);
  });

  it('detects a fetch that ignores pageSize', async () => {
    // Build an adapter that returns more records than pageSize.
    const badAdapter: JobDataAdapter = {
      id: 'bad',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      async init() {},
      async health() {
        return { healthy: true, detail: 'ok', rateLimits: null, initialized: true };
      },
      async fetch(_ctx) {
        // Return 100 records regardless of pageSize.
        const records = Array.from({ length: 100 }, (_, i) => makeRecord({ sourceJobId: `j${i}` }));
        return {
          records,
          nextCursor: { value: null, exhausted: true },
          total: 100,
          skipped: 0,
          partial: false,
          partialReason: null,
          rateLimitInfo: null,
        };
      },
      async delete() { return true; },
      async getCheckpoint() { return null; },
      async saveCheckpoint() {},
      async getRateLimits() { return null; },
    };
    const result = await runAdapterContractTests({ adapter: badAdapter, makeContext });
    expect(result.failed.some((f) => f.includes('pageSize'))).toBe(true);
  });

  it('detects a fetch that ignores cancel', async () => {
    const stubbornAdapter: JobDataAdapter = {
      id: 'stubborn',
      syncMode: 'incremental_feed',
      paginationStrategy: 'cursor',
      async init() {},
      async health() {
        return { healthy: true, detail: 'ok', rateLimits: null, initialized: true };
      },
      async fetch(_ctx) {
        // Resolves quickly but IGNORES the cancel signal: returns data even
        // when cancelled. This violates the contract (must honor cancel).
        return {
          records: [makeRecord({ sourceJobId: 'j1' })],
          nextCursor: { value: null, exhausted: true },
          total: 1,
          skipped: 0,
          partial: false,
          partialReason: null,
          rateLimitInfo: null,
        };
      },
      async delete() { return true; },
      async getCheckpoint() { return null; },
      async saveCheckpoint() {},
      async getRateLimits() { return null; },
    };
    const result = await runAdapterContractTests({ adapter: stubbornAdapter, makeContext });
    expect(result.failed.some((f) => f.includes('cancel'))).toBe(true);
  });
});

// vi is provided by vitest globals; import if needed.
import { vi } from 'vitest';
