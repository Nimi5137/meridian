/**
 * Mission015 — Fixture adapter for contract tests and integration tests.
 *
 * A fully in-memory, deterministic `JobDataAdapter` implementation used to
 * test the adapter contract, the ingestion orchestrator, and the
 * ingestion boundary WITHOUT any network access or real credentials.
 *
 * The fixture serves a configurable in-memory dataset and simulates
 * pagination, checkpoints, health, deletion, and rate-limit reporting.
 * It can also simulate failures (retryable/non-retryable) for error-
 * classification tests.
 */

import {
  type JobDataAdapter,
  type AdapterContext,
  type FetchPage,
  type RawFetchedRecord,
  type AdapterHealth,
  type Cursor,
  type RateLimitInfo,
  adapterError,
  type AdapterError,
} from '../src/lib/jobs/mission15/adapter-contract';
import type { SyncMode, PaginationStrategy } from '../src/lib/jobs/mission15/provider-registry';

export interface FixtureAdapterConfig {
  id: string;
  syncMode: SyncMode;
  paginationStrategy: PaginationStrategy;
  /** The dataset the adapter serves. */
  records: RawFetchedRecord[];
  /** Page size for pagination (default 10). */
  pageSize?: number;
  /** Whether the adapter is healthy (default true). */
  healthy?: boolean;
  /** Simulate a fetch failure on the Nth call (1-indexed). */
  failOnCall?: number;
  /** The error kind to simulate on failure. */
  failureKind?: AdapterError['kind'];
  /** Simulate a partial fetch (return some records, then mark partial). */
  partialOnCall?: number;
}

export class FixtureAdapter implements JobDataAdapter {
  readonly id: string;
  readonly syncMode: SyncMode;
  readonly paginationStrategy: PaginationStrategy;
  private records: RawFetchedRecord[];
  private pageSize: number;
  private healthy: boolean;
  private failOnCall: number | undefined;
  private failureKind: AdapterError['kind'];
  private partialOnCall: number | undefined;
  private callCount = 0;
  private initialized = false;
  private checkpoints = new Map<string, Cursor>();
  private lastRateLimits: RateLimitInfo | null = null;

  constructor(config: FixtureAdapterConfig) {
    this.id = config.id;
    this.syncMode = config.syncMode;
    this.paginationStrategy = config.paginationStrategy;
    this.records = [...config.records];
    this.pageSize = config.pageSize ?? 10;
    this.healthy = config.healthy ?? true;
    this.failOnCall = config.failOnCall;
    this.failureKind = config.failureKind ?? 'RETRYABLE_SERVER_ERROR';
    this.partialOnCall = config.partialOnCall;
  }

  /** Replace the dataset (for tests that mutate state). */
  setRecords(records: RawFetchedRecord[]): void {
    this.records = [...records];
  }

  /** Add a record to the dataset. */
  addRecord(record: RawFetchedRecord): void {
    this.records.push(record);
  }

  async init(): Promise<void> {
    this.initialized = true;
  }

  async health(): Promise<AdapterHealth> {
    return {
      healthy: this.healthy,
      detail: this.healthy ? 'fixture healthy' : 'fixture unhealthy',
      rateLimits: this.lastRateLimits,
      initialized: this.initialized,
    };
  }

  async fetch(context: AdapterContext): Promise<FetchPage> {
    this.callCount += 1;

    // Simulate failure.
    if (this.failOnCall !== undefined && this.callCount === this.failOnCall) {
      throw adapterError(this.failureKind, `Simulated ${this.failureKind} on call ${this.callCount}`);
    }

    // Honour cancel.
    if (context.signal.cancelled) {
      throw adapterError('CANCELLED', 'Cancelled before fetch');
    }

    const size = Math.min(context.pageSize, this.pageSize);
    const startIdx = context.cursor.value !== null ? Number(context.cursor.value) : 0;
    const slice = this.records.slice(startIdx, startIdx + size);
    const nextIdx = startIdx + slice.length;
    const exhausted = nextIdx >= this.records.length;

    // Simulate partial fetch.
    let partial = false;
    let partialReason: string | null = null;
    if (this.partialOnCall !== undefined && this.callCount === this.partialOnCall) {
      partial = true;
      partialReason = 'Simulated partial fetch';
    }

    this.lastRateLimits = {
      remaining: 100,
      limit: 100,
      resetAt: null,
      retryAfterMs: null,
    };

    return {
      records: slice,
      nextCursor: {
        value: exhausted ? null : String(nextIdx),
        exhausted,
      },
      total: this.records.length,
      skipped: 0,
      partial,
      partialReason,
      rateLimitInfo: this.lastRateLimits,
    };
  }

  async delete(sourceJobId: string, _context: AdapterContext): Promise<boolean> {
    const idx = this.records.findIndex((r) => r.sourceJobId === sourceJobId);
    if (idx >= 0) {
      this.records.splice(idx, 1);
      return true;
    }
    // Idempotent: deleting a non-existent record succeeds (no error).
    return false;
  }

  async getCheckpoint(scope: string): Promise<Cursor | null> {
    return this.checkpoints.get(scope) ?? null;
  }

  async saveCheckpoint(scope: string, cursor: Cursor): Promise<void> {
    this.checkpoints.set(scope, cursor);
  }

  async getRateLimits(): Promise<RateLimitInfo | null> {
    return this.lastRateLimits;
  }
}

/** Helper to build a raw fetched record for tests. */
export function makeRecord(overrides: Partial<RawFetchedRecord> = {}): RawFetchedRecord {
  return {
    sourceJobId: 'job-1',
    canonicalUrl: 'https://example.com/job/1',
    originalUrl: 'https://example.com/job/1',
    employerName: 'Example Co',
    employerId: null,
    title: 'Senior Engineer',
    location: 'Berlin, DE',
    country: 'DE',
    description: 'Build pipelines and ship products.',
    employmentType: 'full_time',
    postedAt: '2026-11-21T00:00:00.000Z',
    expiresAt: null,
    removed: false,
    raw: {},
    ...overrides,
  };
}
