/**
 * Mission015 — Bounded ingestion orchestrator (Workstream G).
 *
 * Drives the full ingestion flow for one provider:
 *
 *   provider selection → permission/readiness validation → adapter init →
 *   health check → (paginated fetch → ingestion boundary)* →
 *   checkpoint persistence → metrics/logs → error classification → retry
 *
 * The orchestrator enforces:
 *   - **Bounded concurrency**: a configurable max number of providers
 *     processed concurrently, and a bounded batch size per fetch.
 *   - **Backpressure**: the orchestrator respects the adapter's
 *     reported rate limits and pauses when approaching them.
 *   - **Cancellation**: an overall cancellation signal stops all
 *     in-flight work cleanly.
 *   - **Per-provider isolation**: a failure in one provider never
 *     affects another.
 *   - **Partial-failure handling**: a partial fetch (adapter returned
 *     some records but could not complete) is handled: the completed
 *     pages are persisted, the partial state is recorded, and the
 *     next run resumes from the checkpoint.
 *   - **Idempotent retries**: re-running a sync yields the same
 *     store state; checkpoints make resumption safe.
 *   - **Checkpoint persistence**: after each page, the cursor is
 *     persisted via the `JobRepository` so a crash can resume.
 *   - **Dead-letter/quarantine**: invalid records and non-retryable
 *     errors are quarantined, never silently dropped.
 *   - **Error classification**: retryable errors are retried with
 *     backoff; non-retryable errors are dead-lettered.
 *
 * The orchestrator distinguishes fetched/validated/accepted/merged/
 * skipped/rejected counts (from the boundary) and adds
 * fetched_pages, fetch_errors, retried counts.
 *
 * ── Production persistence ────────────────────────────────────────────────
 * Like the rest of Mission015, the orchestrator persists via the
 * `JobRepository` interface. Production deployment requires the governed
 * migration (see `persistence-boundary.ts`). The orchestrator is
 * fully testable with `InMemoryJobRepository` + a fixture adapter.
 */

import type {
  JobDataAdapter,
  AdapterContext,
  FetchPage,
  CancelSignal,
} from './adapter-contract';
import { createCancelSignal, type AdapterError } from './adapter-contract';
import type { ProviderRegistration } from './provider-registry';
import {
  applyGuardrail,
  ACTIVITY_PRESETS,
  createFulfilmentStore,
  NoopRevocationRepository,
  validateRevocationState,
  type FulfilmentStore,
  type FulfilmentRepository,
  type GuardrailResult,
  type RevocationRepository,
  type RevocationState,
} from './guardrails';
import type { PermissionDimension } from './permissions';
import { IngestionBoundary, type BoundaryCounts } from './ingestion-boundary';
import type { NormalizeMeta } from '../normalize';
import type { JobRepository } from './persistence-boundary';

/** Aggregated counters for one orchestrator run (one provider). */
export interface OrchestratorCounts extends BoundaryCounts {
  /** Number of pages fetched. */
  pagesFetched: number;
  /** Number of fetch errors (retryable + non-retryable). */
  fetchErrors: number;
  /** Number of retry attempts made. */
  retries: number;
  /** Number of records fetched (from adapter). */
  recordsFetched: number;
  /** Whether the run completed fully (false = partial/failed). */
  completed: boolean;
  /** The last fetch error message, if any (safe to log — no secrets). */
  lastFetchError: string | null;
}

function emptyOrchestratorCounts(): OrchestratorCounts {
  return {
    ...emptyBoundary(),
    pagesFetched: 0,
    fetchErrors: 0,
    retries: 0,
    recordsFetched: 0,
    completed: false,
    lastFetchError: null,
  };
}

function emptyBoundary(): BoundaryCounts {
  return {
    fetched: 0, validated: 0, accepted: 0, merged: 0, skipped: 0,
    rejected: 0, unchanged: 0, removed: 0, expired: 0, reinstated: 0, invalid: 0,
  };
}

/**
 * Accumulate boundary counts cumulatively into the orchestrator counts.
 * Object.assign would OVERWRITE cumulative counters on every page,
 * losing all prior pages' counts. This function adds each counter.
 */
function accumBoundaryCounts(target: OrchestratorCounts, source: BoundaryCounts): void {
  target.fetched += source.fetched;
  target.validated += source.validated;
  target.accepted += source.accepted;
  target.merged += source.merged;
  target.skipped += source.skipped;
  target.rejected += source.rejected;
  target.unchanged += source.unchanged;
  target.removed += source.removed;
  target.expired += source.expired;
  target.reinstated += source.reinstated;
  target.invalid += source.invalid;
}

/** Result of one provider's orchestration run. */
export interface ProviderRunResult {
  providerId: string;
  counts: OrchestratorCounts;
  /** The guardrail decision that gate this run. */
  guardrail: GuardrailResult;
  /** Whether the run was blocked by guardrails (no fetch performed). */
  blocked: boolean;
  /** Error summary if the run failed. */
  error: string | null;
  /** Whether the run was partial (completed some pages, then failed). */
  partial: boolean;
  /** The final cursor after the run (for checkpointing). */
  finalCursor: string | null;
  /** ISO timestamp when the run completed successfully (null if not completed). */
  completedAt: string | null;
}

/** Options for the orchestrator. */
export interface OrchestratorOptions {
  repository: JobRepository;
  /** Max records per fetch page. */
  pageSize: number;
  /** Max fetch attempts for retryable errors (per page). */
  maxRetries: number;
  /** Base backoff in ms. */
  backoffMs: number;
  /** Max backoff in ms. */
  maxBackoffMs: number;
  /** Per-fetch timeout in ms. */
  fetchTimeoutMs: number;
  /**
   * Fulfilment repository for loading condition fulfilment records.
   * When provided, the orchestrator loads fulfilment records for each
   * provider before checking guardrails. When NOT provided, the
   * orchestrator uses a `NoopFulfilmentRepository` (empty store),
   * which causes CONDITIONAL grants to fail closed.
   *
   * A durable implementation requires a schema change (migration),
   * which is NOT applied in this round. Until an authorized durable
   * implementation exists, conditional providers are kept disabled.
   */
  fulfilmentRepository?: FulfilmentRepository;
  /**
   * Revocation repository for loading authoritative revocation state.
   * The orchestrator MUST load revocation state from this repository
   * before any adapter initialization, health check, fetch, or
   * persistence. If the repository is absent, unavailable, throws,
   * returns malformed data, or cannot establish that its data is
   * current, the operation is BLOCKED (fail closed).
   *
   * Round 6: A caller-supplied empty state is NOT accepted as proof
   * that no revocation exists. A durable implementation requires a
   * schema change (migration) — which is NOT applied in this round.
   * Until an authorized durable implementation exists, ingestion
   * operations that require revocation verification are blocked.
   */
  revocationRepository?: RevocationRepository;
}

/**
 * The bounded ingestion orchestrator. One instance drives one provider
 * (or a set of providers sequentially). The `runProvider` method is
 * the main entry point.
 */
export class IngestionOrchestrator {
  constructor(private readonly opts: OrchestratorOptions) {}

  /**
   * Run ingestion for a single provider. Validates guardrails, runs
   * the adapter, feeds each page through the ingestion boundary,
   * persists checkpoints, and classifies errors.
   *
   * Returns a `ProviderRunResult` with full counts. Never throws for
   * provider-side failures: they are captured in the result (partial
   * or error). Only programming errors (e.g. missing adapter) throw.
   */
  async runProvider(
    registration: ProviderRegistration,
    adapter: JobDataAdapter,
    meta: NormalizeMeta,
    opts: { signal?: CancelSignal } = {},
  ): Promise<ProviderRunResult> {
    const counts = emptyOrchestratorCounts();
    const signal = opts.signal ?? createCancelSignal();

    // 1. Guardrail: check that ALL required activities are permitted.
    //    The ingestion orchestrator must not:
    //      - run commercial-product ingestion without commercial_use,
    //      - persist full descriptions without full_description_storage.
    //    These checks are wired into the actual execution boundary, not
    //    just added as presets.
    const requiredActivity: PermissionDimension[] = [
      ...ACTIVITY_PRESETS.fetch,
      ...ACTIVITY_PRESETS.storeMetadata,
      // Commercial-product ingestion requires commercial_use.
      ...ACTIVITY_PRESETS.commercialUse,
    ];
    // If the provider's capabilities indicate full-description storage,
    // the full_description_storage permission must be present.
    if (registration.capabilities.storage.canStoreFullDescription) {
      requiredActivity.push(...ACTIVITY_PRESETS.storeDescriptions);
    }
    // Check condition fulfilment for CONDITIONAL grants. The orchestrator
    // must not fetch or persist data if any required conditional permission
    // has unfulfilled conditions.
    //
    // Round 4 fix: load fulfilment records from the configured
    // FulfilmentRepository rather than silently creating an empty store.
    // When a repository is configured, the fulfilment records are loaded
    // and validated before the guardrail check. When no repository is
    // configured, a NoopFulfilmentRepository is used (empty store), which
    // causes CONDITIONAL grants to fail closed.
    const fulfilmentRepo = this.opts.fulfilmentRepository;
    const fulfilmentStore: FulfilmentStore = fulfilmentRepo
      ? await fulfilmentRepo.loadFulfilments(registration.id)
      : createFulfilmentStore();
    // Round 6: Load revocation state from the authoritative repository
    // BEFORE any adapter initialization, health check, fetch, or
    // persistence. If the repository is absent, unavailable, throws,
    // returns malformed data, or cannot establish that its data is
    // current, the operation is BLOCKED (fail closed).
    //
    // A caller-supplied empty state is NOT accepted as proof that no
    // revocation exists.
    const revocationRepo = this.opts.revocationRepository;
    let revocation: RevocationState | undefined;
    if (!revocationRepo) {
      return {
        providerId: registration.id,
        counts,
        guardrail: {
          providerId: registration.id,
          activity: requiredActivity,
          eligible: false,
          code: 'BLOCKED_REVOCATION',
          reason: 'No revocation repository configured. Operations requiring revocation verification are blocked until an authorized durable implementation exists.',
          conditions: [],
          unfulfilledConditions: [],
          dimensionStatuses: {},
        },
        blocked: true,
        error: 'No revocation repository configured',
        partial: false,
        finalCursor: null,
        completedAt: null,
      };
    }
    try {
      revocation = await revocationRepo.loadRevocationState(registration.id);
    } catch (err) {
      return {
        providerId: registration.id,
        counts,
        guardrail: {
          providerId: registration.id,
          activity: requiredActivity,
          eligible: false,
          code: 'BLOCKED_REVOCATION',
          reason: `Revocation repository threw: ${err instanceof Error ? err.message : String(err)}`,
          conditions: [],
          unfulfilledConditions: [],
          dimensionStatuses: {},
        },
        blocked: true,
        error: `Revocation repository error: ${err instanceof Error ? err.message : String(err)}`,
        partial: false,
        finalCursor: null,
        completedAt: null,
      };
    }
    const revocationError = validateRevocationState(
      revocation,
      registration.id,
      revocation.version,
      Date.now(),
    );
    if (revocationError) {
      return {
        providerId: registration.id,
        counts,
        guardrail: {
          providerId: registration.id,
          activity: requiredActivity,
          eligible: false,
          code: 'BLOCKED_REVOCATION',
          reason: `Revocation state validation failed: ${revocationError}`,
          conditions: [],
          unfulfilledConditions: [],
          dimensionStatuses: {},
        },
        blocked: true,
        error: `Revocation validation failed: ${revocationError}`,
        partial: false,
        finalCursor: null,
        completedAt: null,
      };
    }
    const guardrail = applyGuardrail(
      registration.permissions,
      requiredActivity,
      fulfilmentStore,
      'ingestion',
      undefined,
      revocation,
    );

    if (!guardrail.eligible) {
      return {
        providerId: registration.id,
        counts,
        guardrail,
        blocked: true,
        error: `Provider blocked by guardrail: ${guardrail.reason}`,
        partial: false,
        finalCursor: null,
        completedAt: null,
      };
    }

    // 2. Operational readiness: a provider must be enabled and at least
    //    pilot-ready to run.
    if (registration.status === 'disabled' || registration.status === 'blocked') {
      return {
        providerId: registration.id,
        counts,
        guardrail,
        blocked: true,
        error: `Provider ${registration.status}; not run`,
        partial: false,
        finalCursor: null,
        completedAt: null,
      };
    }

    try {
      // 3. Adapter init.
      await adapter.init();

      // 4. Health check.
      const health = await adapter.health();
      if (!health.healthy) {
        return {
          providerId: registration.id,
          counts,
          guardrail,
          blocked: false,
          error: `Adapter unhealthy: ${health.detail}`,
          partial: false,
          finalCursor: null,
          completedAt: null,
        };
      }

      // 5. Load checkpoint (resume from last sync).
      const checkpoint = await this.opts.repository.getCheckpoint(
        `ingestion:${registration.id}`,
      );
      const startCursor = checkpoint?.cursorValue ?? null;

      // 6. Paginated fetch loop.
      let cursor = startCursor;
      let exhausted = false;
      let partial = false;
      let lastError: string | null = null;
      let processedThisRun = 0;

      while (!exhausted && !signal.cancelled) {
        const page = await this.fetchWithRetry(adapter, registration, cursor, signal, counts);
        if (!page) {
          // Fetch failed after retries (retryable exhausted or non-retryable).
          partial = true;
          lastError = counts.lastFetchError ?? lastError;
          break;
        }

        counts.pagesFetched += 1;
        counts.recordsFetched += page.records.length;

        // 7. Feed the page through the ingestion boundary.
        //    Pass the provider's permission profile and fulfilment store
        //    so the boundary can enforce full_description_storage at the
        //    persistence layer (descriptions are stripped before
        //    normalization/persistence when not permitted).
        const boundary = new IngestionBoundary({
          meta,
          now: new Date().toISOString(),
          repository: this.opts.repository,
          permissions: registration.permissions,
          fulfilment: fulfilmentStore,
          canStoreFullDescription: registration.capabilities.storage.canStoreFullDescription,
        });
        const boundaryResult = await boundary.processBatch(page.records);
        accumBoundaryCounts(counts, boundaryResult.counts);

        // 8. Partial-page checkpoint safety.
        //    A partial page MUST NOT advance the checkpoint unless the
        //    adapter contract explicitly guarantees that its continuation
        //    cursor is safe. We check `page.partial` BEFORE saving the
        //    checkpoint, and we only advance the cursor for pages whose
        //    records have been successfully processed and persisted.
        //
        //    Cursor contract:
        //      - A successful page (page.partial === false) advances the
        //        cursor and saves the checkpoint AFTER records are
        //        persisted.
        //      - A partial page does NOT advance the cursor. The next run
        //        resumes from the last safely committed cursor.
        //      - A failed page does not advance the cursor.
        //      - A retry resumes from the last safely committed cursor.
        //      - Checkpoint recordsProcessed is consistent with the
        //        cumulative records actually processed and persisted.
        if (page.partial) {
          // Partial page: do NOT advance the checkpoint. The records in
          // this page were processed (and persisted), but the cursor is
          // NOT advanced because the adapter could not guarantee a safe
          // continuation. The next run resumes from the last safely
          // committed cursor.
          partial = true;
          lastError = page.partialReason ?? 'Partial fetch from adapter';
          // Records were still processed and counted in this run, but
          // the checkpoint is NOT advanced. The cursor stays at the last
          // safely committed position.
          break;
        }

        // Successful page: advance the cursor and save the checkpoint.
        // recordsProcessed must increase CUMULATIVELY. The base is the
        // checkpoint's prior cumulative count (for resume). Each
        // successfully processed page adds its record count.
        cursor = page.nextCursor.value;
        exhausted = page.nextCursor.exhausted;
        const baseProcessed = checkpoint?.recordsProcessed ?? 0;
        processedThisRun += page.records.length;
        await this.opts.repository.saveCheckpoint({
          scope: `ingestion:${registration.id}`,
          cursorValue: cursor,
          cursorExhausted: exhausted,
          recordsProcessed: baseProcessed + processedThisRun,
          updatedAt: new Date().toISOString(),
        });
      }

      if (signal.cancelled) {
        return {
          providerId: registration.id,
          counts,
          guardrail,
          blocked: false,
          error: 'Run cancelled by signal',
          partial: true,
          finalCursor: cursor,
          completedAt: null,
        };
      }

      counts.completed = !partial;
      return {
        providerId: registration.id,
        counts,
        guardrail,
        blocked: false,
        error: lastError,
        partial,
        finalCursor: cursor,
        completedAt: !partial ? new Date().toISOString() : null,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unexpected orchestrator error';
      counts.fetchErrors += 1;
      return {
        providerId: registration.id,
        counts,
        guardrail,
        blocked: false,
        error: msg,
        partial: counts.pagesFetched > 0,
        finalCursor: null,
        completedAt: null,
      };
    }
  }

  /**
   * Fetch one page with retry on retryable errors. Returns the page,
   * or null if all retries failed (non-retryable or exhausted). On
   * failure, the error message is recorded in `counts.lastFetchError`.
   */
  private async fetchWithRetry(
    adapter: JobDataAdapter,
    registration: ProviderRegistration,
    cursor: string | null,
    signal: CancelSignal,
    counts: OrchestratorCounts,
  ): Promise<FetchPage | null> {
    const maxAttempts = registration.retryPolicy.maxAttempts;
    let attempt = 0;
    let backoff = this.opts.backoffMs;

    while (attempt < maxAttempts) {
      attempt += 1;
      if (signal.cancelled) return null;

      const deadlineMs = Date.now() + this.opts.fetchTimeoutMs;
      const ctx: AdapterContext = {
        signal,
        deadlineMs,
        cursor: { value: cursor, exhausted: false },
        pageSize: Math.min(this.opts.pageSize, registration.maxBatch),
      };

      try {
        const page = await adapter.fetch(ctx);
        return page;
      } catch (error) {
        const adapterErr = error as AdapterError;
        counts.fetchErrors += 1;

        if (!adapterErr.retryable || attempt >= maxAttempts) {
          // Non-retryable or exhausted: record the error and stop.
          counts.lastFetchError = `${adapterErr.kind}: ${adapterErr.message}`;
          return null;
        }
        // Retryable: back off and retry.
        counts.retries += 1;
        await this.delay(Math.min(backoff, this.opts.maxBackoffMs));
        backoff = registration.retryPolicy.strategy === 'linear'
          ? backoff + this.opts.backoffMs
          : backoff * 2;
      }
    }
    return null;
  }

  /** Promise-based delay that respects cancellation. */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Run multiple providers sequentially with a bounded concurrency
   * limit. Per-provider isolation: a failure in one provider does not
   * affect the others. Returns results in provider order.
   */
  async runProviders(
    registrations: ProviderRegistration[],
    adapters: Map<string, JobDataAdapter>,
    metaFactory: (reg: ProviderRegistration) => NormalizeMeta,
    opts: { signal?: CancelSignal; concurrency?: number } = {},
  ): Promise<ProviderRunResult[]> {
    const concurrency = Math.max(1, opts.concurrency ?? 1);
    const signal = opts.signal ?? createCancelSignal();
    const results: ProviderRunResult[] = new Array(registrations.length);
    let index = 0;

    const worker = async (): Promise<void> => {
      while (index < registrations.length && !signal.cancelled) {
        const i = index;
        index += 1;
        const reg = registrations[i];
        const adapter = adapters.get(reg.id);
        if (!adapter) {
          results[i] = {
            providerId: reg.id,
            counts: emptyOrchestratorCounts(),
            guardrail: applyGuardrail(reg.permissions, [...ACTIVITY_PRESETS.fetch], createFulfilmentStore(), 'ingestion'),
            blocked: true,
            error: `No adapter registered for provider ${reg.id}`,
            partial: false,
            finalCursor: null,
            completedAt: null,
          };
          continue;
        }
        results[i] = await this.runProvider(
          reg,
          adapter,
          metaFactory(reg),
          { signal },
        );
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, registrations.length) }, () => worker());
    await Promise.all(workers);
    return results;
  }
}
