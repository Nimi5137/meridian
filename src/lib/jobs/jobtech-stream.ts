/**
 * JobTech JobStream v2 adapter.
 *
 * Uses the official v2 change stream for bounded incremental synchronization.
 * It deliberately does NOT download the full /v2/snapshot dataset: that endpoint
 * returns every currently published Swedish ad and requires a separate,
 * streaming bootstrap path. The delta adapter defaults to 50 events / 16 MiB
 * response bytes and reports capped results as partial, never advancing the cursor.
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

export interface JobtechStreamWindow {
  updatedAfter: string;
  updatedBefore: string;
}

/**
 * Derive a replay-safe JobStream time window from the last fully committed
 * source event. The overlap intentionally re-fetches a small interval because
 * the durable watermark is recorded after the provider request and DB commit.
 * Replays are safe: listing upserts and source-removal markers are idempotent.
 *
 * A cursor older than 90 days is rejected because JobStream removal events are
 * retained for 90 days only; a full snapshot is required to recover safely.
 * With no cursor, the bounded 24-hour bootstrap window is a delta sample, not a
 * substitute for the full initial /v2/snapshot.
 */
export function createJobtechStreamWindow(
  lastCompletedAt: string | null,
  now: Date,
  overlapSeconds = 120,
  bootstrapLookbackHours = DEFAULT_LOOKBACK_HOURS,
): JobtechStreamWindow {
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) throw new Error('Invalid JobStream clock');
  if (!Number.isInteger(overlapSeconds) || overlapSeconds < 0 || overlapSeconds > 300) {
    throw new Error('JobStream overlap must be between 0 and 300 seconds');
  }

  let afterMs: number;
  if (lastCompletedAt) {
    const cursorMs = Date.parse(lastCompletedAt);
    if (!Number.isFinite(cursorMs) || cursorMs > nowMs) {
      throw new Error('JobStream success cursor is invalid or in the future');
    }
    if (nowMs - cursorMs > 90 * 24 * 60 * 60 * 1000) {
      throw new Error('JobStream success cursor is older than its 90-day removal retention; a snapshot bootstrap is required');
    }
    afterMs = cursorMs - overlapSeconds * 1000;
  } else {
    if (!Number.isInteger(bootstrapLookbackHours) || bootstrapLookbackHours < 1 || bootstrapLookbackHours > 24) {
      throw new Error('JobStream initial delta lookback must be between 1 and 24 hours');
    }
    afterMs = nowMs - bootstrapLookbackHours * 60 * 60 * 1000;
  }

  if (afterMs >= nowMs) throw new Error('JobStream updated-after must be earlier than updated-before');
  return {
    updatedAfter: new Date(afterMs).toISOString(),
    updatedBefore: new Date(nowMs).toISOString(),
  };
}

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
  /** Optional overlap (seconds) added before an explicit incremental cursor. */
  overlapSeconds?: number;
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

function parseDateTime(value: string, field: string): Date {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) {
    throw new BlockedSourceError('jobtech_stream', `Invalid JobStream ${field} timestamp`);
  }
  return parsed;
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
    const updatedBefore = env.JOBTECH_STREAM_UPDATED_BEFORE
      ? parseDateTime(env.JOBTECH_STREAM_UPDATED_BEFORE, 'updated-before')
      : now;
    const fallbackAfter = new Date(updatedBefore.getTime() - lookbackHours * 60 * 60 * 1000);
    const configuredAfter = env.JOBTECH_STREAM_UPDATED_AFTER
      ? parseDateTime(env.JOBTECH_STREAM_UPDATED_AFTER, 'updated-after')
      : fallbackAfter;
    const overlapSeconds = boundedInteger(options.overlapSeconds, 0, 0, 300);
    const updatedAfter = new Date(configuredAfter.getTime() - overlapSeconds * 1000);
    if (updatedAfter >= updatedBefore) {
      throw new BlockedSourceError('jobtech_stream', 'JobStream updated-after must be earlier than updated-before');
    }
    const url = buildUrl(`${JOBTECH_STREAM_BASE_URL}/v2/stream`, {
      'updated-after': dateTimeParam(updatedAfter),
      'updated-before': dateTimeParam(updatedBefore),
    });
    const transport = ctx.transport ?? fetch;
    const headers: Record<string, string> = { Accept: 'application/jsonl' };
    // The current v2 Swagger omits a security scheme, but older JobTech
    // onboarding material documents API-key authentication. Support an
    // operator-supplied key without requiring or logging it.
    const apiKey = env.JOBTECH_STREAM_API_KEY?.trim();
    if (apiKey) headers['api-key'] = apiKey;
    const response = await requestJson(
      'jobtech_stream',
      transport,
      url,
      { headers },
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
    const removedSourceJobIds: string[] = [];
    const seenRemovedIds = new Set<string>();
    let skipped = 0;
    let processed = 0;
    let partial = false;
    let reason: string | null = null;

    for (const record of records) {
      const { ad, removed } = unwrapAd(record);
      if (!ad) {
        skipped += 1;
        continue;
      }
      const rawId = ad.id ?? ad.ad_id ?? ad.job_id;
      const sourceJobId = typeof rawId === 'string'
        ? rawId.trim()
        : typeof rawId === 'number' && Number.isSafeInteger(rawId) && rawId >= 0
          ? String(rawId)
          : '';
      if (!sourceJobId || sourceJobId.length > 4096) {
        skipped += 1;
        continue;
      }
      if (processed >= maxRecords) {
        partial = true;
        reason = `JobTech JobStream event sample limit reached (${maxRecords} events)`;
        break;
      }
      processed += 1;
      if (removed) {
        if (!seenRemovedIds.has(sourceJobId)) {
          seenRemovedIds.add(sourceJobId);
          removedSourceJobIds.push(sourceJobId);
        }
        continue;
      }
      const mapped = mapJobtechHit(ad, 'jobtech_stream', updatedBefore.toISOString());
      if (!mapped) {
        skipped += 1;
        continue;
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

    const activeIds = new Set(
      listings.map((listing) => String(listing.id ?? '')).filter(Boolean),
    );
    // An ad that is present as a current active record wins over a removal
    // tombstone for the same ID in this response window.
    const effectiveRemovals = removedSourceJobIds.filter((id) => !activeIds.has(id));
    return {
      listings,
      removedSourceJobIds: effectiveRemovals,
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

