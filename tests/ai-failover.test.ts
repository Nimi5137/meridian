import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

vi.mock('server-only', () => ({}));

import {
  providerChain,
  estimateCostUsd,
  generateWithFailover,
  generateStructuredWithFailover,
} from '../src/lib/ai/failover';

// Mock the usage module so trackedAdapter returns a controllable adapter.
vi.mock('../src/lib/ai/usage', () => ({
  trackedAdapter: vi.fn(),
}));

// Mock the service module's HttpAdapter to control generate behavior.
const generateMock = vi.fn();
vi.mock('../src/lib/ai/service', () => {
  return {
    toStructuredJsonSchema: vi.fn(() => ({ type: 'object' })),
    HttpAdapter: class {
      capabilities = { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false };
      constructor(public config: { provider: string; model: string; key: string }) {}
      async generate() {
        return generateMock(this.config);
      }
    },
  };
});

import { trackedAdapter } from '../src/lib/ai/usage';
const trackedAdapterMock = trackedAdapter as unknown as ReturnType<typeof vi.fn>;

function dbWith(rpc = vi.fn().mockResolvedValue({ data: true, error: null })) {
  const prices = [
    { provider: 'anthropic', model: 'claude-sonnet-4', input_usd_per_million: 3, output_usd_per_million: 15 },
    { provider: 'openai', model: 'gpt-5', input_usd_per_million: 2, output_usd_per_million: 10 },
    { provider: 'groq', model: 'groq-dev-fallback', input_usd_per_million: 0.5, output_usd_per_million: 3 },
  ];
  return {
    rpc,
    from: (table: string) => {
      let provider = '';
      let model = '';
      const query = {
        select: () => query,
        eq: (field: string, value: string) => {
          if (field === 'provider') provider = value;
          if (field === 'model') model = value;
          return query;
        },
        maybeSingle: async () => {
          const price = table === 'active_ai_models'
            ? prices.find((p) => p.provider === provider && p.model === model)
            : undefined;
          return { data: price ?? null, error: null };
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;
}

const anthropicKey = 'sk-anthropic-test';
const openaiKey = 'sk-openai-test';
const groqKey = 'gsk-test';

describe('AI provider chain resolution', () => {
  it('builds a high -> mid -> budget chain from configured providers', () => {
    const chain = providerChain(
      'matching',
      {
        AI_DEFAULT_PROVIDER: 'anthropic',
        AI_DEFAULT_MODEL: 'claude-sonnet-4',
        AI_HIGH_TIER: 'anthropic',
        AI_MID_TIER: 'openai',
        AI_BUDGET_TIER: 'groq',
        ANTHROPIC_API_KEY: anthropicKey,
        ANTHROPIC_MODEL: 'claude-sonnet-4',
        OPENAI_API_KEY: openaiKey,
        OPENAI_MODEL: 'gpt-5',
        GROQ_API_KEY: groqKey,
        GROQ_MODEL: 'groq-dev-fallback',
      },
    );
    expect(chain.map((c) => c.tier)).toEqual(['high', 'mid', 'budget']);
    expect(chain[0]).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-4' });
    expect(chain[1]).toMatchObject({ provider: 'openai', model: 'gpt-5' });
    expect(chain[2]).toMatchObject({ provider: 'groq', model: 'groq-dev-fallback' });
  });

  it('applies a task model override only to that task provider, preserving fallback provider models', () => {
    const chain = providerChain('matching', {
      AI_DEFAULT_PROVIDER: 'anthropic',
      AI_DEFAULT_MODEL: 'claude-sonnet-4',
      AI_MATCHING_PROVIDER: 'openai',
      AI_MATCHING_MODEL: 'gpt-5-mini',
      AI_HIGH_TIER: 'anthropic',
      AI_MID_TIER: 'openai',
      AI_BUDGET_TIER: 'groq',
      ANTHROPIC_API_KEY: anthropicKey,
      ANTHROPIC_MODEL: 'claude-sonnet-4',
      OPENAI_API_KEY: openaiKey,
      OPENAI_MODEL: 'gpt-5',
      GROQ_API_KEY: groqKey,
      GROQ_MODEL: 'groq-dev-fallback',
    });

    expect(chain.map(({ provider, model }) => ({ provider, model }))).toEqual([
      { provider: 'openai', model: 'gpt-5-mini' },
      { provider: 'anthropic', model: 'claude-sonnet-4' },
      { provider: 'groq', model: 'groq-dev-fallback' },
    ]);
  });

  it('skips providers that are not configured (no key)', () => {
    const chain = providerChain(
      'matching',
      {
        AI_DEFAULT_PROVIDER: 'anthropic',
        AI_HIGH_TIER: 'anthropic',
        AI_MID_TIER: 'openai',
        ANTHROPIC_API_KEY: anthropicKey,
        ANTHROPIC_MODEL: 'claude-sonnet-4',
        // openai has no key -> skipped
      },
    );
    expect(chain).toHaveLength(1);
    expect(chain[0].provider).toBe('anthropic');
  });

  it('falls back to the default provider when no tier overrides are set', () => {
    const chain = providerChain('career', {
      AI_DEFAULT_PROVIDER: 'groq',
      AI_DEFAULT_MODEL: 'groq-dev-fallback',
      GROQ_API_KEY: groqKey,
    });
    expect(chain).toHaveLength(1);
    expect(chain[0]).toMatchObject({ provider: 'groq', model: 'groq-dev-fallback' });
  });

  it('throws via generateWithFailover when no provider is configured', async () => {
    await expect(generateWithFailover(dbWith(), 'user-1', 'matching', { system: 's', prompt: 'p' })).rejects.toThrow('No AI provider is configured');
  });
});

describe('structured AI validation diagnostics', () => {
  it('records schema paths and issue codes without including generated candidate text', async () => {
    generateMock.mockReset().mockResolvedValue({
      text: JSON.stringify({ paragraphs: [], privateText: 'never expose this content' }),
      provider: 'anthropic',
      model: 'claude-sonnet-4',
      inputTokens: 10,
      outputTokens: 20,
    });
    process.env.AI_DEFAULT_PROVIDER = 'anthropic';
    process.env.AI_DEFAULT_MODEL = 'claude-sonnet-4';
    process.env.AI_HIGH_TIER = 'anthropic';
    process.env.ANTHROPIC_API_KEY = anthropicKey;
    process.env.ANTHROPIC_MODEL = 'claude-sonnet-4';
    delete process.env.AI_MID_TIER;
    delete process.env.AI_BUDGET_TIER;
    delete process.env.OPENAI_API_KEY;
    delete process.env.GROQ_API_KEY;
    trackedAdapterMock.mockImplementation(async (_userId: unknown, _task: unknown, config: unknown) => ({
      capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
      generate: async () => generateMock(config),
    }));
    const schema = z.object({ paragraphs: z.array(z.string()).min(3) });
    let message = '';
    try {
      await generateStructuredWithFailover(
        dbWith(), 'user-1', 'cover_letter', { system: 's', prompt: 'p' }, schema,
        { attemptsPerProvider: 1, maxProviders: 1 },
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('paragraphs:too_small');
    expect(message).not.toContain('never expose this content');
  });
});

describe('AI cost estimation', () => {
  it('estimates cost from token counts using seed pricing', () => {
    const cost = estimateCostUsd('anthropic', 'claude-sonnet-4', 1_000_000, 1_000_000);
    // 3 input + 15 output per million.
    expect(cost).toBeCloseTo(18, 2);
  });

  it('uses explicit Groq GPT-OSS 20B pricing for staging cost estimates', () => {
    const cost = estimateCostUsd('groq', 'openai/gpt-oss-20b', 1_000_000, 1_000_000);
    // Groq lists $0.17/M input and $0.36/M output for GPT-OSS 20B.
    expect(cost).toBeCloseTo(0.53, 6);
  });

  it('rejects unknown models instead of silently assigning a zero price', () => {
    expect(() => estimateCostUsd('anthropic', 'unknown-model', 1000, 1000))
      .toThrow('AI pricing is not configured');
  });

  it('clamps negative token counts', () => {
    expect(estimateCostUsd('groq', 'groq-dev-fallback', -5, -5)).toBe(0);
  });
});

describe('AI failover generation', () => {
  it('succeeds on the primary provider and records the attempt trace', async () => {
    generateMock.mockReset().mockResolvedValue({
      text: 'hello',
      provider: 'anthropic',
      model: 'claude-sonnet-4',
      inputTokens: 10,
      outputTokens: 5,
    });
    const db = dbWith();
    // Configure env so providerChain resolves the desired chain.
    process.env.AI_DEFAULT_PROVIDER = 'anthropic';
    process.env.AI_DEFAULT_MODEL = 'claude-sonnet-4';
    process.env.AI_HIGH_TIER = 'anthropic';
    process.env.ANTHROPIC_API_KEY = anthropicKey;
    process.env.ANTHROPIC_MODEL = 'claude-sonnet-4';

    trackedAdapterMock.mockImplementation(async (_userId: unknown, _task: unknown, config: unknown) => {
      return {
        capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
        generate: async () => generateMock({ ...(config as { provider: string }) }),
      };
    });

    const result = await generateWithFailover(db, 'user-1', 'matching', { system: 's', prompt: 'p' });
    expect(result.text).toBe('hello');
    expect(result.provider).toBe('anthropic');
    expect(result.attempts).toBe(1);
    expect(result.estimatedCostUsd).toBeGreaterThan(0);
    expect(result.providerChain[0].succeeded).toBe(true);
  });

  it('falls back to the next provider on transient failure', async () => {
    generateMock.mockReset();
    process.env.AI_MID_TIER = 'openai';
    process.env.AI_BUDGET_TIER = 'groq';
    process.env.OPENAI_API_KEY = openaiKey;
    process.env.OPENAI_MODEL = 'gpt-5';
    process.env.GROQ_API_KEY = groqKey;
    process.env.GROQ_MODEL = 'groq-dev-fallback';
    // anthropic (primary) fails transiently; openai (mid) succeeds.
    generateMock
      .mockRejectedValueOnce(new Error('HTTP 503'))
      .mockResolvedValueOnce({ text: 'ok', provider: 'openai', model: 'gpt-5', inputTokens: 1, outputTokens: 1 });

    trackedAdapterMock.mockImplementation(async (_userId: unknown, _task: unknown, config: unknown) => ({
      capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
      generate: async () => generateMock({ ...(config as { provider: string }) }),
    }));

    const result = await generateWithFailover(dbWith(), 'user-1', 'matching', { system: 's', prompt: 'p' }, { backoffBaseMs: 0, attemptsPerProvider: 1 });
    expect(result.provider).toBe('openai');
    expect(result.attempts).toBe(2);
    expect(result.providerChain[0].attempted).toBe(true);
    expect(result.providerChain[0].succeeded).toBe(false);
    expect(result.providerChain[1].succeeded).toBe(true);

    delete process.env.AI_MID_TIER;
    delete process.env.AI_BUDGET_TIER;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_MODEL;
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_MODEL;
  });
});
