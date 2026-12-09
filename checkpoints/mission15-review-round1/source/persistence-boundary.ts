/**
 * Mission015 — Persistence boundary (Workstream G, persistence half).
 *
 * This module defines the `JobRepository` interface that the ingestion
 * orchestrator uses to persist canonical job records, lifecycle state,
 * provenance, checkpoints, and dead-letter entries. It is the SINGLE
 * persistence boundary: adapters never write; all persistence flows
 * through this interface.
 *
 * ── Production persistence status ──────────────────────────────────────────
 *
 * The existing Supabase schema (the 40 live migrations) provides:
 *   - `jobs` (id, source, source_id, title, company, location,
 *     description, listing_url, published_at, discovered_at,
 *     last_verified_at, active) — the Mission007-era curated table.
 *   - `ingestion_tasks`, `ingestion_records`, `source_ingestion_events`
 *     (Mission012 durable-queue / ingestion tables).
 *
 * The Mission015 canonical model (CanonicalJobRecord, lifecycle statuses
 * DISCOVERED/ACTIVE/UPDATED/UNCHANGED/EXPIRED/REMOVED/REINSTATED/
 * REJECTED_INVALID, multi-source provenance with withdrawal, checkpoints,
 * dead-letter) requires schema capabilities that the EXISTING 40-migration
 * schema does NOT provide:
 *   - a `lifecycle_status` column with the Mission015 vocabulary,
 *   - a `provenance` table with per-source withdrawal flags,
 *   - a `checkpoints` table for durable cursor state,
 *   - a `dead_letter` table for quarantined events.
 *
 * The proposed Mission012 migration
 * (`docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`)
 * defines SOME of these, but it is NOT APPLIED (it lives outside
 * `supabase/migrations/`, and the 40-vs-50 migration discrepancy is
 * unresolved). Per the mission constraints:
 *
 *   - We do NOT create or apply a new migration.
 *   - We do NOT modify the hosted or local database schema.
 *
 * Therefore: **production persistence is BLOCKED pending DB governance.**
 * This module defines the repository interface and provides an ISOLATED
 * LOCAL TEST IMPLEMENTATION (`InMemoryJobRepository`) for unit and
 * integration testing. The `InMemoryJobRepository` is explicitly NOT a
 * production fallback — it is a test double with a documented, bounded
 * capacity. Production deployment requires a governed migration that
 * adds the missing schema capabilities, followed by a Supabase-backed
 * implementation of this interface.
 *
 * The interface is designed so a Supabase-backed implementation can be
 * added later without changing the orchestrator or adapters.
 */

import type { CanonicalJobRecord, JobLifecycleStatus, LifecycleTransition } from './job-model';

/**
 * A durable checkpoint: the cursor state for a provider's incremental
 * sync, persisted so a crash mid-sync can resume from the last completed
 * page.
 */
export interface CheckpointRecord {
  scope: string;
  cursorValue: string | null;
  cursorExhausted: boolean;
  /** Records processed up to this checkpoint. */
  recordsProcessed: number;
  /** ISO timestamp of the last update. */
  updatedAt: string;
}

/**
 * A dead-letter entry: an event or record that could not be processed
 * (invalid transition, malformed record, non-retryable adapter error).
 * Quarantined for later review; never silently dropped.
 */
export interface DeadLetterEntry {
  id: string;
  /** The provider/source this entry relates to. */
  sourceId: string;
  /** The kind of item that was dead-lettered. */
  kind: 'invalid_record' | 'invalid_transition' | 'non_retryable_error' | 'quarantined_event';
  /** A JSON-serializable payload (the record or event that failed). */
  payload: unknown;
  /** Human-readable reason. */
  reason: string;
  /** ISO timestamp. */
  createdAt: string;
  /** Whether this entry has been reviewed/resolved. */
  resolved: boolean;
}

/**
 * The persistence boundary interface. The orchestrator depends on this
 * abstraction, not on a concrete store. Implementations:
 *   - `InMemoryJobRepository` (test/benchmark only — see module header)
 *   - A future `SupabaseJobRepository` (requires governed migration)
 */
export interface JobRepository {
  /**
   * Persist (upsert) a canonical job record. Returns the persisted
   * record with its assigned internal_id.
   */
  upsertJob(record: CanonicalJobRecord): Promise<CanonicalJobRecord>;

  /** Fetch a job by its dedupe_key. */
  getByDedupeKey(dedupeKey: string): Promise<CanonicalJobRecord | null>;

  /** Fetch a job by its internal_id. */
  getByInternalId(internalId: string): Promise<CanonicalJobRecord | null>;

  /**
   * Append a lifecycle transition to a job's history. Idempotent:
   * re-appending the same transition (same from/to/at/reason) is a
   * no-op. Returns the updated record.
   */
  appendTransition(internalId: string, transition: LifecycleTransition): Promise<CanonicalJobRecord | null>;

  /**
   * Upsert a checkpoint for a scope. Used after each page of an
   * incremental sync to make the sync recoverable.
   */
  saveCheckpoint(checkpoint: CheckpointRecord): Promise<void>;

  /** Read a checkpoint for a scope. */
  getCheckpoint(scope: string): Promise<CheckpointRecord | null>;

  /** Add an entry to the dead-letter queue. */
  addDeadLetter(entry: DeadLetterEntry): Promise<void>;

  /** List dead-letter entries (optionally filtered by source and resolved state). */
  listDeadLetters(filter?: { sourceId?: string; resolved?: boolean }): Promise<DeadLetterEntry[]>;

  /** Mark a dead-letter entry as resolved. */
  resolveDeadLetter(id: string): Promise<void>;

  /**
   * Count jobs by lifecycle status. Used for metrics. Returns a
   * status→count map.
   */
  countByStatus(): Promise<Record<JobLifecycleStatus, number>>;

  /** Total number of persisted jobs. */
  countJobs(): Promise<number>;
}

/**
 * In-memory repository for tests and benchmarks. Deterministic; bounded
 * by `maxJobs` so it is not misrepresented as unbounded.
 *
 * **NOT a production store.** Production persistence requires a governed
 * migration and a Supabase-backed implementation of `JobRepository`.
 */
export class InMemoryJobRepository implements JobRepository {
  private jobs = new Map<string, CanonicalJobRecord>(); // by internal_id
  private byDedupeKey = new Map<string, string>(); // dedupe_key → internal_id
  private checkpoints = new Map<string, CheckpointRecord>();
  private deadLetters: DeadLetterEntry[] = [];
  private counter = 0;
  private readonly maxJobs: number;

  constructor(maxJobs = 1_000_000) {
    this.maxJobs = maxJobs;
  }

  private nextId(): string {
    this.counter += 1;
    return `job-${this.counter}`;
  }

  async upsertJob(record: CanonicalJobRecord): Promise<CanonicalJobRecord> {
    if (record.internal_id) {
      // Update existing.
      const existing = this.jobs.get(record.internal_id);
      if (existing) {
        // Remove old dedupe_key mapping if changed.
        if (existing.dedupe_key !== record.dedupe_key) {
          this.byDedupeKey.delete(existing.dedupe_key);
        }
        this.jobs.set(record.internal_id, record);
        this.byDedupeKey.set(record.dedupe_key, record.internal_id);
        return record;
      }
    }
    if (this.jobs.size >= this.maxJobs) {
      throw new Error(`InMemoryJobRepository capacity exceeded (${this.maxJobs})`);
    }
    const id = this.nextId();
    const persisted: CanonicalJobRecord = { ...record, internal_id: id };
    this.jobs.set(id, persisted);
    this.byDedupeKey.set(persisted.dedupe_key, id);
    return persisted;
  }

  async getByDedupeKey(dedupeKey: string): Promise<CanonicalJobRecord | null> {
    const id = this.byDedupeKey.get(dedupeKey);
    if (!id) return null;
    return this.jobs.get(id) ?? null;
  }

  async getByInternalId(internalId: string): Promise<CanonicalJobRecord | null> {
    return this.jobs.get(internalId) ?? null;
  }

  async appendTransition(internalId: string, transition: LifecycleTransition): Promise<CanonicalJobRecord | null> {
    const record = this.jobs.get(internalId);
    if (!record) return null;
    // Idempotent: skip if the transition is already present.
    const exists = record.transitions.some(
      (t) => t.from === transition.from && t.to === transition.to && t.at === transition.at && t.reason === transition.reason,
    );
    if (!exists) {
      record.transitions.push(transition);
      record.status = transition.to;
      record.last_transition_at = transition.at;
    }
    return record;
  }

  async saveCheckpoint(checkpoint: CheckpointRecord): Promise<void> {
    this.checkpoints.set(checkpoint.scope, checkpoint);
  }

  async getCheckpoint(scope: string): Promise<CheckpointRecord | null> {
    return this.checkpoints.get(scope) ?? null;
  }

  async addDeadLetter(entry: DeadLetterEntry): Promise<void> {
    this.deadLetters.push(entry);
  }

  async listDeadLetters(filter?: { sourceId?: string; resolved?: boolean }): Promise<DeadLetterEntry[]> {
    return this.deadLetters.filter((e) => {
      if (filter?.sourceId && e.sourceId !== filter.sourceId) return false;
      if (filter?.resolved !== undefined && e.resolved !== filter.resolved) return false;
      return true;
    });
  }

  async resolveDeadLetter(id: string): Promise<void> {
    const entry = this.deadLetters.find((e) => e.id === id);
    if (entry) entry.resolved = true;
  }

  async countByStatus(): Promise<Record<JobLifecycleStatus, number>> {
    const statuses: JobLifecycleStatus[] = [
      'DISCOVERED', 'ACTIVE', 'UPDATED', 'UNCHANGED', 'EXPIRED', 'REMOVED', 'REINSTATED', 'REJECTED_INVALID',
    ];
    const counts = Object.fromEntries(statuses.map((s) => [s, 0])) as Record<JobLifecycleStatus, number>;
    for (const job of this.jobs.values()) {
      counts[job.status] += 1;
    }
    return counts;
  }

  async countJobs(): Promise<number> {
    return this.jobs.size;
  }

  /** All jobs (for tests/benchmarks/observability). */
  all(): CanonicalJobRecord[] {
    return [...this.jobs.values()];
  }
}
