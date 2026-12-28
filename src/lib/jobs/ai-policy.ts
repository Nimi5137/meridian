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
 *
 * Headcount Labs uses a separate, two-stage description-intelligence path with
 * dedicated TDM and external-AI approval flags. It is intentionally blocked
 * from this legacy enrichment path because that path retains verbatim evidence
 * quotes and is not suitable for employer-owned descriptions.
 *
 * Coresignal has a separate, explicit online-display gate in source-registry.
 * That permission does not automatically grant the right to transmit job
 * descriptions to a generative-AI provider. Coresignal enrichment therefore
 * also requires CORESIGNAL_AI_PROCESSING_APPROVED=true.
 */

import { BlockedSourceError } from './sources';

/**
 * Sources whose listings must not enter AI enrichment while their AI-processing
 * scope remains unconfirmed. This is a policy set, not a hardcoded provider
 * list that must be edited per deployment — adding a source here is a
 * deliberate compliance decision.
 */
export const AI_ENRICHMENT_BLOCKED_SOURCES: ReadonlySet<string> = new Set(['nav', 'headcountlabs']);

/** Whether listings from `sourceId` may be sent to AI enrichment. */
export function isAiEnrichmentAllowed(
  sourceId: string,
  env: Record<string, string | undefined> = globalThis.process?.env ?? {},
): boolean {
  if (AI_ENRICHMENT_BLOCKED_SOURCES.has(sourceId)) return false;
  if (sourceId === 'coresignal') {
    return env.CORESIGNAL_AI_PROCESSING_APPROVED?.trim().toLowerCase() === 'true';
  }
  return true;
}

/**
 * Throw unless AI enrichment is allowed for `sourceId`. Called at the entry
 * of every enrichment boundary so the restriction cannot be bypassed by
 * calling the enrichment worker directly.
 */
export function assertAiEnrichmentAllowed(
  sourceId: string,
  env: Record<string, string | undefined> = globalThis.process?.env ?? {},
): void {
  if (!isAiEnrichmentAllowed(sourceId, env)) {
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
