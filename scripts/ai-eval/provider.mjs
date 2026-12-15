const MODEL_NAMES = new Set(['groq', 'qwen']);

function integerSetting(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw == null || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

/**
 * Resolve an explicit evaluation run.
 * Groq is the default comparator whenever its key is present; Qwen can be
 * selected alone or alongside Groq with AI_EVAL_MODELS=qwen,groq.
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveEvalConfig(env = process.env) {
  const qwenKey = env.DEEPINFRA_API_KEY?.trim();
  const groqKey = env.GROQ_API_KEY?.trim();
  const rawModels = env.AI_EVAL_MODELS?.trim();
  const requested = rawModels
    ? rawModels.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean)
    : groqKey
      ? ['groq']
      : qwenKey
        ? ['qwen']
        : [];

  if (requested.length === 0) {
    throw new Error('No evaluation provider is available. Configure GROQ_API_KEY or DEEPINFRA_API_KEY.');
  }

  const models = [...new Set(requested)];
  for (const name of models) {
    if (!MODEL_NAMES.has(name)) {
      throw new Error(`Unsupported AI_EVAL_MODELS entry "${name}". Use groq, qwen, or both.`);
    }
    if (name === 'groq' && !groqKey) {
      throw new Error('AI_EVAL_MODELS includes groq but GROQ_API_KEY is not configured.');
    }
    if (name === 'qwen' && !qwenKey) {
      throw new Error('AI_EVAL_MODELS includes qwen but DEEPINFRA_API_KEY is not configured.');
    }
  }

  const retries = integerSetting(env, 'AI_EVAL_RETRIES', 3, 0, 5);
  const retryBaseMs = integerSetting(env, 'AI_EVAL_RETRY_BASE_MS', 1200, 100, 30_000);
  const retrievalEnabled = env.AI_EVAL_RETRIEVAL?.trim().toLowerCase() === 'true';
  if (retrievalEnabled && !models.includes('qwen')) {
    throw new Error('AI_EVAL_RETRIEVAL=true requires qwen in AI_EVAL_MODELS.');
  }

  return { models, retries, retryBaseMs, retrievalEnabled };
}

function providerRetryDelay(response, payload, attempt, retryBaseMs) {
  const header = response.headers.get('retry-after');
  if (header) {
    const seconds = Number(header);
    const headerDelay = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(header) - Date.now();
    if (Number.isFinite(headerDelay) && headerDelay > 0) {
      return Math.min(120_000, Math.ceil(headerDelay));
    }
  }

  const message = payload?.error?.message ?? payload?.message ?? '';
  const providerHint = String(message).match(/try again in\s+(\d+(?:\.\d+)?)\s*s/i);
  if (response.status === 429 && providerHint) {
    return Math.min(120_000, Math.ceil(Number(providerHint[1]) * 1000));
  }
  const backoff = retryBaseMs * (2 ** attempt);
  return Math.min(120_000, response.status === 429 ? Math.max(15_000, backoff) : backoff);
}

function safeProviderMessage(payload) {
  const message = payload?.error?.message ?? payload?.message ?? payload?.error ?? 'unknown provider error';
  return String(message)
    .replace(/Bearer\\s+[^\\s]+/gi, 'Bearer [redacted]')
    .replace(/gsk_[A-Za-z0-9_-]+/g, '[redacted]')
    .replace(/\\s+/g, ' ')
    .slice(0, 300);
}

/**
 * OpenAI-compatible JSON POST with bounded retry for network errors, 408,
 * 429 and 5xx responses. Authentication/configuration failures are never
 * retried. Retry-After and provider-supplied rate-limit reset hints are
 * honoured to avoid repeatedly hitting Groq's token-per-minute limit.
 */
export async function postJsonWithRetry(url, key, body, options = {}) {
  const fetcher = options.fetcher ?? globalThis.fetch;
  const wait = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const retries = options.retries ?? 3;
  const retryBaseMs = options.retryBaseMs ?? 1200;
  const timeoutMs = options.timeoutMs ?? 180_000;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let response;
    try {
      response = await fetcher(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
    } catch {
      if (attempt >= retries) {
        throw new Error('Provider request could not be completed after bounded retries.');
      }
      await wait(Math.min(120_000, retryBaseMs * (2 ** attempt)));
      continue;
    }

    const raw = await response.text();
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      if (response.ok) throw new Error(`Provider returned non-JSON HTTP ${response.status}.`);
      payload = { message: raw.slice(0, 300) };
    }

    if (!response.ok) {
      const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      if (retryable && attempt < retries) {
        await wait(providerRetryDelay(response, payload, attempt, retryBaseMs));
        continue;
      }
      throw new Error(`Provider returned HTTP ${response.status}: ${safeProviderMessage(payload)}`);
    }

    return payload;
  }

  throw new Error('Provider request exhausted its retry budget.');
}
