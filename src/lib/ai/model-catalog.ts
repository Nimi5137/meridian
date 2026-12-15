/**
 * Recommended open-weight model candidates for Meridian (December 2026).
 *
 * These are benchmark candidates, not a claim that the models have passed
 * Meridian's private evaluation set. Keep routing configurable: model IDs
 * belong in environment/deployment configuration and the AI model registry.
 */
export const OPEN_MODEL_CANDIDATES = {
 text: {
  primary: 'Qwen/Qwen4-35B-A3B',
  extraction: 'Qwen/Qwen4-35B-A3B',
  reasoningBaseline: 'openai/gpt-oss-20b',
 },
 embeddings: {
  primary: 'Qwen/Qwen3-Embedding-4B',
  qualityComparator: 'Qwen/Qwen3-Embedding-8B',
 },
 reranker: {
  primary: 'Qwen/Qwen3-Reranker-4B',
  qualityComparator: 'Qwen/Qwen3-Reranker-8B',
 },
} as const;

export type OpenModelCandidateId =
 | typeof OPEN_MODEL_CANDIDATES.text.primary
 | typeof OPEN_MODEL_CANDIDATES.text.reasoningBaseline
 | typeof OPEN_MODEL_CANDIDATES.embeddings.primary
 | typeof OPEN_MODEL_CANDIDATES.embeddings.qualityComparator
 | typeof OPEN_MODEL_CANDIDATES.reranker.primary
 | typeof OPEN_MODEL_CANDIDATES.reranker.qualityComparator;
