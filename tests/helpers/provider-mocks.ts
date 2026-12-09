/**
 * Mission012 Phase 3 — shared mock transport helpers for adapter tests.
 *
 * Builds deterministic `Response` objects and injected `fetch` transports so
 * adapter tests exercise the full request/retry/parse path without any real
 * network access. All fixtures are SYNTHETIC and labeled as such.
 */

export interface MockResponse {
  status?: number;
  body?: unknown;
  text?: string;
  headers?: Record<string, string>;
}

export function jsonResponse(data: unknown, opts: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(data), {
    status: opts.status ?? 200,
    headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
  });
}

export function textResponse(text: string, opts: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(text, {
    status: opts.status ?? 200,
    headers: { 'content-type': 'text/plain', ...(opts.headers ?? {}) },
  });
}

export function errorResponse(status: number, opts: { headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify({ error: `HTTP ${status}` }), {
    status,
    headers: { 'content-type': 'application/json', ...(opts.headers ?? {}) },
  });
}

export type MockTransport = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** Extract a string URL from a fetch input (string, URL, or Request). */
export function urlString(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

/**
 * Build a transport that returns queued responses in order. If the queue is
 * exhausted, the last response is repeated (so a single-response mock works
 * for multi-page tests that should not actually advance).
 */
export function queuedTransport(responses: MockResponse[]): MockTransport {
  let index = 0;
  return async (input: RequestInfo | URL): Promise<Response> => {
    const response = responses[Math.min(index, responses.length - 1)];
    index += 1;
    if (response.text !== undefined) {
      return textResponse(response.text, { status: response.status, headers: response.headers });
    }
    return jsonResponse(response.body, { status: response.status, headers: response.headers });
  };
}

/** Build a transport that always returns the same response. */
export function fixedTransport(response: MockResponse): MockTransport {
  return async (_input: RequestInfo | URL): Promise<Response> => {
    if (response.text !== undefined) {
      return textResponse(response.text, { status: response.status, headers: response.headers });
    }
    return jsonResponse(response.body, { status: response.status, headers: response.headers });
  };
}

/** Build a transport that routes by URL substring, for multi-endpoint mocks. */
export function routedTransport(routes: Array<{ match: string; response: MockResponse }>): MockTransport {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = urlString(input);
    const route = routes.find((r) => url.includes(r.match));
    const response = route?.response ?? routes[routes.length - 1].response;
    if (response.text !== undefined) {
      return textResponse(response.text, { status: response.status, headers: response.headers });
    }
    return jsonResponse(response.body, { status: response.status, headers: response.headers });
  };
}

/**
 * A transport that never resolves on its own (used to trigger request
 * timeouts). Honors the request `signal`: when the abort signal fires it
 * rejects with a `TimeoutError`-style abort, exactly like a real `fetch`
 * would when its signal times out.
 */
export function hangingTransport(): MockTransport {
  return (_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (signal) {
        if (signal.aborted) {
          reject(new Error('The operation was aborted'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => reject(new Error('The operation was aborted')),
          { once: true },
        );
      }
    });
}

/** Count how many times a transport was invoked. */
export function countingTransport(inner: MockTransport): { transport: MockTransport; count: () => number } {
  let calls = 0;
  return {
    transport: async (input, init) => {
      calls += 1;
      return inner(input, init);
    },
    count: () => calls,
  };
}
