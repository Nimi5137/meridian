import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

import {
  providerChain,
  estimateCostUsd,
  generateWithFailover,
} from '../src/lib/ai/failover';

// Mock the usage module so trackedAdapter returns a controllable adapter.
vi.mock('../src/lib/ai/usage', () => ({
  trackedAdapter: vi.fn(),
}));

// Mock the service module's HttpAdapter to control generate behavior.
const generateMock = vi.fn();
vi.mock('../src/lib/ai/service', () => {
  return {
    isQwenModel: vi.fn((model: string) => /^Qwen\\//i.test(model.trim())),
    resolveProviderApiKey: vi.fn((provider: string, baseUrl: string | undefined, env: Record<string, string | undefined>, taskKeyNames: string[] = []) => {
      for (const name of taskKeyNames) if (env[name]?.trim()) return env[name]?.trim();
      if (provider === 'openai' && baseUrl?.includes('api.deepinfra.com')) return env.DEEPINFRA_API_KEY?.trim() || env.OPENAI_API_KEY?.trim();
      return env[provider.toUpperCase() + '_API_KEY']?.trim();
    }),
    resolveOpenAiCompatibleRequestOptions: vi.fn((task: string, model: string) => ({
      timeoutMs: 90_000,
      ...(model === 'Qwen/Qwen4-35B-A3B' ? { extraBody: { reasoning_effort: task === 'career' ? 'high' : 'low' } } : {}),
    })),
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

  it('scopes task model overrides to their selected provider and carries custom endpoints', () => {
    const chain = providerChain('career', {
      AI_DEFAULT_PROVIDER: 'groq',
      AI_DEFAULT_MODEL: 'global-default',
      AI_CAREER_PROVIDER: 'openai',
      AI_CAREER_MODEL: 'Qwen/Qwen4-35B-A3B',
      AI_CAREER_BASE_URL: 'https://private-inference.example/v1',
      AI_QWEN_ENABLED: 'true',
      AI_HIGH_TIER: 'groq',
      AI_MID_TIER: 'openai',
      GROQ_API_KEY: groqKey,
      GROQ_MODEL: 'groq-fallback-model',
      OPENAI_API_KEY: openaiKey,
      OPENAI_MODEL: 'openai-fallback-model',
    });
    expect(chain).toHaveLength(2);
    expect(chain[0]).toMatchObject({ provider: 'groq', model: 'groq-fallback-model' });
    expect(chain[1]).toMatchObject({
      provider: 'openai',
      model: 'Qwen/Qwen4-35B-A3B',
      baseUrl: 'https://private-inference.example/v1',
    });
  });

  it('supports independent fallback checkpoints and inference hosts on one compatible protocol', () => {
    const chain = providerChain('career', {
      AI_DEFAULT_PROVIDER: 'openai',
      AI_HIGH_TIER: 'openai',
      AI_HIGH_MODEL: 'Qwen/Qwen4-35B-A3B',
      AI_HIGH_BASE_URL: 'https://gpu-primary.example/v1',
      AI_MID_TIER: 'openai',
      AI_MID_MODEL: 'openai/gpt-oss-20b',
      AI_MID_BASE_URL: 'https://gpu-secondary.example/v1',
      AI_BUDGET_TIER: 'openai',
      AI_BUDGET_MODEL: 'Qwen/Qwen3.6-35B-A3B',
      AI_QWEN_ENABLED: 'true',
      OPENAI_API_KEY: openaiKey,
    });
    expect(chain).toHaveLength(3);
    expect(chain.map(item => item.model)).toEqual([
      'Qwen/Qwen4-35B-A3B',
      'openai/gpt-oss-20b',
      'Qwen/Qwen3.6-35B-A3B',
    ]);
    expect(chain.map(item => item.baseUrl)).toEqual([
      'https://gpu-primary.example/v1',
      'https://gpu-secondary.example/v1',
      undefined,
    ]);
  });

  it('throws via generateWithFailover when no provider is configured', async () => {
    await expect(generateWithFailover(dbWith(), 'matching', { system: 's', prompt: 'p' })).rejects.toThrow('No AI provider is configured');
  });
});

describe('AI cost estimation', () => {
  it('estimates cost from token counts using seed pricing', () => {
    const cost = estimateCostUsd('anthropic', 'claude-sonnet-4', 1_000_000, 1_000_000);
    // 3 input + 15 output per million.
    expect(cost).toBeCloseTo(18, 2);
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

    trackedAdapterMock.mockImplementation(async (_db: unknown, _task: unknown, config: unknown) => {
      return {
        capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
        generate: async () => generateMock({ ...(config as { provider: string }) }),
      };
    });

    const result = await generateWithFailover(db, 'matching', { system: 's', prompt: 'p' });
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

    trackedAdapterMock.mockImplementation(async (_db: unknown, _task: unknown, config: unknown) => ({
      capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
      generate: async () => generateMock({ ...(config as { provider: string }) }),
    }));

    const result = await generateWithFailover(dbWith(), 'matching', { system: 's', prompt: 'p' }, { backoffBaseMs: 0, attemptsPerProvider: 1 });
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
