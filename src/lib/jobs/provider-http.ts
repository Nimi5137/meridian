/**
 * Mission012 Phase 3 — shared HTTP transport helpers for global pilot adapters.
 *
 * Provider-specific adapters (JobTech, USAJOBS, NAV) share a small, hardened
 * transport layer instead of each re-implementing bounded reads, retries and
 * credential hygiene:
 *
 *  - bounded streaming response reads (an oversized response is cancelled
 *    before it is fully buffered, never silently truncated);
 *  - bounded retries with backoff for transient failures only (429, 5xx,
 *    network errors, timeouts). Permanent failures (400/401/403/404/422)
 *    are never retried;
 *  - credential redaction: secret values (API keys, bearer tokens, contact
 *    emails) are stripped from every error message before it is thrown or
 *    logged, so credentials never leak into logs or error surfaces.
 *
 * The transport is always injectable (`typeof fetch`) so every adapter is
 * fully testable with mocked responses and no network access.
 */

/** An error raised by a provider HTTP interaction, carrying the HTTP status. */
export class ProviderHttpError extends Error {
  readonly status: number;
  readonly provider: string;
  /** Whether the failure is transient and safe to retry. */
  readonly retryable: boolean;

  constructor(provider: string, message: string, status: number, retryable: boolean) {
    super(`${provider}: ${message}`);
    this.name = 'ProviderHttpError';
    this.provider = provider;
    this.status = status;
    this.retryable = retryable;
  }
}

/** HTTP statuses that are safe to retry with backoff. */
const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

/** HTTP statuses that indicate a permanent auth/validation failure. */
const PERMANENT_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

export interface RequestOptions {
  /** Request timeout in ms. Default 30s. */
  timeoutMs?: number;
  /** Max attempts (including the first). Default 3. */
  maxAttempts?: number;
  /** Base backoff in ms between attempts. Default 500. */
  backoffMs?: number;
  /** Optional injected sleep for deterministic tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Secret values to redact from error messages (API keys, tokens, emails). */
  secrets?: string[];
  /** Hard cap on response body bytes read. Default 8 MiB. */
  maxResponseBytes?: number;
  /** Read the body as text instead of parsing JSON (token endpoints). */
  textBody?: boolean;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = 500;
const DEFAULT_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Remove every occurrence of each secret value from a message. Used before
 * any provider error is thrown or logged so credentials cannot leak. Secrets
 * shorter than 4 characters are ignored (redacting them would mangle the
 * message without adding safety).
 */
export function redactSecrets(message: string, secrets: string[]): string {
  let out = message;
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      out = out.split(secret).join('[redacted]');
    }
  }
  return out;
}

/**
 * Read a response body as JSON while enforcing a hard byte limit, streaming
 * so an oversized response is cancelled before it is fully buffered. Throws
 * a ProviderHttpError when the limit is exceeded or the body is not valid
 * JSON. The transport is never asked to buffer more than `maxBytes`.
 */
export async function readBoundedJson(
  provider: string,
  response: Response,
  maxBytes: number,
  secrets: string[] = [],
): Promise<{ data: unknown; bytes: number }> {
  function fail(message: string, status: number, retryable: boolean): never {
    throw new ProviderHttpError(provider, redactSecrets(message, secrets), status, retryable);
  }

  const body = response.body;
  if (!body) {
    const len = response.headers.get('content-length');
    if (len && Number(len) > maxBytes) {
      fail(`Provider response exceeded the byte limit (${maxBytes})`, response.status, false);
    }
    const text = await response.text().catch(() => '');
    try {
      return { data: JSON.parse(text), bytes: text.length };
    } catch {
      fail('Provider returned malformed JSON', response.status, false);
    }
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          fail(`Provider response exceeded the byte limit (${maxBytes})`, response.status, false);
        }
        chunks.push(value);
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof ProviderHttpError) throw error;
    fail(`Provider read failed: ${error instanceof Error ? error.message : 'unknown'}`, response.status, true);
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
  } catch {
    fail('Provider returned malformed JSON', response.status, false);
  }
  return { data, bytes: total };
}

/**
 * Read a response body as text while enforcing a hard byte limit, streaming
 * so an oversized response is cancelled before it is fully buffered. Used
 * for endpoints that answer with a plain-text body (e.g. token endpoints)
 * rather than JSON. Throws a ProviderHttpError when the limit is exceeded.
 */
export async function readBoundedText(
  provider: string,
  response: Response,
  maxBytes: number,
  secrets: string[] = [],
): Promise<{ text: string; bytes: number }> {
  function fail(message: string, status: number, retryable: boolean): never {
    throw new ProviderHttpError(provider, redactSecrets(message, secrets), status, retryable);
  }

  const body = response.body;
  if (!body) {
    const len = response.headers.get('content-length');
    if (len && Number(len) > maxBytes) {
      fail(`Provider response exceeded the byte limit (${maxBytes})`, response.status, false);
    }
    const text = await response.text().catch(() => '');
    return { text, bytes: text.length };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          fail(`Provider response exceeded the byte limit (${maxBytes})`, response.status, false);
        }
        chunks.push(value);
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof ProviderHttpError) throw error;
    fail(`Provider read failed: ${error instanceof Error ? error.message : 'unknown'}`, response.status, true);
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { text: new TextDecoder('utf-8').decode(buffer), bytes: total };
}

/**
 * Issue a GET request with bounded retries. Retries only transient failures
 * (429/5xx/network/timeout); permanent auth and validation failures fail
 * immediately. All error messages are redacted against the supplied secrets.
 * Returns the parsed JSON body.
 */
export async function requestJson(
  provider: string,
  transport: typeof fetch,
  url: string,
  init: RequestInit = {},
  options: RequestOptions = {},
): Promise<{ data: unknown; response: Response }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS;
  const sleep = options.sleep ?? defaultSleep;
  const secrets = options.secrets ?? [];

  const redact = (message: string): string => redactSecrets(message, secrets);

  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response: Response;
    try {
      response = await transport(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
    } catch (error) {
      // Network error or timeout: transient, retry with backoff.
      lastError = new ProviderHttpError(
        provider,
        redact(`Request failed: ${error instanceof Error ? error.message : 'unknown'}`),
        0,
        true,
      );
      if (attempt < maxAttempts) {
        await sleep(backoffMs * attempt);
        continue;
      }
      throw lastError;
    }

    if (response.ok) {
      if (options.textBody) {
        const { text } = await readBoundedText(
          provider,
          response,
          options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
          secrets,
        );
        return { data: text, response };
      }
      const { data } = await readBoundedJson(
        provider,
        response,
        options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
        secrets,
      );
      return { data, response };
    }

    const retryable = RETRYABLE_STATUSES.has(response.status) && !PERMANENT_STATUSES.has(response.status);
    lastError = new ProviderHttpError(
      provider,
      redact(`Request failed with HTTP ${response.status}`),
      response.status,
      retryable,
    );
    if (retryable && attempt < maxAttempts) {
      await sleep(backoffMs * attempt);
      continue;
    }
    throw lastError;
  }
  // Unreachable: the loop either returns or throws.
  throw lastError ?? new ProviderHttpError(provider, 'Request failed', 0, true);
}

/**
 * Build a URL with query parameters, skipping undefined/null/empty values.
 * Values are URL-encoded. Used by adapters to assemble provider search URLs.
 */
export function buildUrl(base: string, params: Record<string, string | number | undefined | null>): string {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, String(value));
  }
  return url.toString();
}
