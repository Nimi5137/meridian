/**
 * AI provider failover, retry and cost estimation.
 *
 * Server-only. Wraps the existing AI gateway so a task can run across an
 * ordered chain of providers: a high-tier primary, a mid-tier secondary and
 * a budget fallback. Each attempt reserves AI quota (via the existing
 * `trackedAdapter`) and records its own usage/cost, so fallback attempts are
 * accounted for rather than silently free.
 *
 * Transient failures are retried with bounded exponential backoff; hard
 * failures (auth, invalid request, blocked content) move straight to the next
 * provider. All provider/model choices are configurable via env; the cost
 * estimate uses config-stored pricing (overridable by env) so spend can be
 * tuned without code changes.
 */
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type ZodType } from 'zod';
import {
  HttpAdapter,
  type Adapter,
  type GenerateRequest,
  type GenerateResult,
  type Provider,
  toStructuredJsonSchema,
} from './service';
import { trackedAdapter } from './usage';

/** Tasks eligible for the tracked AI gateway (matches trackedAdapter and the
 * ai_usage_observations task CHECK constraint). */
export type UsageTask =
  | 'extraction'
  | 'matching'
  | 'cv'
  | 'cover_letter'
  | 'interview'
  | 'career'
  | 'readiness'
  | 'email';

export interface ProviderConfig {
  provider: Provider;
  model: string;
  key: string;
  tier: 'high' | 'mid' | 'budget';
}

/** Pricing per million tokens (USD). Env-overridable; defaults match the seed. */
export interface Pricing {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

const DEFAULT_PRICING: Record<string, Pricing> = {
  'anthropic/claude-sonnet-4': { inputUsdPerMillion: 3, outputUsdPerMillion: 15 },
  'anthropic/claude-haiku-4': { inputUsdPerMillion: 1, outputUsdPerMillion: 5 },
  'openai/gpt-5': { inputUsdPerMillion: 2, outputUsdPerMillion: 10 },
  'openai/gpt-5-mini': { inputUsdPerMillion: 0.4, outputUsdPerMillion: 2 },
  'google/gemini-2.5-flash': { inputUsdPerMillion: 0.3, outputUsdPerMillion: 2.5 },
  'groq/groq-dev-fallback': { inputUsdPerMillion: 0.5, outputUsdPerMillion: 3 },
  'groq/openai/gpt-oss-20b': { inputUsdPerMillion: 0.17, outputUsdPerMillion: 0.36 },
};

const tierEnvKeys = {
  high: 'AI_HIGH_TIER',
  mid: 'AI_MID_TIER',
  budget: 'AI_BUDGET_TIER',
} as const;

function envProvider(raw: string | undefined, fallback: Provider): Provider {
  if (!raw) return fallback;
  const value = raw.trim().toLowerCase();
  if (value === 'anthropic' || value === 'openai' || value === 'google' || value === 'groq') return value;
  return fallback;
}

/**
 * Resolve an ordered provider chain for a task: high -> mid -> budget.
 * Providers that are not configured (no key/model) are skipped. If no chain
 * can be built the gateway throws rather than silently degrading.
 */
export function providerChain(task: UsageTask, env: Record<string, string | undefined> = process.env): ProviderConfig[] {
  const defaultProvider = envProvider(env.AI_DEFAULT_PROVIDER, 'groq');
  const defaultModel = env.AI_DEFAULT_MODEL?.trim();
  const taskPrefix = 'AI_' + task.toUpperCase();
  const taskProviderValue = env[taskPrefix + '_PROVIDER']?.trim();
  const taskProvider = taskProviderValue
    ? envProvider(taskProviderValue, defaultProvider)
    : defaultProvider;
  const taskModel = env[taskPrefix + '_MODEL']?.trim();
  const tierOrder: Array<'high' | 'mid' | 'budget'> = ['high', 'mid', 'budget'];
  const candidates = tierOrder.map((tier) => ({
    tier,
    provider: envProvider(env[tierEnvKeys[tier]], defaultProvider),
  }));

  // An explicit task provider/model is the preferred provider for that task.
  // Keep the remaining configured tiers as fallbacks in their original order.
  if (taskProviderValue || taskModel) {
    const selectedIndex = candidates.findIndex((candidate) => candidate.provider === taskProvider);
    if (selectedIndex >= 0) {
      const [selected] = candidates.splice(selectedIndex, 1);
      candidates.unshift(selected);
    } else {
      candidates.unshift({ tier: 'high', provider: taskProvider });
    }
  }

  const modelFor = (provider: Provider): string | undefined => {
    // A task-specific model belongs only to that task's selected provider.
    // Applying it to every tier can send one provider's model name to another
    // provider and make an otherwise healthy fallback unusable.
    if (provider === taskProvider && taskModel) return taskModel;
    const named = env[provider.toUpperCase() + '_MODEL'];
    if (named) return named;
    if (provider === defaultProvider && defaultModel) return defaultModel;
    return undefined;
  };

  const chain: ProviderConfig[] = [];
  for (const { tier, provider } of candidates) {
    const model = modelFor(provider);
    if (!model || !/^[A-Za-z0-9._:/-]{1,160}$/.test(model)) continue;
    const key = env[provider.toUpperCase() + '_API_KEY']?.trim();
    if (!key) continue;
    const sig = provider + '/' + model;
    if (chain.some((candidate) => candidate.provider + '/' + candidate.model === sig)) continue;
    chain.push({ provider, model, key, tier });
    if (chain.length >= 3) break;
  }
  // Guarantee the default provider is present if configured, at the front if
  // not already included, so a single configured provider still works.
  if (chain.length === 0) {
    const model = modelFor(defaultProvider);
    const key = env[defaultProvider.toUpperCase() + '_API_KEY']?.trim();
    if (model && key) chain.push({ provider: defaultProvider, model, key, tier: 'mid' });
  }
  return chain;
}

/** Load the active price that the database will use for cost accounting. */
async function loadActiveModelPricing(db: SupabaseClient, provider: Provider, model: string): Promise<Pricing> {
  const { data, error } = await db
    .from('active_ai_models')
    .select('input_usd_per_million,output_usd_per_million')
    .eq('provider', provider)
    .eq('model', model)
    .maybeSingle();
  if (error || !data) {
    throw new Error(`AI pricing is not configured for ${provider}/${model}. Ask an administrator to configure this model before using it.`);
  }
  const row = data as { input_usd_per_million?: unknown; output_usd_per_million?: unknown };
  if (row.input_usd_per_million == null || row.output_usd_per_million == null) {
    throw new Error(`AI pricing is incomplete for ${provider}/${model}.`);
  }
  const inputUsdPerMillion = Number(row.input_usd_per_million);
  const outputUsdPerMillion = Number(row.output_usd_per_million);
  if (!Number.isFinite(inputUsdPerMillion) || inputUsdPerMillion < 0 ||
      !Number.isFinite(outputUsdPerMillion) || outputUsdPerMillion < 0) {
    throw new Error(`AI pricing is invalid for ${provider}/${model}.`);
  }
  return { inputUsdPerMillion, outputUsdPerMillion };
}

/** Estimate the USD cost of a provider call. Unknown models never default to zero. */
export function estimateCostUsd(
  provider: Provider,
  model: string,
  inputTokens: number,
  outputTokens: number,
  pricing: Pricing | undefined = undefined,
): number {
  const p = pricing ?? DEFAULT_PRICING[`${provider}/${model}`];
  if (!p || !Number.isFinite(p.inputUsdPerMillion) || p.inputUsdPerMillion < 0 ||
      !Number.isFinite(p.outputUsdPerMillion) || p.outputUsdPerMillion < 0) {
    throw new Error(`AI pricing is not configured for ${provider}/${model}.`);
  }
  const input = Math.max(0, Number.isFinite(inputTokens) ? inputTokens : 0);
  const output = Math.max(0, Number.isFinite(outputTokens) ? outputTokens : 0);
  return (p.inputUsdPerMillion * input + p.outputUsdPerMillion * output) / 1_000_000;
}

export interface FailoverOptions {
  /** Max attempts per provider (retry). Default 2. */
  attemptsPerProvider?: number;
  /** Max distinct providers tried. Default 3. */
  maxProviders?: number;
  /** Backoff base in ms. Default 400. */
  backoffBaseMs?: number;
  /** Abort the whole chain on this error code (e.g. rate limit at all providers). */
  abortOn?: string[];
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });
}

/** True for transient errors worth retrying (timeouts, 5xx, rate limits). */
function isTransient(message: string): boolean {
  return /timed out|could not be reached|HTTP 429|HTTP 5\d\d|rate limit|overloaded|network|ECONN|ETIMEDOUT/i.test(message);
}

export interface FailoverResult extends GenerateResult {
  attempts: number;
  providerChain: Array<{ provider: Provider; model: string; tier: 'high' | 'mid' | 'budget'; attempted: boolean; succeeded: boolean; error?: string }>;
  estimatedCostUsd: number;
}

/**
 * Generate (optionally structured) output, trying each provider in the chain
 * with bounded retry and backoff, recording per-attempt usage and cost.
 * Returns the successful result together with the full attempt trace.
 */
export async function generateWithFailover(
  db: SupabaseClient,
  userId: string,
  task: UsageTask,
  request: GenerateRequest,
  options: FailoverOptions = {},
): Promise<FailoverResult> {
  const chain = providerChain(task);
  if (chain.length === 0) throw new Error('No AI provider is configured.');
  const attemptsPerProvider = Math.min(Math.max(1, options.attemptsPerProvider ?? 2), 3);
  const maxProviders = Math.min(Math.max(1, options.maxProviders ?? 3), chain.length);
  const backoffBaseMs = Math.min(Math.max(0, options.backoffBaseMs ?? 400), 8000);
  const abortOn = options.abortOn ?? [];
  const controller = new AbortController();

  const trace = chain.slice(0, maxProviders).map((c) => ({
    provider: c.provider,
    model: c.model,
    tier: c.tier,
    attempted: false,
    succeeded: false,
  }));

  let lastError: string | null = null;
  let attemptCount = 0;

  for (let i = 0; i < trace.length; i += 1) {
    const step = trace[i];
    const config = chain[i];
    for (let a = 0; a < attemptsPerProvider; a += 1) {
      if (abortOn.some((code) => lastError && lastError.includes(code))) break;
      let pricing: Pricing;
      try {
        pricing = await loadActiveModelPricing(db, config.provider, config.model);
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'AI pricing configuration is unavailable.';
        break;
      }
      step.attempted = true;
      attemptCount += 1;
      let adapter: Adapter | undefined;
      try {
        adapter = await trackedAdapter(userId, task, {
          adapter: new HttpAdapter({ provider: config.provider, model: config.model, key: config.key }),
          provider: config.provider,
          model: config.model,
        });
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'AI usage reservation failed';
        if (!isTransient(lastError) || a >= attemptsPerProvider - 1) break;
        await sleep(backoffBaseMs * 2 ** a, controller.signal);
        continue;
      }
      try {
        const result = await adapter.generate(request);
        if (result.provider !== config.provider || result.model !== config.model) {
          throw new Error('AI provider returned a model that does not match the priced configuration.');
        }
        const cost = estimateCostUsd(result.provider, result.model, result.inputTokens ?? 0, result.outputTokens ?? 0, pricing);
        step.succeeded = true;
        return { ...result, attempts: attemptCount, providerChain: trace, estimatedCostUsd: cost };
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'AI provider call failed';
        if (!isTransient(lastError) || a >= attemptsPerProvider - 1) break;
        await sleep(backoffBaseMs * 2 ** a, controller.signal);
      }
    }
    if (abortOn.some((code) => lastError && lastError.includes(code))) break;
  }

  throw new Error(`All AI providers failed: ${lastError ?? 'unknown error'}`);
}

/**
 * Structured variant of {@link generateWithFailover}. Parses and validates the
 * provider output against the supplied Zod schema before returning.
 */
export async function generateStructuredWithFailover<T>(
  db: SupabaseClient,
  userId: string,
  task: UsageTask,
  request: GenerateRequest,
  schema: ZodType<T>,
  options: FailoverOptions = {},
): Promise<{ value: T; result: FailoverResult }> {
  const chain = providerChain(task);
  if (chain.length === 0) throw new Error('No AI provider is configured.');
  const attemptsPerProvider = Math.min(Math.max(1, options.attemptsPerProvider ?? 2), 3);
  const maxProviders = Math.min(Math.max(1, options.maxProviders ?? 3), chain.length);
  const backoffBaseMs = Math.min(Math.max(0, options.backoffBaseMs ?? 400), 8000);
  const trace = chain.slice(0, maxProviders).map((c) => ({
    provider: c.provider,
    model: c.model,
    tier: c.tier,
    attempted: false,
    succeeded: false,
  }));
  let lastError: string | null = null;
  let attemptCount = 0;
  const jsonSchema = toStructuredJsonSchema(schema);
  const suffixed: GenerateRequest = {
    ...request,
    system: `${request.system}\nReturn only a valid JSON object that exactly follows the supplied schema. Do not include markdown or extra fields.`,
    jsonSchema,
    schemaName: request.schemaName || `${task}_structured_response`,
  };

  for (let i = 0; i < trace.length; i += 1) {
    const step = trace[i];
    const config = chain[i];
    for (let a = 0; a < attemptsPerProvider; a += 1) {
      let pricing: Pricing;
      try {
        pricing = await loadActiveModelPricing(db, config.provider, config.model);
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'AI pricing configuration is unavailable.';
        break;
      }
      step.attempted = true;
      attemptCount += 1;
      let adapter: Adapter | undefined;
      try {
        adapter = await trackedAdapter(userId, task, {
          adapter: new HttpAdapter({ provider: config.provider, model: config.model, key: config.key }),
          provider: config.provider,
          model: config.model,
        });
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'AI usage reservation failed';
        if (!isTransient(lastError) || a >= attemptsPerProvider - 1) break;
        await sleep(backoffBaseMs * 2 ** a, new AbortController().signal);
        continue;
      }
      try {
        const result = await adapter.generate(suffixed);
        let json: unknown;
        try {
          json = JSON.parse(result.text);
        } catch {
          throw new Error('AI provider returned invalid JSON.');
        }
        const parsed = schema.safeParse(json);
        if (!parsed.success) {
          // Persist only schema paths and issue codes, never generated text or
          // candidate data, so failed generations become diagnosable.
          const details = parsed.error.issues
            .map((issue) => `${issue.path.length ? issue.path.map(String).join('.') : '$'}:${issue.code}`)
            .slice(0, 8)
            .join(', ');
          throw new Error(`AI provider returned an invalid structured response${details ? ` (${details})` : ''}.`);
        }
        if (result.provider !== config.provider || result.model !== config.model) {
          throw new Error('AI provider returned a model that does not match the priced configuration.');
        }
        const cost = estimateCostUsd(result.provider, result.model, result.inputTokens ?? 0, result.outputTokens ?? 0, pricing);
        step.succeeded = true;
        return { value: parsed.data, result: { ...result, attempts: attemptCount, providerChain: trace, estimatedCostUsd: cost } };
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'AI provider call failed';
        if (!isTransient(lastError) || a >= attemptsPerProvider - 1) break;
        await sleep(backoffBaseMs * 2 ** a, new AbortController().signal);
      }
    }
  }

  throw new Error(`All AI providers failed: ${lastError ?? 'unknown error'}`);
}
