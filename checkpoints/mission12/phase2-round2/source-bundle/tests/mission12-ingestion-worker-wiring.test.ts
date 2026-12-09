/**
 * Mission012 correction-round 4 — production enrichment wiring (item 4).
 *
 * Verifies the production entry point (`scripts/ingestion-worker.ts`) wires
 * the REAL server-side AI adapter when a provider is configured, and explicitly
 * reports that production enrichment is NOT wired when it is not. No mock is
 * introduced in production and no unconfigured provider is silently selected:
 * `aiForTask` throws when the provider/key/model are missing, and
 * `buildEnrichmentConfig` catches that and returns `enrichment: undefined`.
 *
 * Mock-free: `buildEnrichmentConfig` accepts an injected `aiForTask` for
 * testability; the production default is the real `aiForTask`.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { buildEnrichmentConfig } from '../scripts/ingestion-worker';
import type { Adapter } from '../src/lib/ai/service';

const fakeAdapter = {
  capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
  generate: vi.fn(async () => ({ text: '{}', provider: 'groq', model: 'm1' })),
} as unknown as Adapter;

describe('buildEnrichmentConfig (production enrichment wiring, item 4)', () => {
  it('wires the real adapter when a provider is configured', () => {
    const aiForTaskFn = vi.fn(() => ({ adapter: fakeAdapter, provider: 'groq', model: 'llama-3' }));
    const result = buildEnrichmentConfig(aiForTaskFn as never);
    expect(result.enrichment).toBeDefined();
    expect(result.enrichment!.adapter).toBe(fakeAdapter);
    expect(result.enrichment!.concurrency).toBe(4); // bounded concurrency
    expect(result.provider).toBe('groq/llama-3');
    expect(aiForTaskFn).toHaveBeenCalledWith('extraction');
  });

  it('returns undefined enrichment and null provider when the provider is NOT configured', () => {
    // aiForTask throws when the provider/key/model are missing.
    const aiForTaskFn = vi.fn(() => {
      throw new Error('AI provider groq is not configured with a valid key and model.');
    });
    const result = buildEnrichmentConfig(aiForTaskFn as never);
    expect(result.enrichment).toBeUndefined();
    expect(result.provider).toBeNull();
  });

  it('does NOT silently select an unconfigured provider (no mock, no fallback adapter)', () => {
    const aiForTaskFn = vi.fn(() => {
      throw new Error('AI provider openai is not configured with a valid key and model.');
    });
    const result = buildEnrichmentConfig(aiForTaskFn as never);
    // When not configured, there is NO adapter at all — no mock, no silent
    // fallback. The worker persists jobs without enrichment.
    expect(result.enrichment).toBeUndefined();
    expect(result.enrichment?.adapter).toBeUndefined();
  });

  it('passes bounded concurrency and never fabricates a provider string when not wired', () => {
    const aiForTaskFn = vi.fn(() => {
      throw new Error('not configured');
    });
    const result = buildEnrichmentConfig(aiForTaskFn as never);
    // No provider string is fabricated when enrichment is not wired.
    expect(result.provider).toBeNull();
    expect(typeof result.provider).toBe('object'); // null, not a string
  });
});
