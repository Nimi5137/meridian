/**
 * Mission015 — Global Job Data Infrastructure Foundation.
 *
 * Barrel export for the Mission015 foundation. Consumers import from
 * this single entry point.
 *
 * Workstreams:
 *   A — provider-registry (canonical provider registry + permissions)
 *   B — adapter-contract (strongly-typed adapter contract)
 *   C — job-model (canonical job data model)
 *   D — normalize-pipeline (normalization)
 *   E — dedupe-layer (layered deduplication)
 *   F — lifecycle-state (lifecycle state machine)
 *   G — ingestion-orchestrator + ingestion-boundary + persistence-boundary
 *   H — source-metrics (quality/freshness/cost metrics)
 *   I — search-readiness (search architecture)
 *   J — guardrails + permissions (legal/operational guardrails)
 */

export * from './permissions';
export * from './guardrails';
export * from './provider-registry';
export * from './adapter-contract';
export * from './job-model';
export * from './normalize-pipeline';
export * from './dedupe-layer';
export * from './lifecycle-state';
export * from './persistence-boundary';
export * from './ingestion-boundary';
export * from './ingestion-orchestrator';
export * from './source-metrics';
export * from './search-readiness';
