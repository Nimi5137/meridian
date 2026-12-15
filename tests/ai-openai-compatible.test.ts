import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveOpenAiCompatibleBaseUrl } from '../src/lib/ai/openai-compatible';
import { HttpAdapter } from '../src/lib/ai/service';

vi.mock('server-only', () => ({}));

afterEach(() => {
  delete process.env.OPENAI_STRUCTURED_OUTPUT_MODE;
  vi.unstubAllGlobals();
});

describe('OpenAI-compatible inference transport', () => {
  it('normalises and preserves private vLLM/SGLang API prefixes', () => {
    expect(resolveOpenAiCompatibleBaseUrl('https://gpu.example.net')).toBe('https://gpu.example.net/v1');
    expect(resolveOpenAiCompatibleBaseUrl('https://gpu.example.net/proxy/v1/')).toBe('https://gpu.example.net/proxy/v1');
  });

  it.each([
    'ftp://gpu.example.net/v1',
    'https://user:password@gpu.example.net/v1',
    'https://gpu.example.net/v1?token=secret',
    'not a URL',
  ])('rejects unsafe or invalid endpoint %s', (url) => {
    expect(() => resolveOpenAiCompatibleBaseUrl(url)).toThrow();
  });

  it('uses the configured compatible server for chat completions and emits a strict JSON schema', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
      usage: { prompt_tokens: 4, completion_tokens: 2 },
    })));
    vi.stubGlobal('fetch', fetcher);
    const adapter = new HttpAdapter({
      provider: 'openai',
      model: 'Qwen/Qwen4-35B-A3B',
      key: 'server-secret',
      baseUrl: 'https://inference.example/v1',
    });
    const result = await adapter.generate({
      system: 'Return data',
      prompt: 'test',
      schemaName: 'health_check',
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
    });
    expect(result.text).toBe('{"ok":true}');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toBe('https://inference.example/v1/chat/completions');
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body.model).toBe('Qwen/Qwen4-35B-A3B');
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'health_check',
        strict: true,
        schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
      },
    });
    expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
  });

  it('allows endpoint-specific JSON object mode when constrained schemas are unsupported', async () => {
    process.env.OPENAI_STRUCTURED_OUTPUT_MODE = 'json_object';
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
      usage: { prompt_tokens: 4, completion_tokens: 2 },
    })));
    const adapter = new HttpAdapter({
      provider: 'openai',
      model: 'Qwen/Qwen4-35B-A3B',
      key: 'secret',
      baseUrl: 'https://inference.example/v1',
    }, fetcher);
    await adapter.generate({ system: '', prompt: '', jsonSchema: { type: 'object' } });
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body.response_format).toEqual({ type: 'json_object' });
  });
});
