/**
 * Mission015 — The validated ingestion boundary (Workstream G, core).
 *
 * This is the SINGLE boundary through which ALL adapter data flows. The
 * rules of the contract (Workstream B) require that adapters never write
 * directly; every record an adapter emits passes through this boundary,
 * which:
 *
 *   1. **Validates** the raw record (required fields, shape, adversarial
 *      safety).
 *   2. **Normalizes** it (Workstream D).
 *   3. **Classifies** it against the store (new/updated/removed/expired/
 *      reinstated/unchanged/invalid/skipped-with-reason).
 *   4. **Applies deduplication** (Workstream E) — layered, with
 *      provenance preservation.
 *   5. **Applies the lifecycle** (Workstream F) — validated transitions.
 *   6. **Persists** via the `JobRepository` (Workstream G persistence).
 *   7. **Quarantines** invalid records/events to the dead-letter queue.
 *
 * The boundary is the integration point between the adapter contract and
 * the persistence boundary. It is testable in isolation (with the
 * `InMemoryJobRepository`) and is the unit the orchestrator drives.
 *
 * Distinguish fetched/validated/accepted/merged/skipped/rejected counts:
 *   - fetched: records the adapter returned (raw count)
 *   - validated: records that passed validation
 *   - accepted: records that were persisted (created/updated/unchanged)
 *   - merged: records that merged into an existing canonical
 *   - skipped: records skipped with a reason (e.g. already withdrawn)
 *   - rejected: records that failed validation or lifecycle (quarantined)
 */

import {
  normalizeForMission15,
  normalizeDate,
} from './normalize-pipeline';
import type { NormalizeMeta, NormalizedListing, RawListing } from '../normalize';
import type { RawFetchedRecord, FetchCategory } from './adapter-contract';
import type { PermissionProfile, PermissionDimension } from './permissions';
import { isDimensionBlocked } from './guardrails';
import { areConditionsFulfilled, type FulfilmentStore } from './guardrails';
import {
  layeredDedupe,
  mergeWithAudit,
  isConfidentMerge,
  type MergeDecision,
} from './dedupe-layer';
import { canonicalKey } from '../dedupe';
import {
  evaluateLifecycleM15,
  type LifecycleEventM15,
} from './lifecycle-state';
import type {
  CanonicalJobRecord,
  JobLifecycleStatus,
  LifecycleTransition,
  JobProvenanceLink,
} from './job-model';
import {
  computeCompleteness,
  computeQualityScore,
  type FieldPresence,
} from './job-model';
import type { JobRepository, DeadLetterEntry } from './persistence-boundary';

/** A counter bundle for one boundary invocation. */
export interface BoundaryCounts {
  fetched: number;
  validated: number;
  accepted: number;
  merged: number;
  skipped: number;
  rejected: number;
  unchanged: number;
  removed: number;
  expired: number;
  reinstated: number;
  invalid: number;
}

function emptyCounts(): BoundaryCounts {
  return {
    fetched: 0,
    validated: 0,
    accepted: 0,
    merged: 0,
    skipped: 0,
    rejected: 0,
    unchanged: 0,
    removed: 0,
    expired: 0,
    reinstated: 0,
    invalid: 0,
  };
}

/** Result of processing a single raw fetched record. */
export interface BoundaryOutcome {
  category: FetchCategory;
  record: CanonicalJobRecord | null;
  reason: string;
  confidence: number;
  signals: string[];
}

/** Options for the ingestion boundary. */
export interface IngestionBoundaryOptions {
  meta: NormalizeMeta;
  now: string;
  repository: JobRepository;
  /** Whether to run deduplication (default true). */
  dedupeEnabled?: boolean;
  /**
   * The permission profile for the provider being ingested. Used to
   * enforce the `full_description_storage` dimension at the persistence
   * boundary: if the profile does not permit storing full descriptions
   * (PROHIBITED, UNKNOWN, or CONDITIONAL without fulfilled conditions),
   * descriptions are stripped BEFORE normalization and persistence.
   *
   * If omitted, the boundary fails closed: descriptions are stripped.
   */
  permissions?: PermissionProfile;
  /**
   * Condition fulfilment store, used to check CONDITIONAL
   * `full_description_storage` grants.
   */
  fulfilment?: FulfilmentStore;
  /**
   * The provider's actual storage capability for full descriptions.
   * When `false`, descriptions are stripped regardless of the legal
   * permission grant (ALLOWED legal permission must NOT override a
   * provider's inability to store).
   *
   * If omitted, the boundary fails closed: descriptions are stripped.
   */
  canStoreFullDescription?: boolean;
}

/**
 * Convert a `RawFetchedRecord` (adapter output) to a `RawListing`
 * (normalizer input). Maps the provider-neutral adapter shape to the
 * existing normalizer's input shape.
 */
export function toRawListing(raw: RawFetchedRecord, meta: NormalizeMeta): RawListing {
  void meta;
  // `normalizeListing` reads the employer from `meta.company` and the
  // country/city from the `location` object (not a top-level `country`
  // field). Build the location object so country/city are populated.
  const locationObj = raw.country
    ? { country: raw.country, city: raw.location ?? null }
    : { city: raw.location ?? null };
  return {
    // `id` is the key `normalizeListing` looks for to build the
    // source_job_id. Do NOT set `source_id` here — `normalizeListing`
    // reads the source from `meta.source`, and a `source_id` key in the
    // raw listing would be misinterpreted as the job identifier.
    id: raw.sourceJobId,
    url: raw.canonicalUrl ?? raw.originalUrl,
    title: raw.title,
    location: locationObj,
    description: raw.description,
    employmentType: raw.employmentType,
    posted_at: raw.postedAt,
    expires_at: raw.expiresAt,
    raw: raw.raw,
  } as RawListing;
}

/**
 * Validate a raw fetched record. Returns an error list (empty = valid).
 * Checks: required sourceJobId, non-empty title (or explicit absence),
 * adversarial text safety (no null bytes in critical fields).
 */
export function validateRawRecord(raw: RawFetchedRecord): string[] {
  const errors: string[] = [];
  if (!raw.sourceJobId || !raw.sourceJobId.trim()) {
    errors.push('sourceJobId is required');
  }
  // Title may be absent for some providers, but if present it must be
  // free of null bytes (adversarial).
  if (raw.title && /[\x00]/.test(raw.title)) {
    errors.push('title contains null bytes (adversarial)');
  }
  if (raw.description && /[\x00]/.test(raw.description)) {
    errors.push('description contains null bytes (adversarial)');
  }
  if (raw.sourceJobId && /[\x00]/.test(raw.sourceJobId)) {
    errors.push('sourceJobId contains null bytes (adversarial)');
  }
  return errors;
}

/**
 * Sanitize a raw fetched record by removing description text from EVERY
 * location where it could be persisted, leaked, or forwarded.
 *
 * This function is applied ONCE at the boundary entry point — before
 * validation, normalization, quarantine, dead-letter, or persistence.
 * It mutates the raw record object (and its nested `raw` payload) so
 * that no sanitized-copy-but-unsanitized-reference can later be
 * persisted.
 *
 * Round 5 fix: The sanitization is now RECURSIVE and CYCLE-SAFE. It
 * traverses arbitrary nested objects and arrays, stripping every
 * field whose key represents a description, including common variants:
 *   - description
 *   - job_description, jobDescription
 *   - description_html, descriptionHtml
 *   - full_description, fullDescription
 *   - responsibilities_description, requirements_description
 *   - any key whose lowercased form contains "description"
 *
 * Circular references are detected and skipped to avoid infinite
 * loops. The function MUTATES the input object — it does NOT return a
 * copy. This ensures the actual reference used downstream is
 * sanitized.
 */
export function sanitizeDescription(raw: RawFetchedRecord): void {
  // Strip top-level description.
  if (raw.description !== undefined) {
    raw.description = null;
  }

  // Strip description from the nested raw payload — recursively and
  // cycle-safe.
  if (raw.raw && typeof raw.raw === 'object' && raw.raw !== null) {
    sanitizeRecursive(raw.raw, new WeakSet());
  }
}

/**
 * Recursively sanitize an object or array, stripping every field whose
 * key represents a description. Cycle-safe via a WeakSet of visited
 * objects.
 *
 * Strips keys whose lowercased name contains "description", including:
 *   - description
 *   - job_description, jobDescription
 *   - description_html, descriptionHtml
 *   - full_description, fullDescription
 *   - responsibilities_description, requirements_description
 *   - any other variant containing "description"
 */
function sanitizeRecursive(obj: unknown, visited: WeakSet<object>): void {
  // Cycle guard: skip if we've already visited this object.
  if (obj === null || typeof obj !== 'object') return;
  if (visited.has(obj)) return;
  visited.add(obj);

  if (Array.isArray(obj)) {
    for (const item of obj) {
      sanitizeRecursive(item, visited);
    }
    return;
  }

  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    const lowerKey = key.toLowerCase();
    // Strip any key whose name contains "description".
    if (lowerKey.includes('description')) {
      record[key] = null;
      continue;
    }
    // Recurse into nested objects and arrays.
    const value = record[key];
    if (value !== null && typeof value === 'object') {
      sanitizeRecursive(value, visited);
    }
  }
}

/**
 * The ingestion boundary. Processes a batch of raw fetched records
 * through validate → normalize → classify → dedupe → lifecycle →
 * persist, with per-record isolation (one bad record never aborts the
 * batch) and full counting.
 */
export class IngestionBoundary {
  constructor(private readonly opts: IngestionBoundaryOptions) {}

  /**
   * Process a batch of raw fetched records. Returns per-record outcomes
   * and aggregate counts. Per-record failures are captured as rejected
   * and never abort the batch.
   */
  async processBatch(raws: RawFetchedRecord[]): Promise<{
    outcomes: BoundaryOutcome[];
    counts: BoundaryCounts;
  }> {
    const outcomes: BoundaryOutcome[] = [];
    const counts = emptyCounts();

    for (const raw of raws) {
      counts.fetched += 1;

      // 0. Save the original description BEFORE sanitization, so that
      //    `processOne` can restore it if the provider IS permitted to
      //    store descriptions. Sanitization strips the description from
      //    the raw record; if the provider cannot store descriptions,
      //    it stays stripped. If the provider CAN store, the original
      //    description is restored before normalization.
      const savedDescription = raw.description;
      sanitizeDescription(raw);

      // 1. Validate.
      const validationErrors = validateRawRecord(raw);
      if (validationErrors.length > 0) {
        counts.rejected += 1;
        counts.invalid += 1;
        await this.quarantine(raw, 'invalid_record', validationErrors.join('; '));
        outcomes.push({
          category: 'invalid',
          record: null,
          reason: `Validation failed: ${validationErrors.join('; ')}`,
          confidence: 0,
          signals: ['validation-failed'],
        });
        continue;
      }
      counts.validated += 1;

      try {
        const outcome = await this.processOne(raw, savedDescription);
        if (outcome.category === 'merged') counts.merged += 1;
        else if (outcome.category === 'unchanged') counts.unchanged += 1;
        else if (outcome.category === 'removed') counts.removed += 1;
        else if (outcome.category === 'expired') counts.expired += 1;
        else if (outcome.category === 'reinstated') counts.reinstated += 1;
        else if (outcome.category === 'skipped') counts.skipped += 1;
        else if (outcome.category === 'invalid') {
          counts.rejected += 1;
          counts.invalid += 1;
        } else {
          // new, updated → accepted
          counts.accepted += 1;
        }
        outcomes.push(outcome);
      } catch (error) {
        counts.rejected += 1;
        const msg = error instanceof Error ? error.message : 'Unexpected error';
        await this.quarantine(raw, 'invalid_record', msg);
        outcomes.push({
          category: 'invalid',
          record: null,
          reason: msg,
          confidence: 0,
          signals: ['processing-error'],
        });
      }
    }

    return { outcomes, counts };
  }

  /**
   * Determine whether the provider's `full_description_storage`
   * permission AND actual storage capability permit storing full job
   * descriptions.
   *
   * Returns true ONLY when ALL of the following are true:
   *   - The provider's actual storage capability flag is present AND
   *     explicitly `true` (missing or `false` = cannot store).
   *   - A permission profile is provided AND
   *   - The `full_description_storage` dimension is ALLOWED, or
   *   - The dimension is CONDITIONAL and ALL conditions have valid
   *     fulfilment records for the 'ingestion' activity.
   *
   * Fails closed:
   *   - Provider capability absent or `false` → strip (ALLOWED legal
   *     permission must NOT override capability=false).
   *   - No profile → strip.
   *   - Missing dimension → strip.
   *   - UNKNOWN or PROHIBITED → strip.
   *   - CONDITIONAL without fulfilled conditions → strip.
   */
  private canStoreFullDescription(): boolean {
    // Provider actual storage capability — MUST be explicitly true.
    if (this.opts.canStoreFullDescription !== true) {
      return false; // missing or false capability → fail closed
    }

    const profile = this.opts.permissions;
    if (!profile) return false; // no profile = fail closed
    const grant = profile.grants.full_description_storage;
    if (!grant) return false; // missing dimension = fail closed

    if (grant.status === 'ALLOWED') return true;

    if (grant.status === 'CONDITIONAL') {
      if (!this.opts.fulfilment) return false;
      const check = areConditionsFulfilled(
        this.opts.fulfilment,
        profile.providerId,
        'full_description_storage' as PermissionDimension,
        grant.conditions,
        'ingestion',
      );
      return check.fulfilled;
    }

    // PROHIBITED or UNKNOWN → fail closed.
    return false;
  }

  /**
   * Process a single raw fetched record through the full pipeline.
   *
   * `savedDescription` is the original description saved BEFORE
   * sanitization in `processBatch`. If the provider IS permitted to
   * store descriptions, it is restored before normalization. If NOT
   * permitted, the description remains stripped (null).
   */
  private async processOne(raw: RawFetchedRecord, savedDescription: string | null | undefined = raw.description): Promise<BoundaryOutcome> {
    const { meta, now, repository } = this.opts;

    // ── Full-description storage enforcement ─────────────────────────
    //    The persistence boundary MUST NOT store full descriptions when
    //    the provider's `full_description_storage` dimension does not
    //    permit it. This check happens BEFORE normalization and
    //    persistence, so a stripped description never reaches the
    //    canonical record, raw snapshot, quarantine, or dead-letter queue.
    //
    //    Rules:
    //      - ALLOWED → description is restored from the saved copy.
    //      - CONDITIONAL → description is restored ONLY if all conditions
    //        have valid fulfilment records for the 'ingestion' activity.
    //      - PROHIBITED or UNKNOWN → description stays stripped (fail closed).
    //      - No profile → description stays stripped (fail closed).
    //
    //    The sanitization in `processBatch` stripped the description.
    //    If the provider IS permitted to store descriptions, we restore
    //    the original description before normalization. If NOT permitted,
    //    the description remains stripped.
    const canStoreDescription = this.canStoreFullDescription();
    if (canStoreDescription && savedDescription !== null && savedDescription !== undefined) {
      // Provider is permitted — restore the original description on the
      // actual object (mutate, not spread, so the original reference
      // is updated for subsequent calls in the same batch).
      raw.description = savedDescription;
    } else {
      // Provider is NOT permitted — description remains stripped.
      raw.description = null;
    }

    // 2. Normalize.
    const rawListing = toRawListing(raw, meta);
    const listing = normalizeForMission15(rawListing, meta);
    const dedupeKey = canonicalKey(listing);

    // 3. Classify against the store.
    const existing = await repository.getByDedupeKey(dedupeKey);

    // Explicit removal signal from the provider.
    if (raw.removed) {
      return this.handleRemoval(raw, listing, existing, now, repository);
    }

    // 4. Dedupe: check for a duplicate against the existing canonical.
    //    A merge only happens when the incoming record is a DIFFERENT
    //    source representation of the same canonical (different source_id
    //    or source_job_id). If the incoming record has the SAME ingestion
    //    identity as the existing canonical, it is an update/unchanged of
    //    the same representation, NOT a merge.
    if (existing && this.opts.dedupeEnabled !== false) {
      const sameIdentity =
        existing.listing.source_id === listing.source_id &&
        existing.listing.source_job_id === listing.source_job_id;
      if (!sameIdentity) {
        const decision = layeredDedupe(existing.listing, listing);
        if (decision.isDuplicate && isConfidentMerge(decision)) {
          return this.handleMerge(raw, listing, existing, decision, now, repository);
        }
      }
    }

    // 5. Lifecycle + persist.
    return this.handleIncoming(raw, listing, existing, now, repository);
  }

  /**
   * Handle an incoming (non-removal) record: determine the lifecycle
   * event, evaluate, persist, return the outcome.
   */
  private async handleIncoming(
    raw: RawFetchedRecord,
    listing: NormalizedListing,
    existing: CanonicalJobRecord | null,
    now: string,
    repository: JobRepository,
  ): Promise<BoundaryOutcome> {
    // Determine the lifecycle event.
    let event: LifecycleEventM15;
    if (!existing) {
      event = 'DISCOVERED';
    } else if (existing.status === 'REMOVED' || existing.status === 'EXPIRED') {
      event = 'REINSTATED';
    } else {
      // Compare content to determine updated vs unchanged.
      const changed =
        existing.listing.description_clean !== listing.description_clean ||
        existing.listing.title_normalized !== listing.title_normalized ||
        existing.listing.posted_at !== listing.posted_at;
      event = changed ? 'UPDATED' : 'UNCHANGED';
    }

    const currentStatus: JobLifecycleStatus = existing?.status ?? 'DISCOVERED';
    const result = evaluateLifecycleM15({
      current: currentStatus,
      event,
      now,
    });

    if (result.quarantined) {
      await this.quarantine(raw, 'invalid_transition', result.reason);
      return {
        category: 'invalid',
        record: null,
        reason: result.reason,
        confidence: 0,
        signals: ['invalid-transition'],
      };
    }

    // Build/update the canonical record.
    const record = this.buildRecord(listing, existing, result.status, now);
    const persisted = await repository.upsertJob(record);

    const category: FetchCategory = result.status === 'UNCHANGED'
      ? 'unchanged'
      : existing
        ? 'updated'
        : 'new';

    return {
      category,
      record: persisted,
      reason: result.reason,
      confidence: 1,
      signals: [`lifecycle:${result.status}`],
    };
  }

  /**
   * Handle a merge: append provenance, keep the canonical, persist.
   */
  private async handleMerge(
    raw: RawFetchedRecord,
    listing: NormalizedListing,
    canonical: CanonicalJobRecord,
    decision: MergeDecision,
    now: string,
    repository: JobRepository,
  ): Promise<BoundaryOutcome> {
    const { provenance } = mergeWithAudit(canonical, listing, decision, now);

    // Preserve withdrawal state on existing links; add the new link.
    const links: JobProvenanceLink[] = provenance.map((l) => {
      const existing = canonical.provenance.find(
        (el) => el.source_id === l.source_id && el.source_job_id === l.source_job_id,
      );
      return existing
        ? { ...l, withdrawn: existing.withdrawn, withdrawal_reason: existing.withdrawal_reason }
        : { ...l, withdrawn: false, withdrawal_reason: null };
    });

    const updated: CanonicalJobRecord = {
      ...canonical,
      provenance: links,
      source_count: new Set(links.map((l) => l.source_id)).size,
      last_fetched_at: now,
      last_changed_at: now,
    };
    const persisted = await repository.upsertJob(updated);

    return {
      category: 'merged',
      record: persisted,
      reason: decision.reason,
      confidence: decision.confidence,
      signals: decision.signals,
    };
  }

  /**
   * Handle an explicit removal signal. If the job is confirmed by
   * multiple sources, the removal only withdraws this source's
   * representation (the canonical job remains). If it is single-source,
   * the canonical job is removed.
   */
  private async handleRemoval(
    raw: RawFetchedRecord,
    listing: NormalizedListing,
    existing: CanonicalJobRecord | null,
    now: string,
    repository: JobRepository,
  ): Promise<BoundaryOutcome> {
    if (!existing) {
      // Removing a non-existent record: skip.
      return {
        category: 'skipped',
        record: null,
        reason: 'Removal signal for a record not in the store; skipped',
        confidence: 0,
        signals: ['removal-no-record'],
      };
    }

    const multiSource = existing.source_count > 1;
    const result = evaluateLifecycleM15({
      current: existing.status,
      event: 'EXPLICIT_REMOVAL',
      now,
      multiSourceConfirmed: multiSource,
    });

    if (multiSource && !result.applied) {
      // Withdraw only this source's representation; keep the canonical.
      const links = existing.provenance.map((l) =>
        l.source_id === listing.source_id && l.source_job_id === listing.source_job_id
          ? { ...l, withdrawn: true, withdrawal_reason: 'Explicit provider removal signal', last_seen_at: now }
          : l,
      );
      const updated: CanonicalJobRecord = {
        ...existing,
        provenance: links,
        source_count: links.filter((l) => !l.withdrawn).length,
        last_fetched_at: now,
      };
      const persisted = await repository.upsertJob(updated);
      return {
        category: 'removed',
        record: persisted,
        reason: 'Source representation withdrawn; canonical retained (multi-source)',
        confidence: 1,
        signals: ['multi-source-withdrawal'],
      };
    }

    if (result.applied) {
      const transition: LifecycleTransition = {
        from: existing.status,
        to: result.status,
        at: now,
        reason: result.reason,
        evidence: raw.raw ? 'Explicit removal signal' : null,
      };
      const updated: CanonicalJobRecord = {
        ...existing,
        status: result.status,
        transitions: [...existing.transitions, transition],
        last_transition_at: now,
        last_fetched_at: now,
      };
      const persisted = await repository.upsertJob(updated);
      return {
        category: 'removed',
        record: persisted,
        reason: result.reason,
        confidence: 1,
        signals: ['explicit-removal'],
      };
    }

    // Idempotent re-removal.
    return {
      category: 'removed',
      record: existing,
      reason: result.reason,
      confidence: 1,
      signals: ['idempotent-removal'],
    };
  }

  /**
   * Build a canonical job record from a normalized listing and an
   * optional existing record (for updates). Computes completeness,
   * quality, and presence semantics.
   */
  private buildRecord(
    listing: NormalizedListing,
    existing: CanonicalJobRecord | null,
    status: JobLifecycleStatus,
    now: string,
  ): CanonicalJobRecord {
    const completeness = computeCompleteness(listing);
    const qualityScore = computeQualityScore(completeness);

    // Presence semantics.
    const expiresAtPresence: FieldPresence = listing.posted_at ? 'present' : 'unknown';
    const compensationPresence: FieldPresence =
      listing.compensation?.min != null || listing.compensation?.max != null
        ? 'present'
        : 'not_provided';
    const descriptionPresence: FieldPresence = listing.description_clean
      ? 'present'
      : 'not_provided';

    // Provenance: base on existing if present, else new.
    const provenance: JobProvenanceLink[] = existing
      ? existing.provenance
      : [
          {
            source_id: listing.source_id,
            source_job_id: listing.source_job_id,
            canonical_url: listing.canonical_url ?? '',
            original_url: listing.original_url ?? '',
            first_seen_at: now,
            last_seen_at: now,
            withdrawn: false,
            withdrawal_reason: null,
          },
        ];

    const transition: LifecycleTransition = {
      from: existing?.status ?? 'DISCOVERED',
      to: status,
      at: now,
      reason: `Lifecycle transition to ${status}`,
      evidence: null,
    };

    return {
      internal_id: existing?.internal_id ?? null,
      dedupe_key: canonicalKey(listing),
      listing,
      status,
      transitions: existing ? [...existing.transitions, transition] : [transition],
      last_transition_at: now,
      provenance,
      source_count: new Set(provenance.map((l) => l.source_id)).size,
      expires_at_presence: expiresAtPresence,
      compensation_presence: compensationPresence,
      description_presence: descriptionPresence,
      quality_score: qualityScore,
      completeness,
      first_discovered_at: existing?.first_discovered_at ?? now,
      last_fetched_at: now,
      last_verified_at: existing?.last_verified_at ?? (listing.last_verified_at ?? null),
      last_changed_at: existing?.last_changed_at ?? now,
      next_verification_at: null,
    };
  }

  /**
   * Quarantine an invalid record/event to the dead-letter queue.
   * The payload is sanitized: description text is stripped from any
   * field that could leak it.
   */
  private async quarantine(
    raw: RawFetchedRecord,
    kind: DeadLetterEntry['kind'],
    reason: string,
  ): Promise<void> {
    // Sanitize before building the payload (defensive — callers
    // already sanitize, but this ensures no path leaks description).
    sanitizeDescription(raw);
    const entry: DeadLetterEntry = {
      id: `dl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      sourceId: this.opts.meta.source,
      kind,
      payload: {
        sourceJobId: raw.sourceJobId,
        canonicalUrl: raw.canonicalUrl,
        title: raw.title,
      },
      reason,
      createdAt: this.opts.now,
      resolved: false,
    };
    await this.opts.repository.addDeadLetter(entry);
  }
}

/** Re-export normalizeDate for consumers that need date normalization. */
export { normalizeDate };
