/**
 * Mission012 Phase 3 — source-level AI-processing policy.
 *
 * NAV / Arbeidsplassen job data may be retrieved and republished on Meridian's
 * own service under NAV's contractual API terms, but NAV's terms permit
 * statistical/analytical use and do NOT expressly permit generative-AI/LLM
 * enrichment. Until NAV confirms the intended AI-processing scope in writing,
 * NAV listings must NEVER be sent to an AI provider.
 *
 * This policy is enforced in CODE at every enrichment boundary, not merely
 * documented:
 *   - `enrichListing` / `enrichBatch` refuse blocked sources;
 *   - the ingestion pipeline never forwards blocked-source records to the AI
 *     adapter;
 *   - calling the enrichment worker directly with a NAV record fails.
 *
 * NAV listings remain fully available for permitted non-AI ingestion
 * operations (fetch → normalize → dedupe → lifecycle → persistence).
 */

import { BlockedSourceError } from './sources';

/**
 * Sources whose listings must not enter AI enrichment while their AI-processing
 * scope remains unconfirmed. This is a policy set, not a hardcoded provider
 * list that must be edited per deployment — adding a source here is a
 * deliberate compliance decision.
 */
export const AI_ENRICHMENT_BLOCKED_SOURCES: ReadonlySet<string> = new Set(['nav']);

/** Whether listings from `sourceId` may be sent to AI enrichment. */
export function isAiEnrichmentAllowed(sourceId: string): boolean {
  return !AI_ENRICHMENT_BLOCKED_SOURCES.has(sourceId);
}

/**
 * Throw unless AI enrichment is allowed for `sourceId`. Called at the entry
 * of every enrichment boundary so the restriction cannot be bypassed by
 * calling the enrichment worker directly.
 */
export function assertAiEnrichmentAllowed(sourceId: string): void {
  if (!isAiEnrichmentAllowed(sourceId)) {
    throw new BlockedSourceError(
      sourceId,
      'AI enrichment is prohibited for this source until written permission confirms the processing scope; listings may still be ingested and stored without AI enrichment',
    );
  }
}

export interface AiEnrichmentPartition<T> {
  /** Records that may enter AI enrichment. */
  allowed: T[];
  /** Records blocked from AI enrichment (still eligible for non-AI ingestion). */
  blocked: T[];
}

/**
 * Partition records into AI-enrichment-allowed and blocked sets based on the
 * record's `source_id`. Used by the pipeline so blocked-source records are
 * never forwarded to the AI adapter.
 */
export function partitionForAiEnrichment<T extends { source_id: string }>(
  records: T[],
): AiEnrichmentPartition<T> {
  const allowed: T[] = [];
  const blocked: T[] = [];
  for (const record of records) {
    if (isAiEnrichmentAllowed(record.source_id)) allowed.push(record);
    else blocked.push(record);
  }
  return { allowed, blocked };
}
