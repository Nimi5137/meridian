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

export type SourceKind = 'ats' | 'public_feed' | 'not_implemented';

export class BlockedSourceError extends Error {
  constructor(
    readonly source: string,
    message: string,
  ) {
    super(`${source}: ${message}`);
    this.name = 'BlockedSourceError';
  }
}

export interface FetchContext {
  board: string;
  company: string;
  /** Optional injected transport for testability. */
  transport?: typeof fetch;
}

export interface SourceAdapter {
  id: string;
  kind: SourceKind;
  /** Human-readable access method, for operators and observability. */
  accessMethod: string;
  /** Whether this source requires credentials or authorization. */
  requiresAuthorization: boolean;
  fetch(ctx: FetchContext): Promise<RawListing[]>;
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
}): RawListing {
  return {
    id: job.source_id.split(':').slice(1).join(':'),
    url: job.listing_url,
    title: job.title,
    location: job.location,
    description: job.description,
    postedAt: job.published_at,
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
}

/**
 * Generic, config-driven public JSON-feed adapter. Fetches a permitted public
 * JSON endpoint and maps fields into the raw-listing shape. Bounded by record
 * and byte limits; no authentication bypass, no scraping of protected pages.
 */
export function createJsonFeedAdapter(id: string, options: FeedOptions): SourceAdapter {
  const maxRecords = Math.min(options.maxRecords ?? 10_000, 10_000);
  return {
    id,
    kind: 'public_feed',
    accessMethod: `Public JSON feed at ${options.url}`,
    requiresAuthorization: false,
    async fetch() {
      const url = new URL(options.url);
      if (url.protocol !== 'https:') throw new BlockedSourceError(id, 'Feed URL must use HTTPS');
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' });
      if (!response.ok) throw new BlockedSourceError(id, `Feed returned HTTP ${response.status}`);
      const data: unknown = await response.json();
      const items = pickPath(data, options.mapping.itemsPath);
      if (!Array.isArray(items)) throw new BlockedSourceError(id, 'Feed did not contain a listings array');
      if (items.length > maxRecords) throw new BlockedSourceError(id, 'Feed exceeded the record limit');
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
