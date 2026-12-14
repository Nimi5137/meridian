/**
 * JobTech JobStream v2 adapter.
 *
 * Uses the official change stream for a bounded, one-off sample. It deliberately
 * does NOT download the full /v2/snapshot dataset: that endpoint returns every
 * currently published Swedish ad. The sample defaults to the last 24 hours and
 * caps normalized results at 50 records / 16 MiB response bytes.
 *
 * JobStream's ads are published under CC0. The API supports JSON and JSON Lines;
 * this adapter requests JSON Lines and accepts either representation defensively.
 */

import type { FetchContext, FetchResult, SourceAdapter } from './sources';
import type { RawListing } from './normalize';
import { BlockedSourceError } from './blocked-source';
import { buildUrl, requestJson } from './provider-http';
import { mapJobtechHit } from './jobtech';

export const JOBTECH_STREAM_BASE_URL = 'https://jobstream.api.jobtechdev.se';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_LOOKBACK_HOURS = 24;
const MAX_LOOKBACK_HOURS = 24;
const DEFAULT_MAX_RECORDS = 50;
const HARD_MAX_RECORDS = 100;
const DEFAULT_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const HARD_MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

export interface JobtechStreamAdapterOptions {
  /** Look back no more than 24 hours; use shorter windows for smaller tests. */
  lookbackHours?: number;
  /** Bound the number of normalized ads returned by this adapter. */
  maxRecords?: number;
  /** Hard cap on response bytes read from JobStream. */
  maxResponseBytes?: number;
  timeoutMs?: number;
  /** Injected clock for deterministic tests. */
  now?: () => Date;
  maxAttempts?: number;
  backoffMs?: number;
}

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject
    : null;
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function dateTimeParam(value: Date): string {
  // JobStream documents date-times as YYYY-MM-DDTHH:MM:SS. Send UTC without
  // milliseconds or a timezone suffix, matching the official Swagger example.
  return value.toISOString().slice(0, 19);
}

function unwrapAd(record: unknown): { ad: JsonObject | null; removed: boolean } {
  const outer = object(record);
  if (!outer) return { ad: null, removed: false };

  const actionValue = outer.event ?? outer.action ?? outer.operation ??
    outer.change_type ?? outer.event_type ?? outer.status;
  const action = typeof actionValue === 'string' ? actionValue.toLowerCase() : '';
  let ad: JsonObject | null = outer;

  const hasAdFields = !!(outer.id ?? outer.ad_id ?? outer.headline ?? outer.title);
  if (!hasAdFields) {
    for (const key of ['ad', 'job_ad', 'jobAd', 'record', 'item', 'payload', 'data', 'value', 'new']) {
      const candidate = object(outer[key]);
      if (candidate) {
        ad = candidate;
        break;
      }
    }
  }

  const removed =
    outer.removed === true ||
    outer.deleted === true ||
    outer.unpublished === true ||
    outer.is_deleted === true ||
    /^(delete|deleted|remove|removed|unpublish|unpublished|withdraw|withdrawn)$/.test(action) ||
    ad?.removed === true ||
    ad?.deleted === true ||
    ad?.unpublished === true;
  return { ad, removed };
}

function extractRecords(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  const root = object(payload);
  if (!root) throw new BlockedSourceError('jobtech_stream', 'JobStream response was not a JSON object or array');

  for (const key of ['ads', 'events', 'records', 'items', 'results', 'data']) {
    if (Array.isArray(root[key])) return root[key] as unknown[];
  }
  return [root];
}

function parseStreamBody(body: string): unknown[] {
  const trimmed = body.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];
  try {
    return extractRecords(JSON.parse(trimmed));
  } catch (error) {
    if (error instanceof BlockedSourceError) throw error;
    const lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length < 2) {
      throw new BlockedSourceError('jobtech_stream', 'JobStream response was not valid JSON or JSON Lines');
    }
    try {
      return lines.map((line) => JSON.parse(line) as unknown);
    } catch {
      throw new BlockedSourceError('jobtech_stream', 'JobStream JSON Lines response contained an invalid record');
    }
  }
}

export function createJobtechStreamAdapter(
  options: JobtechStreamAdapterOptions = {},
): SourceAdapter {
  const fetchDetailed = async (ctx: FetchContext): Promise<FetchResult> => {
    const env = ctx.env ?? globalThis.process?.env ?? {};
    const lookbackHours = boundedInteger(
      options.lookbackHours ?? env.JOBTECH_STREAM_LOOKBACK_HOURS,
      DEFAULT_LOOKBACK_HOURS,
      1,
      MAX_LOOKBACK_HOURS,
    );
    const maxRecords = boundedInteger(
      options.maxRecords ?? env.JOBTECH_STREAM_MAX_RECORDS,
      DEFAULT_MAX_RECORDS,
      1,
      HARD_MAX_RECORDS,
    );
    const maxResponseBytes = boundedInteger(
      options.maxResponseBytes ?? env.JOBTECH_STREAM_MAX_RESPONSE_BYTES,
      DEFAULT_MAX_RESPONSE_BYTES,
      1024,
      HARD_MAX_RESPONSE_BYTES,
    );
    const now = options.now?.() ?? new Date();
    const updatedAfter = new Date(now.getTime() - lookbackHours * 60 * 60 * 1000);
    const url = buildUrl(`${JOBTECH_STREAM_BASE_URL}/v2/stream`, {
      'updated-after': dateTimeParam(updatedAfter),
      'updated-before': dateTimeParam(now),
    });
    const transport = ctx.transport ?? fetch;
    const response = await requestJson(
      'jobtech_stream',
      transport,
      url,
      { headers: { Accept: 'application/jsonl' } },
      {
        timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        maxAttempts: options.maxAttempts,
        backoffMs: options.backoffMs,
        maxResponseBytes,
        textBody: true,
      },
    );
    if (typeof response.data !== 'string') {
      throw new BlockedSourceError('jobtech_stream', 'JobStream response body was not text');
    }

    const records = parseStreamBody(response.data);
    const listings: RawListing[] = [];
    let skipped = 0;
    let partial = false;
    let reason: string | null = null;

    for (const record of records) {
      const { ad, removed } = unwrapAd(record);
      if (removed || !ad) {
        skipped += 1;
        continue;
      }
      const mapped = mapJobtechHit(ad, 'jobtech_stream');
      if (!mapped) {
        skipped += 1;
        continue;
      }
      if (listings.length >= maxRecords) {
        partial = true;
        reason = `JobTech JobStream sample limit reached (${maxRecords} records)`;
        break;
      }
      const meta = object(mapped.source_meta) ?? {};
      mapped.source_meta = {
        ...meta,
        provider: 'JobTech JobStream',
        attribution_required: true,
        original_source_url: mapped.url ?? null,
      };
      listings.push(mapped);
    }

    return {
      listings,
      partial,
      reason,
      pages: 1,
      total: null,
      skipped,
    };
  };

  return {
    id: 'jobtech_stream',
    kind: 'official_api',
    accessMethod: 'JobTech JobStream v2 change stream (public CC0 dataset; bounded time window)',
    requiresAuthorization: false,
    fetch: async (ctx) => (await fetchDetailed(ctx)).listings,
    fetchDetailed,
  };
}

