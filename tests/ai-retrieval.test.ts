import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  runOperation: vi.fn(async (_db: unknown, _userId: string, operation: () => Promise<unknown>) => operation()),
  trackOperation: vi.fn(async (
    _db: unknown,
    _task: string,
    _config: unknown,
    operation: () => Promise<{ value: unknown; inputTokens: number; outputTokens: number }>,
  ) => (await operation()).value),
}));
vi.mock('../src/lib/ai/task-runner', () => ({ runAiOperation: mocks.runOperation }));
vi.mock('../src/lib/ai/usage', () => ({ trackedAiOperation: mocks.trackOperation }));

import { embedTexts, rerankDocuments } from '../src/lib/ai/retrieval';

const db = {} as SupabaseClient;

beforeEach(() => {
  process.env.AI_QWEN_ENABLED = 'true';
  process.env.AI_EMBEDDING_MODEL = 'Qwen/Qwen3-Embedding-4B';
  process.env.AI_EMBEDDING_BASE_URL = 'https://vectors.example/v1';
  process.env.AI_EMBEDDING_API_KEY = 'test-secret';
  process.env.AI_RERANKER_MODEL = 'Qwen/Qwen3-Reranker-4B';
  process.env.AI_RERANKER_BASE_URL = 'https://rerank.example/v1';
  process.env.AI_RERANKER_API_KEY = 'test-secret';
  vi.stubGlobal('fetch', vi.fn());
  mocks.runOperation.mockClear();
  mocks.trackOperation.mockClear();
});
afterEach(() => {
  delete process.env.AI_QWEN_ENABLED;
  delete process.env.AI_EMBEDDING_MODEL;
  delete process.env.AI_EMBEDDING_BASE_URL;
  delete process.env.AI_EMBEDDING_API_KEY;
  delete process.env.AI_RERANKER_MODEL;
  delete process.env.AI_RERANKER_BASE_URL;
  delete process.env.AI_RERANKER_API_KEY;
  vi.unstubAllGlobals();
});

describe('open-model retrieval adapters', () => {
  it('returns embeddings in request order and L2-normalises vectors', async () => {
    const fetcher = vi.mocked(fetch);
    fetcher.mockResolvedValue(new Response(JSON.stringify({
      data: [
        { index: 1, embedding: [0, 3] },
        { index: 0, embedding: [3, 4] },
      ],
      usage: { total_tokens: 9 },
    })));
    const result = await embedTexts(db, 'user-1', ['profile one', 'profile two'], { inputType: 'document' });
    expect(result).toHaveLength(2);
    expect(result[0][0]).toBeCloseTo(0.6, 6);
    expect(result[0][1]).toBeCloseTo(0.8, 6);
    expect(result[1][0]).toBeCloseTo(0, 6);
    expect(result[1][1]).toBeCloseTo(1, 6);
    expect(fetcher.mock.calls[0][0]).toBe('https://vectors.example/v1/embeddings');
    expect(mocks.trackOperation).toHaveBeenCalledWith(
      db,
      'matching',
      { provider: 'openai', model: 'Qwen/Qwen3-Embedding-4B' },
      expect.any(Function),
    );
  });

  it('adds a Qwen retrieval instruction to query embeddings', async () => {
    const fetcher = vi.mocked(fetch);
    fetcher.mockResolvedValue(new Response(JSON.stringify({
      data: [{ index: 0, embedding: [1, 0] }],
      usage: { prompt_tokens: 3 },
    })));
    await embedTexts(db, 'user-1', ['senior product designer'], { inputType: 'query' });
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body.input[0]).toContain('Instruct: Given a candidate career profile');
    expect(body.input[0]).toContain('Query: senior product designer');
  });

  it('reranks a shortlist and returns the original documents, not provider echoes', async () => {
    const fetcher = vi.mocked(fetch);
    fetcher.mockResolvedValue(new Response(JSON.stringify({
      results: [
        { index: 1, relevance_score: 0.9 },
        { index: 0, relevance_score: 0.3 },
      ],
      usage: { total_tokens: 45 },
    })));
    const docs = [
      { id: 'a', text: 'Junior designer role', protectedField: 'kept-a' },
      { id: 'b', text: 'Senior designer role', protectedField: 'kept-b' },
    ];
    const result = await rerankDocuments(db, 'user-1', 'senior designer', docs, 2);
    expect(result.map(item => item.document.id)).toEqual(['b', 'a']);
    expect(result[0].document.protectedField).toBe('kept-b');
    expect(fetcher.mock.calls[0][0]).toBe('https://rerank.example/v1/rerank');
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body).toMatchObject({ model: 'Qwen/Qwen3-Reranker-4B', top_n: 2, return_documents: false });
  });

  it('rejects embeddings without provider-reported token usage', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      data: [{ index: 0, embedding: [1, 0] }],
    })));
    await expect(embedTexts(db, 'user-1', ['profile'], { inputType: 'document' }))
      .rejects.toThrow('not metered');
  });

  it('blocks Qwen retrieval when the explicit enable switch is off', async () => {
    process.env.AI_QWEN_ENABLED = 'false';
    await expect(embedTexts(db, 'user-1', ['profile'], { inputType: 'document' }))
      .rejects.toThrow('Qwen inference is disabled');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('requires an explicit dedicated base URL for retrieval models', async () => {
    delete process.env.AI_EMBEDDING_BASE_URL;
    await expect(embedTexts(db, 'user-1', ['profile'], { inputType: 'document' }))
      .rejects.toThrow('explicit OpenAI-compatible base URL');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects duplicate or out-of-range reranker indices', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({
      results: [
        { index: 0, relevance_score: 0.8 },
        { index: 0, relevance_score: 0.7 },
      ],
      usage: { total_tokens: 12 },
    })));
    await expect(rerankDocuments(db, 'user-1', 'designer', [{ id: 'a', text: 'Designer' }], 1))
      .rejects.toThrow('duplicate or out-of-range');
  });
});
