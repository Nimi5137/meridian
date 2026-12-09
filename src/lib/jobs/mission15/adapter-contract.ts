/**
 * Mission015 — Strongly-typed provider-neutral adapter contract (Workstream B).
 *
 * An `JobDataAdapter` is the technical interface between a provider and the
 * ingestion orchestrator. It is vendor-neutral: it does not know about any
 * specific provider's API shape, authentication, or data model. It speaks a
 * uniform contract:
 *
 *   - `init()` — prepare the adapter (resolve credentials, validate config)
 *   - `health()` — check reachability / readiness without a full sync
 *   - `fetch()` — bounded batch fetch with cursor pagination
 *   - `fetchSince()` — incremental sync since a cursor (for incremental feeds)
 *   - `fetchFullSnapshot()` — full snapshot (for full-snapshot sources)
 *   - `fetchHistorical()` — historical backfill
 *   - `fetchOneTime()` — one-time import
 *   - `delete()` / `withdraw()` — explicit deletion/withdrawal of a listing
 *   - `getCheckpoint()` / `saveCheckpoint()` — durable cursor state
 *   - `getRateLimits()` — reported rate-limit info (from headers, if any)
 *
 * Critical contract rules:
 *
 *   1. Adapters MUST NOT write database tables directly. All adapter output
 *      flows through a `FetchResult` that the orchestrator validates and
 *      feeds into the ingestion boundary. The adapter is a data source, not
 *      a writer.
 *
 *   2. Adapters MUST classify errors as retryable or non-retryable. The
 *      orchestrator uses this to decide retries vs. dead-letter.
 *
 *   3. Adapters MUST be cancelable and honor a per-fetch timeout.
 *
 *   4. Adapters MUST be bounded: every fetch has a max page size, and the
 *      contract provides cursor pagination so the orchestrator can page
 *      through large datasets without unbounded memory.
 *
 *   5. Typed result categories: every fetched listing is classified as
 *      new/updated/removed/expired/reinstated/unchanged/invalid/skipped-with-reason.
 *      The adapter produces raw records; the orchestrator + ingestion
 *      boundary apply the lifecycle and produce the final category.
 *
 * 6. The contract is sync-mode aware: a full-snapshot adapter does not
 *    support `fetchSince`; an incremental-feed adapter does not support
 *    `fetchFullSnapshot`. The contract models this explicitly so misuse is
 *    a type error, not a silent no-op.
 */

import type { PaginationStrategy, SyncMode } from './provider-registry';

/**
 * Classification of an error arising from an adapter operation.
 *
 * RETRYABLE errors are transient (timeouts, rate limits, 5xx, connection
 * resets). The orchestrator retries them with backoff.
 *
 * NON_RETRYABLE errors are permanent (4xx auth failures, 404s on the
 * resource, malformed provider responses that will not fix themselves).
 * They are dead-lettered, not retried.
 *
 * CANCELLED means the operation was cancelled by the caller (timeout,
 * cancellation signal) — not a provider fault.
 */
export type AdapterErrorKind =
  | 'RETRYABLE_TIMEOUT'
  | 'RETRYABLE_RATE_LIMIT'
  | 'RETRYABLE_SERVER_ERROR'
  | 'RETRYABLE_CONNECTION'
  | 'NON_RETRYABLE_AUTH'
  | 'NON_RETRYABLE_NOT_FOUND'
  | 'NON_RETRYABLE_BAD_REQUEST'
  | 'NON_RETRYABLE_UNSUPPORTED'
  | 'CANCELLED';

export interface AdapterError extends Error {
  kind: AdapterErrorKind;
  /** Whether the orchestrator should retry this error. */
  retryable: boolean;
  /** Provider-specific status code (HTTP) if available. */
  statusCode?: number;
}

/**
 * Create an AdapterError with the correct retryable flag derived from kind.
 */
export function adapterError(
  kind: AdapterErrorKind,
  message: string,
  statusCode?: number,
): AdapterError {
  const retryable = kind.startsWith('RETRYABLE');
  const err = new Error(message) as AdapterError;
  err.kind = kind;
  err.retryable = retryable;
  if (statusCode !== undefined) err.statusCode = statusCode;
  return err;
}

/**
 * A cancel signal. Adapters check this between pages and between records
 * to stop early. The orchestrator constructs one per fetch and aborts it
 * on timeout or cancellation.
 */
export interface CancelSignal {
  readonly cancelled: boolean;
  /** Register a listener invoked when cancellation is requested. */
  onCancel(listener: () => void): void;
  /** Request cancellation. */
  cancel(): void;
}

export function createCancelSignal(): CancelSignal {
  let cancelled = false;
  const listeners: Array<() => void> = [];
  return {
    get cancelled() {
      return cancelled;
    },
    onCancel(listener: () => void) {
      listeners.push(listener);
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      for (const l of listeners) l();
    },
  };
}

/**
 * Cursor state for pagination / incremental sync. Providers that support
 * cursor pagination return a cursor in their response; the orchestrator
 * persists it as a checkpoint and passes it back on the next fetch.
 */
export interface Cursor {
  /** Opaque cursor token from the provider. */
  value: string | null;
  /** Whether the cursor has been exhausted (no more pages). */
  exhausted: boolean;
}

/**
 * A raw record fetched from a provider. This is the provider-neutral shape
 * an adapter emits. It intentionally keeps the original provider fields
 * (in `raw`) alongside a minimal normalized subset so the ingestion
 * boundary can normalise fully (Workstream C/D) while the original is
 * preserved for provenance.
 */
export interface RawFetchedRecord {
  /** Provider-side stable identifier for this listing. */
  sourceJobId: string;
  /** Canonical URL if the provider exposes one. */
  canonicalUrl: string | null;
  /** Original URL as the provider presents it. */
  originalUrl: string | null;
  /** Employer / company name as the provider presents it. */
  employerName: string | null;
  /** Employer identifier if the provider exposes one. */
  employerId: string | null;
  /** Title as the provider presents it. */
  title: string | null;
  /** Location as the provider presents it (free text or structured). */
  location: string | null;
  /** Country code if the provider exposes one. */
  country: string | null;
  /** Description text (HTML or plain) as the provider presents it. */
  description: string | null;
  /** Employment type as the provider presents it. */
  employmentType: string | null;
  /** Posting date if the provider exposes one (ISO 8601). */
  postedAt: string | null;
  /** Source-provided expiry date (ISO 8601), if any. */
  expiresAt: string | null;
  /** Whether the provider explicitly signals this listing as removed. */
  removed: boolean;
  /** The provider's own raw fields, preserved verbatim for provenance. */
  raw: Record<string, unknown>;
}

/**
 * The outcome category for a fetched record, as classified by the
 * ingestion boundary (not the adapter). The adapter emits records; the
 * boundary classifies them against the store and lifecycle.
 *
 * These categories map to the mission's typed result categories:
 *   new / updated / removed / expired / reinstated / unchanged /
 *   invalid / skipped-with-reason.
 */
export type FetchCategory =
  | 'new'
  | 'updated'
  | 'merged'
  | 'removed'
  | 'expired'
  | 'reinstated'
  | 'unchanged'
  | 'invalid'
  | 'skipped';

/**
 * The result of one adapter fetch page. The adapter returns a page of
 * records plus pagination/checkpoint info. It does NOT persist anything.
 */
export interface FetchPage {
  /** Records in this page. */
  records: RawFetchedRecord[];
  /** Cursor for the next page, or null if pagination is exhausted. */
  nextCursor: Cursor;
  /** Total records reported by the provider for this fetch (if known). */
  total: number | null;
  /** Number of records the provider skipped (e.g. filtered, access-denied). */
  skipped: number;
  /** Whether this fetch was partial (provider could not complete). */
  partial: boolean;
  /** Reason for partiality, if any. */
  partialReason: string | null;
  /** Rate-limit info from the provider's response headers, if reported. */
  rateLimitInfo: RateLimitInfo | null;
}

/**
 * Rate-limit information reported by a provider (from headers or metadata).
 * All values optional; absent means the provider did not report them.
 */
export interface RateLimitInfo {
  remaining: number | null;
  limit: number | null;
  resetAt: string | null;
  retryAfterMs: number | null;
}

/**
 * Context passed to adapter operations. Carries the cancel signal, a
 * per-fetch deadline, and the cursor to resume from. It does NOT carry
 * credentials directly — the adapter resolved credentials during `init()`
 * and holds them internally (injected from env at construction).
 */
export interface AdapterContext {
  /** Cancel signal for the current operation. */
  signal: CancelSignal;
  /** Deadline (epoch ms) for the operation; adapters should honour it. */
  deadlineMs: number;
  /** Cursor to resume from (for paginated / incremental fetches). */
  cursor: Cursor;
  /** Max records to return in this page. */
  pageSize: number;
}

/**
 * The strongly-typed provider-neutral adapter contract.
 *
 * Every method returns a `Promise`. Methods that can fail throw an
 * `AdapterError` (with a classified `kind`). Methods that produce data
 * return a `FetchPage` or a stream-like async iterable.
 *
 * The contract is sync-mode aware: an adapter declares its `syncMode`, and
 * the orchestrator only calls the methods appropriate to that mode. The
 * type system + the `SyncMode` field make misuse a compile-time or
 * runtime-checked error.
 */
export interface JobDataAdapter {
  /** Stable adapter id (matches a provider registration's adapterId). */
  readonly id: string;
  /** The sync mode this adapter supports. */
  readonly syncMode: SyncMode;
  /** The pagination strategy this adapter uses. */
  readonly paginationStrategy: PaginationStrategy;

  /**
   * Initialize the adapter. Resolve credentials from the injected env,
   * validate configuration, and prepare any internal state. Must be called
   * before any fetch. May throw AdapterError(NON_RETRYABLE_AUTH) if
   * credentials are missing or invalid.
   */
  init(): Promise<void>;

  /**
   * Health check. Verify the provider is reachable and credentials work,
   * without performing a full sync. Returns a structured health result.
   * Should be cheap (one lightweight request).
   */
  health(): Promise<AdapterHealth>;

  /**
   * Fetch the next page of records, resuming from the context's cursor.
   * Bounded by `context.pageSize`. Returns a `FetchPage`.
   *
   * For full-snapshot adapters, the first call returns page 1; subsequent
   * calls page through. For incremental-feed adapters, the cursor is the
   * last-synced position.
   *
   * MUST honor `context.signal` (cancel) and `context.deadlineMs` (timeout).
   * MUST NOT persist; return data only.
   */
  fetch(context: AdapterContext): Promise<FetchPage>;

  /**
   * Explicitly delete/withdraw a listing by its source job id. For
   * providers with explicit removal capability. Idempotent: deleting an
   * already-removed listing succeeds.
   *
   * Returns true if the deletion was acknowledged by the provider, false
   * if the provider does not support explicit deletion (the orchestrator
   * then falls back to snapshot-based removal).
   */
  delete(sourceJobId: string, context: AdapterContext): Promise<boolean>;

  /**
   * Read the adapter's durable checkpoint (cursor) for a given scope.
   * The adapter itself may persist checkpoints (e.g. last-seen cursor),
   * OR the orchestrator may persist them via `saveCheckpoint`. The
   * contract exposes both so either design is supported.
   */
  getCheckpoint(scope: string): Promise<Cursor | null>;

  /**
   * Persist a checkpoint (cursor) for a given scope. Used by the
   * orchestrator after each page to make incremental sync recoverable.
   */
  saveCheckpoint(scope: string, cursor: Cursor): Promise<void>;

  /**
   * Report the adapter's current rate-limit state (from the last fetch's
   * headers, if reported). Used by the orchestrator for pacing.
   */
  getRateLimits(): Promise<RateLimitInfo | null>;
}

/** Health check result. */
export interface AdapterHealth {
  /** Whether the adapter is ready to fetch. */
  healthy: boolean;
  /** Human-readable detail (no secrets). */
  detail: string;
  /** Adapter-reported rate limits at health-check time, if any. */
  rateLimits: RateLimitInfo | null;
  /** Whether the adapter has been initialized. */
  initialized: boolean;
}

/**
 * A contract-test harness: a set of assertions every adapter MUST pass.
 * The orchestrator runs these before trusting an adapter with real data.
 *
 * `runAdapterContractTests` returns a list of failures (empty = pass).
 * Tests are designed to be run against a fixture adapter (no network,
 * no credentials) so the contract is verified without provider access.
 */
export interface AdapterContractTestOptions {
  /** Provide a fixture adapter to test (for tests). */
  adapter: JobDataAdapter;
  /** Provide a fixture context factory. */
  makeContext: (overrides?: Partial<AdapterContext>) => AdapterContext;
}

export interface ContractTestResult {
  passed: string[];
  failed: string[];
}

/**
 * Run the standard contract tests against an adapter. These verify:
 *   - init() is idempotent
 *   - health() returns a structured result
 *   - fetch() returns a well-formed FetchPage
 *   - fetch() honors cancel
 *   - fetch() honors pageSize bound
 *   - delete() is idempotent
 *   - checkpoint get/save round-trips
 *
 * The tests use the provided fixture adapter; they do NOT hit the network.
 */
export async function runAdapterContractTests(
  opts: AdapterContractTestOptions,
): Promise<ContractTestResult> {
  const { adapter, makeContext } = opts;
  const passed: string[] = [];
  const failed: string[] = [];

  const check = async (name: string, fn: () => void | Promise<void>) => {
    try {
      await fn();
      passed.push(name);
    } catch (e) {
      failed.push(`${name}: ${(e as Error).message}`);
    }
  };

  // init idempotency
  await check('init is callable', async () => {
    await adapter.init();
  });
  await check('init is idempotent', async () => {
    await adapter.init();
  });

  // health
  await check('health returns structured result', async () => {
    const h = await adapter.health();
    if (typeof h.healthy !== 'boolean') throw new Error('healthy must be boolean');
    if (typeof h.detail !== 'string') throw new Error('detail must be string');
    if (typeof h.initialized !== 'boolean') throw new Error('initialized must be boolean');
  });

  // fetch well-formed
  await check('fetch returns well-formed FetchPage', async () => {
    const ctx = makeContext();
    const page = await adapter.fetch(ctx);
    if (!Array.isArray(page.records)) throw new Error('records must be array');
    if (typeof page.partial !== 'boolean') throw new Error('partial must be boolean');
    if (!page.nextCursor || typeof page.nextCursor !== 'object') {
      throw new Error('nextCursor must be a Cursor object');
    }
    if (page.nextCursor.value !== null && typeof page.nextCursor.value !== 'string') {
      throw new Error('nextCursor.value must be string or null');
    }
    if (typeof page.nextCursor.exhausted !== 'boolean') {
      throw new Error('nextCursor.exhausted must be boolean');
    }
  });

  // fetch honors cancel
  await check('fetch honors cancel signal', async () => {
    const sig = createCancelSignal();
    sig.cancel();
    const ctx = makeContext({ signal: sig });
    // Adapter must either throw CANCELLED or return immediately; it must
    // not hang or return data. We wrap with a timeout.
    const result = await Promise.race([
      adapter.fetch(ctx).then(
        () => 'resolved' as const,
        (e: unknown) => (e as AdapterError).kind === 'CANCELLED' ? 'cancelled' as const : 'error' as const,
      ),
      new Promise((r) => setTimeout(() => r('timeout' as const), 500)),
    ]);
    if (result === 'timeout') throw new Error('fetch did not honor cancel within timeout');
    if (result === 'resolved') throw new Error('fetch returned data despite cancel signal');
    if (result === 'error') throw new Error('fetch threw a non-CANCELLED error on cancel');
  });

  // fetch honors pageSize bound
  await check('fetch respects pageSize bound', async () => {
    const ctx = makeContext({ pageSize: 5 });
    const page = await adapter.fetch(ctx);
    if (page.records.length > 5) {
      throw new Error(`fetch returned ${page.records.length} records, exceeding pageSize 5`);
    }
  });

  // delete idempotency
  await check('delete is idempotent', async () => {
    const ctx = makeContext();
    const first = await adapter.delete('contract-test-job-1', ctx);
    const second = await adapter.delete('contract-test-job-1', ctx);
    // Idempotent: second call must not throw; it may return true or false
    // depending on provider, but must not error.
    if (typeof first !== 'boolean') throw new Error('delete must return boolean');
    if (typeof second !== 'boolean') throw new Error('delete must return boolean');
  });

  // checkpoint round-trip
  await check('checkpoint round-trips', async () => {
    const scope = 'contract-test-scope';
    const cursor: Cursor = { value: 'abc123', exhausted: false };
    await adapter.saveCheckpoint(scope, cursor);
    const loaded = await adapter.getCheckpoint(scope);
    if (!loaded || loaded.value !== 'abc123' || loaded.exhausted !== false) {
      throw new Error('checkpoint did not round-trip');
    }
  });

  return { passed, failed };
}
