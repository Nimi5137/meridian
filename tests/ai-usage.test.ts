import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({
  adminClient: () => ({ rpc: m.rpc }),
}));

import { trackedAdapter } from '../src/lib/ai/usage';
import { generateStructured } from '../src/lib/ai/service';
import { z } from 'zod';

const USER = '00000000-0000-4000-8000-000000000001';
const caps = { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false };

function setup(generate = vi.fn().mockResolvedValue({
  text: '{"ok":true}',
  provider: 'groq',
  model: 'test-model',
  inputTokens: 42,
  outputTokens: 3,
})) {
  m.rpc.mockReset()
    .mockResolvedValueOnce({ data: 'usage-id', error: null })
    .mockResolvedValue({ data: true, error: null });
  return {
    rpc: m.rpc,
    config: { adapter: { capabilities: caps, generate }, provider: 'groq' as const, model: 'test-model' },
  };
}

describe('atomic AI usage reservation', () => {
  it('reserves using bounded request estimates and records a successful response', async () => {
    const { rpc, config } = setup();
    const adapter = await trackedAdapter(USER, 'matching', config);
    const result = await adapter.generate({ system: 'system', prompt: 'sensitive content', maxTokens: 50 });
    expect(result.text).toContain('ok');
    expect(rpc).toHaveBeenNthCalledWith(1, 'reserve_ai_usage', {
      p_user_id: USER,
      p_task: 'matching',
      p_provider: 'groq',
      p_model: 'test-model',
      p_input_tokens_estimate: 23,
      p_output_tokens_max: 50,
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'finish_ai_usage_for_user', {
      p_user_id: USER,
      p_id: 'usage-id',
      p_success: true,
      p_input: 42,
      p_output: 3,
    });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('sensitive content');
    await expect(adapter.generate({ system: '', prompt: '' })).rejects.toThrow('already used');
    expect(config.adapter.generate).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('retains the reservation after a provider failure and records no prompt or error text', async () => {
    const { rpc, config } = setup(vi.fn().mockRejectedValue(new Error('sensitive provider error')));
    const adapter = await trackedAdapter(USER, 'cv', config);
    await expect(adapter.generate({ system: '', prompt: 'p' })).rejects.toThrow('sensitive provider error');
    expect(rpc).toHaveBeenLastCalledWith('finish_ai_usage_for_user', {
      p_user_id: USER,
      p_id: 'usage-id',
      p_success: false,
      p_input: null,
      p_output: null,
    });
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('sensitive provider error');
  });

  it('fails closed before provider work when the atomic reservation is unavailable', async () => {
    const { rpc, config } = setup();
    rpc.mockReset().mockResolvedValue({ data: null, error: null });
    const adapter = await trackedAdapter(USER, 'cv', config);
    await expect(adapter.generate({ system: '', prompt: 'p' })).rejects.toThrow('spend cap');
    expect(config.adapter.generate).not.toHaveBeenCalled();
  });

  it('records provider usage even when subsequent schema validation fails', async () => {
    const { rpc, config } = setup();
    const adapter = await trackedAdapter(USER, 'matching', config);
    await expect(generateStructured(adapter, { system: '', prompt: 'p' }, z.object({ ok: z.string() })))
      .rejects.toThrow('invalid structured response');
    expect(rpc).toHaveBeenLastCalledWith('finish_ai_usage_for_user', expect.objectContaining({ p_success: true }));
  });

  it('withholds provider output if completion accounting is unavailable', async () => {
    const { rpc, config } = setup();
    rpc.mockReset()
      .mockResolvedValueOnce({ data: 'usage-id', error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const adapter = await trackedAdapter(USER, 'cv', config);
    await expect(adapter.generate({ system: '', prompt: 'p' })).rejects.toThrow('provider output has been withheld');
  });

  it('uses the reserved maximum when the provider omits or corrupts token counts', async () => {
    const { rpc, config } = setup(vi.fn().mockResolvedValue({
      text: 'ok', provider: 'groq', model: 'test-model', inputTokens: -1, outputTokens: '4',
    }));
    const adapter = await trackedAdapter(USER, 'cv', config);
    await adapter.generate({ system: '', prompt: 'p' });
    expect(rpc).toHaveBeenLastCalledWith('finish_ai_usage_for_user', expect.objectContaining({
      p_input: 1,
      p_output: 2048,
    }));
  });

  it('caps requested output tokens and rejects oversized input before reservation', async () => {
    const { rpc, config } = setup();
    const adapter = await trackedAdapter(USER, 'cv', config);
    await adapter.generate({ system: '', prompt: 'p', maxTokens: 9000 });
    expect(rpc).toHaveBeenCalledWith('reserve_ai_usage', expect.objectContaining({ p_output_tokens_max: 8192 }));
    const second = await trackedAdapter(USER, 'cv', config);
    await expect(second.generate({ system: '', prompt: 'x'.repeat(100_001) })).rejects.toThrow('input reservation limit');
  });
});
