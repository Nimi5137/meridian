/**
 * Mission012 — modular source-adapter architecture.
 *
 * Each source is a self-contained adapter with a declared access method,
 * identity, provenance, bounded fetching, and observable failures. New sources
 * can be added by registering an adapter without touching the ingestion
 * pipeline. Adapters NEVER bypass authentication, CAPTCHAs, paywalls, rate
 * limits or anti-bot controls; sources that require authorization are declared
 * and report a clear blocked status.
 *
 * The five existing ATS adapters delegate to the proven `fetchBoard` connectors
 * and map their output into the raw-listing shape the pipeline normalizes. A
 * generic, config-driven public JSON-feed adapter is provided as a reusable
 * pattern for permitted public endpoints.
 */

import type { RawListing, NormalizeMeta } from './normalize';
import { BlockedSourceError } from './blocked-source';

export { BlockedSourceError };

export type SourceKind = 'ats' | 'public_feed' | 'official_api' | 'aggregator_api' | 'not_implemented';

/**
 * Detailed result of a source fetch. Adapters that can detect an incomplete
 * page sequence (provider pagination ceilings, capped result sets, truncated
 * crawls) implement `fetchDetailed` so the ingestion worker can record an
 * explicit partial state instead of reporting a truncated import as a
 * successful complete crawl.
 */
export interface FetchResult {
  listings: RawListing[];
  /** True when the fetch could not cover the full provider result set. */
  partial: boolean;
  /** Human-readable reason when `partial` is true. */
  reason: string | null;
  /** Number of provider pages read. */
  pages: number;
  /** Provider-reported total, when available. */
  total: number | null;
  /** Number of individual records skipped as malformed/invalid. */
  skipped: number;
  /**
   * Source-native removal events, expressed as the provider's raw job IDs.
   * The ingestion worker maps each ID to the claimed (source, board) identity
   * and persists the closure through the same lease-fenced commit as updates.
   */
  removedSourceJobIds?: string[];
  /** Opaque durable cursor and its starting watermark for resumable providers. */
  checkpoint?: { cursor: string | null; since: string | null };
}

export interface FetchContext {
  board: string;
  company: string;
  /** Optional injected transport for testability. */
  transport?: typeof fetch;
  /**
   * Optional environment map for credential/configuration lookups. Defaults
   * to `process.env` in production; injected in tests so credentials never
   * live in source code, fixtures, or logs.
   */
  env?: Record<string, string | undefined>;
  /** Provider-specific durable sync checkpoint, loaded by the ingestion worker. */
  checkpoint?: { cursor: string | null; since: string | null };
}

export interface SourceAdapter {
  id: string;
  kind: SourceKind;
  /** Human-readable access method, for operators and observability. */
  accessMethod: string;
  /** Whether this source requires credentials or authorization. */
  requiresAuthorization: boolean;
  fetch(ctx: FetchContext): Promise<RawListing[]>;
  /**
   * Optional detailed fetch that reports partial/incomplete page sequences.
   * When present, the worker uses it to record an explicit partial crawl
   * state instead of treating a truncated import as complete.
   */
  fetchDetailed?(ctx: FetchContext): Promise<FetchResult>;
}

/** Map the flat `NormalizedJob` from `connectors.ts` into a raw listing. */
function flatToRaw(job: {
  source_id: string;
  title: string;
  company: string;
  location: string;
  description: string;
  listing_url: string;
  published_at: string | null;
  last_verified_at: string;
}): RawListing {
  return {
    id: job.source_id.split(':').slice(1).join(':'),
    url: job.listing_url,
    title: job.title,
    location: job.location,
    description: job.description,
    postedAt: job.published_at,
    // Preserve the source's verification evidence so a listing can become
    // ACTIVE_VERIFIED only when the source actually verified it.
    last_verified_at: job.last_verified_at,
  };
}

const REGISTRY = new Map<string, SourceAdapter>();

export function registerAdapter(adapter: SourceAdapter): void {
  REGISTRY.set(adapter.id, adapter);
}

export function getAdapter(id: string): SourceAdapter {
  const adapter = REGISTRY.get(id);
  if (!adapter) throw new BlockedSourceError(id, 'No adapter registered for this source');
  return adapter;
}

export function listAdapters(): SourceAdapter[] {
  return [...REGISTRY.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/** Build an ATS adapter that delegates to a fetchBoard connector. */
function atsAdapter(
  id: string,
  accessMethod: string,
  fetchBoard: (board: string, company: string, transport?: typeof fetch) => Promise<Array<Record<string, unknown>>>,
): SourceAdapter {
  return {
    id,
    kind: 'ats',
    accessMethod,
    requiresAuthorization: false,
    async fetch(ctx) {
      const jobs = await fetchBoard(ctx.board, ctx.company, ctx.transport);
      return (jobs as unknown as Array<Record<string, unknown>>).map((job) => flatToRaw(job as never));
    },
  };
}

// Register the existing ATS adapters against the proven connectors. The actual
// fetch is injected so the registry stays testable without network access.
import { fetchBoard as greenhouseBoard } from './connectors';

async function greenhouseFetch(board: string, company: string, transport?: typeof fetch) {
  return (await greenhouseBoard('greenhouse', board, company, transport)) as unknown as Array<Record<string, unknown>>;
}

registerAdapter(
  atsAdapter(
    'greenhouse',
    'Greenhouse public job-board JSON API (per-board)',
    greenhouseFetch,
  ),
);

registerAdapter(
  atsAdapter('lever', 'Lever public postings JSON API (global)', async (board, company, transport) => {
    const { fetchBoard } = await import('./connectors');
    return (await fetchBoard('lever', board, company, transport)) as unknown as Array<Record<string, unknown>>;
  }),
);

registerAdapter(
  atsAdapter('lever_eu', 'Lever public postings JSON API (EU region)', async (board, company, transport) => {
    const { fetchBoard } = await import('./connectors');
    return (await fetchBoard('lever_eu', board, company, transport)) as unknown as Array<Record<string, unknown>>;
  }),
);

registerAdapter(
  atsAdapter('ashby', 'Ashby public job-posting JSON API (per-board)', async (board, company, transport) => {
    const { fetchBoard } = await import('./connectors');
    return (await fetchBoard('ashby', board, company, transport)) as unknown as Array<Record<string, unknown>>;
  }),
);

registerAdapter(
  atsAdapter('smartrecruiters', 'SmartRecruiters public posting JSON API (per-company)', async (board, company, transport) => {
    const { fetchBoard } = await import('./connectors');
    return (await fetchBoard('smartrecruiters', board, company, transport)) as unknown as Array<Record<string, unknown>>;
  }),
);

/**
 * Workday career-site integration. Research indicates the public career-site
 * JSON endpoints are undocumented and tenant-specific. This adapter is NOT
 * implemented and will never scrape or bypass access controls; it reports a
 * clear blocked status so the gap is visible rather than hidden.
 */
registerAdapter({
  id: 'workday',
  kind: 'not_implemented',
  accessMethod: 'Undocumented tenant-specific career-site JSON (NOT implemented; requires authorized feed)',
  requiresAuthorization: true,
  async fetch() {
    throw new BlockedSourceError(
      'workday',
      'Not implemented: requires an authorized, per-tenant Workday feed; public endpoints are undocumented',
    );
  },
});

export interface FeedMapping {
  /** JSON path to the array of listings (dot path, e.g. "jobs" or "results.items"). */
  itemsPath: string;
  fieldMap: Record<string, string>;
}

export interface FeedOptions {
  url: string;
  mapping: FeedMapping;
  /** Max records per fetch (safety bound). */
  maxRecords?: number;
  /** Max response bytes (safety bound). Default 8 MiB. */
  maxBytes?: number;
  /** Request timeout in ms. Default 30s. */
  timeoutMs?: number;
}

const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Reject URLs that target private/internal network destinations (SSRF guard).
 * Best-effort: checks hostname against known private/reserved names and IP
 * ranges. Cannot fully prevent DNS rebinding, but blocks the obvious internal
 * targets a server-side request must never reach.
 */
export function isPrivateOrInternalUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return true;
  }
  if (url.protocol !== 'https:') return true;
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local') || host.endsWith('.home') || host.endsWith('.lan')) {
    return true;
  }
  // IPv4 private/reserved ranges.
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 0) return true;
  }
  // IPv6 loopback / unique-local / link-local.
  if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
    return true;
  }
  return false;
}

/**
 * Read a response body as text while enforcing a hard byte limit, streaming so
 * an oversized response is cancelled before it is fully buffered. Returns the
 * text or throws a BlockedSourceError if the limit is exceeded.
 */
async function readBoundedText(
  id: string,
  response: Response,
  maxBytes: number,
): Promise<string> {
  if (!response.body) {
    // No streaming body: fall back to a size check on the content length.
    const len = response.headers.get('content-length');
    if (len && Number(len) > maxBytes) {
      throw new BlockedSourceError(id, `Feed response exceeded the byte limit (${maxBytes})`);
    }
    return await response.text();
  }
  const reader = response.body.getReader();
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
          throw new BlockedSourceError(id, `Feed response exceeded the byte limit (${maxBytes})`);
        }
        chunks.push(value);
      }
    }
  } catch (error) {
    if (error instanceof BlockedSourceError) throw error;
    await reader.cancel().catch(() => {});
    throw new BlockedSourceError(id, `Feed read failed: ${error instanceof Error ? error.message : 'unknown'}`);
  }
  const text = new TextDecoder().decode(concat(chunks));
  return text;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Generic, config-driven public JSON-feed adapter. Fetches a permitted public
 * JSON endpoint and maps fields into the raw-listing shape. Hardened: HTTPS
 * only, private/internal destinations rejected, redirects followed only to a
 * validated public final URL, streaming byte limit enforced before parsing,
 * record-count limit, timeout, and malformed-JSON handling. The fetch
 * transport is injectable for tests. Source errors are preserved for
 * observability.
 */
export function createJsonFeedAdapter(id: string, options: FeedOptions): SourceAdapter {
  const maxRecords = Math.min(options.maxRecords ?? 10_000, 10_000);
  const maxBytes = Math.min(options.maxBytes ?? DEFAULT_MAX_BYTES, 32 * 1024 * 1024);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    id,
    kind: 'public_feed',
    accessMethod: `Public JSON feed at ${options.url}`,
    requiresAuthorization: false,
    async fetch(ctx) {
      const transport = ctx.transport ?? fetch;
      if (isPrivateOrInternalUrl(options.url)) {
        throw new BlockedSourceError(id, 'Feed URL targets a private/internal destination');
      }
      const response = await transport(options.url, {
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow',
      });
      // Validate the final URL after redirects (SSRF guard on the destination).
      if (response.url && isPrivateOrInternalUrl(response.url)) {
        throw new BlockedSourceError(id, 'Feed redirected to a private/internal destination');
      }
      if (!response.ok) {
        throw new BlockedSourceError(id, `Feed returned HTTP ${response.status}`);
      }
      let text: string;
      try {
        text = await readBoundedText(id, response, maxBytes);
      } catch (error) {
        throw error instanceof BlockedSourceError
          ? error
          : new BlockedSourceError(id, `Feed read failed: ${error instanceof Error ? error.message : 'unknown'}`);
      }
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new BlockedSourceError(id, 'Feed returned malformed JSON');
      }
      const items = pickPath(data, options.mapping.itemsPath);
      if (!Array.isArray(items)) {
        throw new BlockedSourceError(id, 'Feed did not contain a listings array');
      }
      if (items.length > maxRecords) {
        throw new BlockedSourceError(id, `Feed exceeded the record limit (${maxRecords})`);
      }
      return items
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
        .map((item) => mapFields(item, options.mapping.fieldMap));
    },
  };
}

function pickPath(data: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((acc, key) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[key] : undefined), data);
}

function mapFields(item: Record<string, unknown>, fieldMap: Record<string, string>): RawListing {
  const out: RawListing = {};
  for (const [target, sourceKey] of Object.entries(fieldMap)) {
    out[target] = item[sourceKey];
  }
  return out;
}

/** Metadata helper: describe an adapter as provenance for observability. */
export function adapterIdentity(adapter: SourceAdapter, meta: NormalizeMeta): string {
  return `${adapter.id}:${meta.board}:${meta.company}`;
}

/**
 * Mission012 Phase 3 — global pilot adapters.
 *
 * The three official public-employment-service integrations (Sweden JobTech,
 * USAJOBS, Norway NAV) are registered against their provider-specific
 * adapters. They follow the same SourceAdapter contract as the ATS adapters
 * and are disabled by default at the registry level (see
 * `globalPilotRegistrations` in source-registry.ts): registering an adapter
 * makes it available, but an operator must explicitly enable a source before
 * any fetch runs.
 */
import { createJobtechAdapter } from './jobtech';
import { createJobtechStreamAdapter } from './jobtech-stream';
import { createUsajobsAdapter } from './usajobs';
import { createNavAdapter } from './nav';
import { createTheirStackAdapter } from './theirstack-adapter';
import { createCoresignalAdapter } from './coresignal-adapter';
import { createHeadcountLabsAdapter } from './headcountlabs-adapter';
import {
  createAdzunaAdapter,
  createArbeitnowAdapter,
  createJoobleAdapter,
  createRemoteOkAdapter,
  createWorkableAdapter,
} from './global-provider-adapters';

registerAdapter(createJobtechAdapter());
registerAdapter(createJobtechStreamAdapter());
registerAdapter(createUsajobsAdapter());
registerAdapter(createNavAdapter());
registerAdapter(createAdzunaAdapter());
registerAdapter(createJoobleAdapter());
registerAdapter(createRemoteOkAdapter());
registerAdapter(createArbeitnowAdapter());
registerAdapter(createTheirStackAdapter());
registerAdapter(createCoresignalAdapter());
registerAdapter(createHeadcountLabsAdapter());
registerAdapter(createWorkableAdapter());

/**
 * Resolve a registered adapter to a fetch function suitable for the ingestion
 * worker. Uses `fetchDetailed` when the adapter provides it so partial page
 * sequences are reported explicitly; otherwise falls back to `fetch`.
 */
export function resolveAdapterFetch(adapter: SourceAdapter): (ctx: FetchContext) => Promise<FetchResult | RawListing[]> {
  return (ctx: FetchContext) =>
    adapter.fetchDetailed
      ? adapter.fetchDetailed(ctx)
      : adapter.fetch(ctx).then((listings) => ({
          listings,
          partial: false,
          reason: null,
          pages: 0,
          total: null,
          skipped: 0,
        }));
}
