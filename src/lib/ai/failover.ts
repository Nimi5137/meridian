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
  resolveOpenAiCompatibleRequestOptions,
  resolveProviderApiKey,
  isQwenModel,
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
  baseUrl?: string;
  extraBody?: Record<string, unknown>;
  timeoutMs?: number;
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
export function providerChain(task: UsageTask, env: Record<string,string|undefined> = process.env): ProviderConfig[] {
 const defaultProvider=envProvider(env.AI_DEFAULT_PROVIDER,'groq');
 const defaultModel=env.AI_DEFAULT_MODEL?.trim();
 const prefix=`AI_${task.toUpperCase()}`;
 const taskProviderRaw=env[`${prefix}_PROVIDER`];
 const taskProvider=taskProviderRaw?envProvider(taskProviderRaw,defaultProvider):defaultProvider;
 const tiers:Array<'high'|'mid'|'budget'>=['high','mid','budget'];
 const providerFor=(tier:'high'|'mid'|'budget')=>envProvider(env[`${prefix}_${tier.toUpperCase()}_PROVIDER`]??env[tierEnvKeys[tier]],defaultProvider);
 const modelFor=(provider:Provider,tier:'high'|'mid'|'budget')=>{
  const taskTier=env[`${prefix}_${tier.toUpperCase()}_MODEL`]; if(taskTier)return taskTier;
  const globalTier=env[`AI_${tier.toUpperCase()}_MODEL`]; if(globalTier)return globalTier;
  const override=env[`${prefix}_MODEL`]; if(override&&provider===taskProvider)return override;
  const named=env[provider.toUpperCase()+'_MODEL']; if(named)return named;
  if(provider===defaultProvider&&defaultModel)return defaultModel;
  return undefined;
 };
 const baseUrlFor=(provider:Provider,tier:'high'|'mid'|'budget')=>{
  if(provider!=='openai')return undefined;
  return env[`${prefix}_${tier.toUpperCase()}_BASE_URL`]??env[`AI_${tier.toUpperCase()}_BASE_URL`]??(provider===taskProvider?env[`${prefix}_BASE_URL`]:undefined)??env.OPENAI_BASE_URL;
 };
 const chain:ProviderConfig[]=[];
 for(const tier of tiers){
  const provider=providerFor(tier), model=modelFor(provider,tier)?.trim();
  if(!model||!/^[A-Za-z0-9._:/-]{1,160}$/.test(model))continue;
  const baseUrl=baseUrlFor(provider,tier);
  if(isQwenModel(model)&&env.AI_QWEN_ENABLED?.trim().toLowerCase()!=='true')continue;
  const key=resolveProviderApiKey(provider,baseUrl,env,[
   `${prefix}_${tier.toUpperCase()}_API_KEY`,`${prefix}_API_KEY`,
  ]); if(!key)continue;
  const options:ReturnType<typeof resolveOpenAiCompatibleRequestOptions>=provider==='openai'?resolveOpenAiCompatibleRequestOptions(task,model,env):{timeoutMs:30_000};
  const sig=`${provider}/${model}/${baseUrl??''}/${JSON.stringify(options.extraBody??{})}`;
  if(chain.some(x=>`${x.provider}/${x.model}/${x.baseUrl??''}/${JSON.stringify(x.extraBody??{})}`===sig))continue;
  chain.push({provider,model,key,tier,...(baseUrl?{baseUrl}:{}),...options});
  if(chain.length>=3)break;
 }
 if(chain.length===0){
  const model=modelFor(defaultProvider,'mid')?.trim(),baseUrl=baseUrlFor(defaultProvider,'mid');
  const key=resolveProviderApiKey(defaultProvider,baseUrl,env,[`${prefix}_MID_API_KEY`,`${prefix}_API_KEY`]);
  if(model&&key&&(!isQwenModel(model)||env.AI_QWEN_ENABLED?.trim().toLowerCase()==='true')){const options:ReturnType<typeof resolveOpenAiCompatibleRequestOptions>=defaultProvider==='openai'?resolveOpenAiCompatibleRequestOptions(task,model,env):{timeoutMs:30_000};chain.push({provider:defaultProvider,model,key,tier:'mid',...(baseUrl?{baseUrl}:{}),...options});}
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
        adapter = await trackedAdapter(db, task, {
          adapter: new HttpAdapter({ provider: config.provider, model: config.model, key: config.key, baseUrl: config.baseUrl, extraBody: config.extraBody, timeoutMs: config.timeoutMs }),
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
        adapter = await trackedAdapter(db, task, {
          adapter: new HttpAdapter({ provider: config.provider, model: config.model, key: config.key, baseUrl: config.baseUrl, extraBody: config.extraBody, timeoutMs: config.timeoutMs }),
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
        if (!parsed.success) throw new Error('AI provider returned an invalid structured response.');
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
