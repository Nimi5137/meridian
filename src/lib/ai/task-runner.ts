/**
 * Unified AI task runner — the integration layer that wires the failover
 * gateway, spend-cap enforcement and access control into every real workflow.
 *
 * Server-only. Each AI-powered action (matching, document generation, profile
 * extraction, Career Agent, interview prep, email drafting) should call
 * {@link runAiTask} instead of reaching for `aiForTask` + `trackedAdapter`
 * directly. This gives every task, uniformly:
 *
 *  - Access control: the billing AI-entitlement check runs first and is
 *    failure-tolerant (a broken billing check never blocks a deterministic
 *    fallback path).
 *  - Spend-cap enforcement: the user's monthly AI spend is checked against the
 *    configurable cap BEFORE the task runs, so over-cap users get a clear
 *    error rather than silently accruing cost.
 *  - Provider failover: the ordered high -> mid -> budget chain is attempted
 *    with bounded retries and exponential backoff; each attempt reserves AI
 *    quota and records its own usage/cost via the existing trackedAdapter.
 *  - Cost accounting: the estimated USD cost of the successful call is
 *    returned so the workflow can record it, and the full attempt trace is
 *    available for observability.
 *
 * There is no mock provider fallback in production: if no provider is
 * configured, or every configured provider fails, the runner throws and the
 * caller decides how to degrade (e.g. matching falls back to a deterministic
 * result; document generation surfaces an error). Mocks live only in tests.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type ZodType } from 'zod';
import {
  generateStructuredWithFailover,
  generateWithFailover,
  providerChain,
  estimateCostUsd,
  type FailoverOptions,
  type FailoverResult,
  type UsageTask,
  type ProviderConfig,
} from './failover';
import { type GenerateRequest, type Provider } from './service';
import { checkAndAlertQuota, DEFAULT_MONTHLY_CAP_USD, type QuotaStatus } from './quota';
import { hasAiAccess } from '@/lib/billing/access';

/** Resolved outcome of a structured or unstructured AI task. */
export interface AiTaskOutcome<T> {
  /** Whether an AI provider actually produced the result. */
  aiUsed: boolean;
  /** The provider/model that produced the result, or 'deterministic'. */
  provider: Provider | 'deterministic';
  /** The model that produced the result, or 'deterministic'. */
  model: string;
  /** The parsed structured value (structured tasks only). */
  value?: T;
  /** The raw text result (unstructured tasks only). */
  text?: string;
  /** Token usage from the successful provider call. */
  inputTokens?: number;
  outputTokens?: number;
  /** Estimated USD cost of the successful call. */
  estimatedCostUsd: number;
  /** Number of provider attempts made (across all providers). */
  attempts: number;
  /** Full provider attempt trace for observability. */
  providerChain: FailoverResult['providerChain'];
  /** Quota status captured at task start. */
  quota: QuotaStatus;
}

/** Error thrown when no AI provider is configured or every provider failed. */
export class AiTaskError extends Error {
  readonly attempts: number;
  readonly providerChain: FailoverResult['providerChain'];
  constructor(message: string, attempts: number, providerChain: FailoverResult['providerChain']) {
    super(message);
    this.name = 'AiTaskError';
    this.attempts = attempts;
    this.providerChain = providerChain;
  }
}

/** Error thrown when the user has exceeded their monthly AI spend cap. */
export class AiSpendCapError extends Error {
  readonly quota: QuotaStatus;
  constructor(quota: QuotaStatus) {
    super(
      `AI usage cap reached (${quota.spentUsd.toFixed(2)} / ${quota.capUsd.toFixed(2)} USD this month).`,
    );
    this.name = 'AiSpendCapError';
    this.quota = quota;
  }
}

export interface RunAiTaskOptions extends FailoverOptions {
  /** Skip the spend-cap pre-check (e.g. for tasks that must always run). */
  skipSpendCapCheck?: boolean;
  /** Skip the billing access check (for tasks gated elsewhere). */
  skipAccessCheck?: boolean;
}

/**
 * Resolve the provider chain for a task, throwing a clear error when no
 * provider is configured. Kept separate so callers can pre-check whether AI
 * is available without paying the cost of a failed generation.
 */
export function resolveAiChain(task: UsageTask): ProviderConfig[] {
  const chain = providerChain(task);
  if (chain.length === 0) throw new Error('No AI provider is configured.');
  return chain;
}

/** Best-effort ai_tasks lifecycle helpers. The ai_tasks table records the
 * high-level task lifecycle (type, status, model, timing, output) alongside
 * the per-call ai_usage_observations records. These are failure-tolerant: a
 * lifecycle write never breaks the AI task itself. */
async function beginAiTaskLifecycle(db: SupabaseClient, task: UsageTask, input: string): Promise<string | null> {
  try {
    const { data } = await db.rpc('begin_ai_task', { p_type: task, p_input: input.slice(0, 20000) });
    return typeof data === 'string' ? data : null;
  } catch {
    return null;
  }
}

async function finishAiTaskLifecycle(
  db: SupabaseClient,
  taskId: string | null,
  success: boolean,
  model: string | null,
  provider: string | null,
  output: string | null,
  error: string | null,
): Promise<void> {
  if (!taskId) return;
  try {
    await db.rpc('finish_ai_task', {
      p_id: taskId,
      p_success: success,
      p_model: model,
      p_provider: provider,
      p_output: output?.slice(0, 20000) ?? null,
      p_error: error?.slice(0, 1000) ?? null,
    });
  } catch {
    // Lifecycle recording is best-effort.
  }
}

/**
 * Run an unstructured AI task through the failover gateway with spend-cap
 * and access enforcement. Returns the successful result, or throws
 * {@link AiSpendCapError} / {@link AiTaskError}.
 *
 * The caller decides how to degrade on {@link AiTaskError} (e.g. matching
 * falls back to a deterministic result).
 */
export async function runAiTask(
  db: SupabaseClient,
  userId: string,
  task: UsageTask,
  request: GenerateRequest,
  options: RunAiTaskOptions = {},
): Promise<AiTaskOutcome<undefined>> {
  const quota: QuotaStatus = options.skipSpendCapCheck
    ? { spentUsd: 0, capUsd: DEFAULT_MONTHLY_CAP_USD, ratio: 0, exceeded: false, warned: false }
    : await checkAndAlertQuota(db, userId);
  if (quota.exceeded) throw new AiSpendCapError(quota);

  if (!options.skipAccessCheck) {
    // Failure-tolerant: a broken billing check never blocks the task.
    let access = false;
    try {
      access = await hasAiAccess(db, userId);
    } catch {
      access = false;
    }
    if (!access) {
      const err = new Error('AI access is not available for this user.');
      (err as Error & { name: string }).name = 'AiAccessError';
      throw err;
    }
  }

  const taskId = await beginAiTaskLifecycle(db, task, request.prompt ?? '');
  let result: FailoverResult;
  try {
    result = await generateWithFailover(db, task, request, options);
  } catch (error) {
    await finishAiTaskLifecycle(db, taskId, false, null, null, null, error instanceof Error ? error.message : 'AI task failed.');
    if (error instanceof AiTaskError) throw error;
    throw new AiTaskError(
      error instanceof Error ? error.message : 'AI task failed.',
      0,
      [],
    );
  }

  await finishAiTaskLifecycle(db, taskId, true, result.model, result.provider, result.text ?? null, null);

  return {
    aiUsed: true,
    provider: result.provider,
    model: result.model,
    text: result.text,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    estimatedCostUsd: result.estimatedCostUsd,
    attempts: result.attempts,
    providerChain: result.providerChain,
    quota,
  };
}

/**
 * Run a structured AI task through the failover gateway with spend-cap and
 * access enforcement. Parses and validates the provider output against the
 * supplied Zod schema before returning. Throws {@link AiSpendCapError} /
 * {@link AiTaskError} on failure.
 */
export async function runAiStructuredTask<T>(
  db: SupabaseClient,
  userId: string,
  task: UsageTask,
  request: GenerateRequest,
  schema: ZodType<T>,
  options: RunAiTaskOptions = {},
): Promise<AiTaskOutcome<T>> {
  const quota: QuotaStatus = options.skipSpendCapCheck
    ? { spentUsd: 0, capUsd: DEFAULT_MONTHLY_CAP_USD, ratio: 0, exceeded: false, warned: false }
    : await checkAndAlertQuota(db, userId);
  if (quota.exceeded) throw new AiSpendCapError(quota);

  if (!options.skipAccessCheck) {
    let access = false;
    try {
      access = await hasAiAccess(db, userId);
    } catch {
      access = false;
    }
    if (!access) {
      const err = new Error('AI access is not available for this user.');
      (err as Error & { name: string }).name = 'AiAccessError';
      throw err;
    }
  }

  const taskId = await beginAiTaskLifecycle(db, task, request.prompt ?? '');
  let parsed: { value: T; result: FailoverResult };
  try {
    parsed = await generateStructuredWithFailover(db, task, request, schema, options);
  } catch (error) {
    await finishAiTaskLifecycle(db, taskId, false, null, null, null, error instanceof Error ? error.message : 'AI structured task failed.');
    throw new AiTaskError(
      error instanceof Error ? error.message : 'AI structured task failed.',
      0,
      [],
    );
  }

  await finishAiTaskLifecycle(db, taskId, true, parsed.result.model, parsed.result.provider, JSON.stringify(parsed.value) ?? null, null);

  return {
    aiUsed: true,
    provider: parsed.result.provider,
    model: parsed.result.model,
    value: parsed.value,
    inputTokens: parsed.result.inputTokens,
    outputTokens: parsed.result.outputTokens,
    estimatedCostUsd: parsed.result.estimatedCostUsd,
    attempts: parsed.result.attempts,
    providerChain: parsed.result.providerChain,
    quota,
  };
}

/** Re-export for callers that want to record cost without re-importing. */
export { estimateCostUsd };


/**
 * Enforce the standard user entitlement and spend gate for non-generation
 * operations such as embeddings or reranking. The callback must also use
 * trackedAiOperation so provider usage is committed before results are used.
 */
export async function runAiOperation<T>(
 db:SupabaseClient,
 userId:string,
 operation:()=>Promise<T>,
 options:RunAiTaskOptions={},
):Promise<T> {
 const quota:QuotaStatus=options.skipSpendCapCheck
  ? {spentUsd:0,capUsd:DEFAULT_MONTHLY_CAP_USD,ratio:0,exceeded:false,warned:false}
  : await checkAndAlertQuota(db,userId);
 if(quota.exceeded) throw new AiSpendCapError(quota);
 if(!options.skipAccessCheck) {
  let access=false;
  try { access=await hasAiAccess(db,userId); } catch { access=false; }
  if(!access) {
   const err=new Error('AI access is not available for this user.');
   (err as Error & {name:string}).name='AiAccessError';
   throw err;
  }
 }
 return operation();
}
