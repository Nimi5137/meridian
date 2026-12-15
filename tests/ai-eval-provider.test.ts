import { afterEach, describe, expect, it, vi } from 'vitest';
import { postJsonWithRetry, resolveEvalConfig } from '../scripts/ai-eval/provider.mjs';
import { cvExtractionSchema, centralJobIntelligenceSchema } from '../scripts/ai-eval/schemas.mjs';

describe('AI evaluation schema contracts', () => {
  it('uses the exact scalar-string shape required by Meridian CV profile import', () => {
    expect(cvExtractionSchema.properties.skills.type).toBe('string');
    expect(cvExtractionSchema.required).toEqual(['full_name', 'headline', 'location', 'summary', 'skills']);
    expect(cvExtractionSchema.additionalProperties).toBe(false);
  });

  it('keeps job evaluation aligned with the central job-intelligence shape', () => {
    expect(centralJobIntelligenceSchema.properties.seniority.enum).toContain('unknown');
    expect(centralJobIntelligenceSchema.properties.requirements.items.properties.quote.maxLength).toBe(200);
    expect(centralJobIntelligenceSchema.required).toContain('jobCoverageConfidence');
    expect(centralJobIntelligenceSchema.additionalProperties).toBe(false);
  });
});

describe('AI evaluation provider selection', () => {
  it('defaults to Groq when both providers are configured', () => {
    expect(resolveEvalConfig({
      GROQ_API_KEY: 'groq-test',
      DEEPINFRA_API_KEY: 'deepinfra-test',
    })).toMatchObject({
      models: ['groq'],
      retrievalEnabled: false,
      retries: 3,
    });
  });

  it('supports an explicit Qwen-plus-Groq comparison without requiring Qwen by default', () => {
    expect(resolveEvalConfig({
      AI_EVAL_MODELS: 'qwen,groq',
      GROQ_API_KEY: 'groq-test',
      DEEPINFRA_API_KEY: 'deepinfra-test',
      AI_EVAL_RETRIEVAL: 'true',
    })).toMatchObject({
      models: ['qwen', 'groq'],
      retrievalEnabled: true,
    });
  });

  it('allows Groq-only evaluation when no DeepInfra key is configured', () => {
    expect(resolveEvalConfig({ GROQ_API_KEY: 'groq-test' }).models).toEqual(['groq']);
  });

  it('rejects explicitly requested providers whose credentials are missing', () => {
    expect(() => resolveEvalConfig({ AI_EVAL_MODELS: 'qwen', GROQ_API_KEY: 'groq-test' }))
      .toThrow('DEEPINFRA_API_KEY is not configured');
    expect(() => resolveEvalConfig({ AI_EVAL_MODELS: 'groq' }))
      .toThrow('GROQ_API_KEY is not configured');
  });

  it('rejects retrieval tests unless Qwen was selected', () => {
    expect(() => resolveEvalConfig({
      GROQ_API_KEY: 'groq-test',
      AI_EVAL_RETRIEVAL: 'true',
    })).toThrow('requires qwen');
  });

  it('validates provider names and retry settings', () => {
    expect(() => resolveEvalConfig({
      GROQ_API_KEY: 'groq-test',
      AI_EVAL_MODELS: 'groq,unknown',
    })).toThrow('Unsupported AI_EVAL_MODELS entry');
    expect(() => resolveEvalConfig({
      GROQ_API_KEY: 'groq-test',
      AI_EVAL_RETRIES: '99',
    })).toThrow('AI_EVAL_RETRIES must be an integer');
  });
});

describe('AI evaluation HTTP retries', () => {
  it('honours the Retry-After header for Groq rate limits', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ message: 'rate limited' }), {
        status: 429,
        headers: { 'retry-after': '3' },
      }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [] }), { status: 200 }));
    const waits: number[] = [];

    const result = await postJsonWithRetry('https://provider.test/chat/completions', 'test-key', {}, {
      fetcher,
      sleep: async (ms: number) => { waits.push(ms); },
      retries: 2,
      retryBaseMs: 100,
    });

    expect(result).toEqual({ choices: [] });
    expect(waits).toEqual([3000]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('honours a provider-supplied rate-limit reset hint when no header is present', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { message: 'Please try again in 6.5s.' },
      }), { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const waits: number[] = [];

    await postJsonWithRetry('https://provider.test/chat/completions', 'test-key', {}, {
      fetcher,
      sleep: async (ms: number) => { waits.push(ms); },
      retries: 1,
      retryBaseMs: 100,
    });

    expect(waits).toEqual([6500]);
  });

  it('does not retry non-transient billing or authentication failures', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      message: 'You need positive balance to do inference.',
    }), { status: 402 }));
    const sleep = vi.fn();

    await expect(postJsonWithRetry('https://provider.test/chat/completions', 'test-key', {}, {
      fetcher,
      sleep,
      retries: 3,
    })).rejects.toThrow('Provider returned HTTP 402');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(sleep).not.toHaveBeenCalled();
  });

  it('redacts credentials from provider-controlled error messages', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { message: 'Bad key gsk_do_not_leak' },
    }), { status: 401 }));

    await expect(postJsonWithRetry('https://provider.test/chat/completions', 'test-key', {}, {
      fetcher,
      retries: 0,
    })).rejects.toThrow('[redacted]');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
});
