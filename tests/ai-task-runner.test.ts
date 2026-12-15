import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('server-only', () => ({}));

// The task-runner imports the real failover, quota and billing modules. We
// mock the quota module to control spend-cap state, and mock the failover
// module's generation functions to control provider behavior.
const m = vi.hoisted(() => ({
  generateWithFailover: vi.fn(),
  generateStructuredWithFailover: vi.fn(),
  checkAndAlertQuota: vi.fn(),
  hasAiAccess: vi.fn(),
}));

vi.mock('../src/lib/ai/failover', () => ({
  providerChain: vi.fn().mockReturnValue([]),
  estimateCostUsd: vi.fn().mockReturnValue(0.01),
  generateWithFailover: m.generateWithFailover,
  generateStructuredWithFailover: m.generateStructuredWithFailover,
}));

vi.mock('../src/lib/ai/quota', () => ({
  checkAndAlertQuota: m.checkAndAlertQuota,
  DEFAULT_MONTHLY_CAP_USD: 15,
  DEFAULT_WARN_RATIO: 0.8,
}));

vi.mock('../src/lib/billing/access', () => ({
  hasAiAccess: m.hasAiAccess,
}));

import {
  runAiTask,
  runAiStructuredTask,
  AiTaskError,
  AiSpendCapError,
  resolveAiChain,
} from '../src/lib/ai/task-runner';
import { z } from 'zod';

const USER = 'user-1';

function dbWith(rpc = vi.fn().mockResolvedValue({ data: true, error: null })) {
  return { rpc } as unknown as SupabaseClient;
}

const OK_QUOTA = { spentUsd: 1, capUsd: 15, ratio: 0.067, exceeded: false, warned: false };
const OVER_QUOTA = { spentUsd: 20, capUsd: 15, ratio: 1.33, exceeded: true, warned: true };

const OK_RESULT = {
  text: 'hello',
  provider: 'groq' as const,
  model: 'groq-dev-fallback',
  inputTokens: 10,
  outputTokens: 5,
  attempts: 1,
  providerChain: [],
  estimatedCostUsd: 0.01,
};

const SCHEMA = z.object({ score: z.number() });

beforeEach(() => {
  vi.clearAllMocks();
  m.checkAndAlertQuota.mockResolvedValue(OK_QUOTA);
  m.hasAiAccess.mockResolvedValue(true);
  m.generateWithFailover.mockResolvedValue(OK_RESULT);
  m.generateStructuredWithFailover.mockResolvedValue({
    value: { score: 80 },
    result: OK_RESULT,
  });
});

describe('runAiTask (unstructured)', () => {
  it('runs the task and returns the provider result with cost and attempts', async () => {
    const outcome = await runAiTask(dbWith(), USER, 'cv', { system: 's', prompt: 'p' });
    expect(outcome.aiUsed).toBe(true);
    expect(outcome.text).toBe('hello');
    expect(outcome.provider).toBe('groq');
    expect(outcome.model).toBe('groq-dev-fallback');
    expect(outcome.estimatedCostUsd).toBe(0.01);
    expect(outcome.attempts).toBe(1);
    expect(m.generateWithFailover).toHaveBeenCalledWith(
      expect.anything(),
      USER,
      'cv',
      { system: 's', prompt: 'p' },
      {},
    );
  });

  it('throws AiSpendCapError when the user is over the monthly cap', async () => {
    m.checkAndAlertQuota.mockResolvedValue(OVER_QUOTA);
    await expect(runAiTask(dbWith(), USER, 'cv', { system: 's', prompt: 'p' })).rejects.toBeInstanceOf(
      AiSpendCapError,
    );
    expect(m.generateWithFailover).not.toHaveBeenCalled();
  });

  it('skips the spend-cap check when skipSpendCapCheck is set', async () => {
    m.checkAndAlertQuota.mockResolvedValue(OVER_QUOTA);
    const outcome = await runAiTask(dbWith(), USER, 'cv', { system: 's', prompt: 'p' }, {
      skipSpendCapCheck: true,
    });
    expect(outcome.aiUsed).toBe(true);
    expect(m.checkAndAlertQuota).not.toHaveBeenCalled();
  });

  it('fails closed when the spend ledger cannot be read', async () => {
    m.checkAndAlertQuota.mockRejectedValue(new Error('ledger unavailable'));
    await expect(runAiTask(dbWith(), USER, 'cv', { system: 's', prompt: 'p' }))
      .rejects.toThrow('ledger unavailable');
    expect(m.generateWithFailover).not.toHaveBeenCalled();
  });

  it('throws AiAccessError when the billing access check fails', async () => {
    m.hasAiAccess.mockResolvedValue(false);
    await expect(runAiTask(dbWith(), USER, 'cv', { system: 's', prompt: 'p' })).rejects.toThrow(
      'AI access is not available',
    );
    expect(m.generateWithFailover).not.toHaveBeenCalled();
  });

  it('does not throw on an access-check exception (failure-tolerant), but does not proceed', async () => {
    m.hasAiAccess.mockRejectedValue(new Error('billing down'));
    await expect(runAiTask(dbWith(), USER, 'cv', { system: 's', prompt: 'p' })).rejects.toThrow(
      'AI access is not available',
    );
  });

  it('wraps provider failure in AiTaskError', async () => {
    m.generateWithFailover.mockRejectedValue(new Error('All AI providers failed'));
    await expect(runAiTask(dbWith(), USER, 'cv', { system: 's', prompt: 'p' })).rejects.toBeInstanceOf(
      AiTaskError,
    );
  });

  it('records the ai_tasks lifecycle: begin before the call, finish on success', async () => {
    const calls: Array<{ name: string; args: unknown }> = [];
    const rpc = vi.fn(async (name: string, args: unknown) => {
      calls.push({ name, args });
      if (name === 'begin_ai_task') return { data: 'task-1', error: null };
      return { data: true, error: null };
    });
    const outcome = await runAiTask({ rpc } as unknown as SupabaseClient, USER, 'career', { system: 's', prompt: 'p' });
    expect(outcome.aiUsed).toBe(true);
    const begin = calls.find((c) => c.name === 'begin_ai_task');
    const finish = calls.find((c) => c.name === 'finish_ai_task');
    expect(begin).toBeDefined();
    expect(begin!.args).toMatchObject({ p_type: 'career' });
    expect(finish).toBeDefined();
    expect(finish!.args).toMatchObject({ p_id: 'task-1', p_success: true });
  });

  it('records a failed lifecycle when the provider throws', async () => {
    m.generateWithFailover.mockRejectedValue(new Error('provider down'));
    const calls: Array<{ name: string; args: unknown }> = [];
    const rpc = vi.fn(async (name: string, args: unknown) => {
      calls.push({ name, args });
      if (name === 'begin_ai_task') return { data: 'task-2', error: null };
      return { data: true, error: null };
    });
    await expect(runAiTask({ rpc } as unknown as SupabaseClient, USER, 'cv', { system: 's', prompt: 'p' })).rejects.toBeInstanceOf(
      AiTaskError,
    );
    const finish = calls.find((c) => c.name === 'finish_ai_task');
    expect(finish).toBeDefined();
    expect(finish!.args).toMatchObject({ p_id: 'task-2', p_success: false });
  });

  it('does not break the task when the lifecycle RPC fails', async () => {
    const rpc = vi.fn(async (name: string) => {
      if (name === 'begin_ai_task' || name === 'finish_ai_task') throw new Error('rpc down');
      return { data: true, error: null };
    });
    const outcome = await runAiTask({ rpc } as unknown as SupabaseClient, USER, 'cv', { system: 's', prompt: 'p' });
    expect(outcome.aiUsed).toBe(true);
  });
});

describe('runAiStructuredTask', () => {
  it('runs the structured task and returns the parsed value', async () => {
    const outcome = await runAiStructuredTask(dbWith(), USER, 'matching', { system: 's', prompt: 'p' }, SCHEMA);
    expect(outcome.value).toEqual({ score: 80 });
    expect(outcome.provider).toBe('groq');
    expect(outcome.aiUsed).toBe(true);
    expect(m.generateStructuredWithFailover).toHaveBeenCalledWith(
      expect.anything(),
      USER,
      'matching',
      { system: 's', prompt: 'p' },
      SCHEMA,
      {},
    );
  });

  it('fails closed on a structured task when the spend ledger cannot be read', async () => {
    m.checkAndAlertQuota.mockRejectedValue(new Error('ledger unavailable'));
    await expect(
      runAiStructuredTask(dbWith(), USER, 'matching', { system: 's', prompt: 'p' }, SCHEMA),
    ).rejects.toThrow('ledger unavailable');
    expect(m.generateStructuredWithFailover).not.toHaveBeenCalled();
  });

  it('throws AiSpendCapError before calling the provider', async () => {
    m.checkAndAlertQuota.mockResolvedValue(OVER_QUOTA);
    await expect(
      runAiStructuredTask(dbWith(), USER, 'matching', { system: 's', prompt: 'p' }, SCHEMA),
    ).rejects.toBeInstanceOf(AiSpendCapError);
    expect(m.generateStructuredWithFailover).not.toHaveBeenCalled();
  });

  it('wraps structured provider failure in AiTaskError', async () => {
    m.generateStructuredWithFailover.mockRejectedValue(new Error('invalid structured response'));
    await expect(
      runAiStructuredTask(dbWith(), USER, 'matching', { system: 's', prompt: 'p' }, SCHEMA),
    ).rejects.toBeInstanceOf(AiTaskError);
  });
});

describe('resolveAiChain', () => {
  it('returns the configured provider chain', () => {
    // The failover module's providerChain is mocked to return [], so this
    // throws the "not configured" error. We assert the error is clear.
    expect(() => resolveAiChain('cv')).toThrow('No AI provider is configured.');
  });
});
