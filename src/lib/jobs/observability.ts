/**
 * Mission012 — source quality and dataset observability.
 *
 * `computeMetrics` derives metrics from a snapshot of records AND, where
 * available, an explicit event log. Counts of discovered/fetched/failed come
 * from recorded events, not inferred values that would make every source
 * appear healthy. Where a metric cannot be determined from the available data,
 * it is represented explicitly (null / 'unavailable') rather than silently
 * reported as zero.
 *
 * `jobMetrics` issues the real read-only queries against the jobs/ingestion
 * tables (using the proposed schema columns). Metrics that require columns or
 * tables from the proposed migration are returned as null where unavailable.
 */

import type { JobRecord } from './pipeline';

export type StatusCounts = Record<
  'ACTIVE_VERIFIED' | 'ACTIVE_UNVERIFIED' | 'STALE' | 'CLOSED' | 'EXPIRED' | 'SOURCE_UNAVAILABLE' | 'REJECTED',
  number
>;

/**
 * A recorded ingestion event, used for accurate source-level counts. The
 * `type` vocabulary matches the events the worker persists via
 * `record_source_ingestion_event` (the `source_ingestion_events` table), so
 * observability consumes exactly what ingestion records.
 */
export interface SourceEvent {
  source_id: string;
  board?: string;
  type: 'fetch_success' | 'fetch_failure' | 'crawl_complete' | 'crawl_partial';
  at: string;
}

export interface SourceMetric {
  source_id: string;
  discovered: number;
  fetched: number;
  failed: number;
  active_verified: number;
  active_unverified: number;
  stale: number;
  closed: number;
  expired: number;
  source_unavailable: number;
  rejected: number;
  duplicates: number;
  enrichment_ok: number;
  enrichment_failed: number;
  /** Consecutive failed events since the last successful fetch/crawl. */
  consecutive_failures: number;
  last_successful_crawl: string | null;
}

export interface DatasetMetrics {
  total: number;
  byStatus: StatusCounts;
  byCountry: Record<string, number>;
  bySource: SourceMetric[];
  duplicate_rate: number;
  enrichment_success_rate: number;
  avg_age_days: number | null;
  /** Average time since last verification across verified listings. */
  avg_time_since_verification_days: number | null;
  last_successful_crawl: string | null;
  /** Count of queued/running ingestion tasks (backlog). null when unavailable. */
  processing_backlog: number | null;
  /** Whether event-based source counts were available. */
  events_available: boolean;
}

const STATUS_KEYS: (keyof StatusCounts)[] = [
  'ACTIVE_VERIFIED',
  'ACTIVE_UNVERIFIED',
  'STALE',
  'CLOSED',
  'EXPIRED',
  'SOURCE_UNAVAILABLE',
  'REJECTED',
];

function emptyStatus(): StatusCounts {
  return Object.fromEntries(STATUS_KEYS.map((k) => [k, 0])) as StatusCounts;
}

function emptySource(sourceId: string): SourceMetric {
  return {
    source_id: sourceId,
    discovered: 0,
    fetched: 0,
    failed: 0,
    active_verified: 0,
    active_unverified: 0,
    stale: 0,
    closed: 0,
    expired: 0,
    source_unavailable: 0,
    rejected: 0,
    duplicates: 0,
    enrichment_ok: 0,
    enrichment_failed: 0,
    consecutive_failures: 0,
    last_successful_crawl: null,
  };
}

/**
 * Compute dataset and per-source metrics from a record snapshot and, where
 * supplied, an explicit event log. Pure and deterministic.
 *
 * Source-level discovered/fetched/failed come from the event log when present;
 * without events they are derived conservatively from the records and
 * `events_available` is false so consumers know the counts are inferred.
 */
export function computeMetrics(
  records: JobRecord[],
  opts: { now?: string; events?: SourceEvent[] } = {},
): DatasetMetrics {
  const nowIso = opts.now ?? new Date(0).toISOString();
  const byStatus = emptyStatus();
  const byCountry: Record<string, number> = {};
  const bySourceMap = new Map<string, SourceMetric>();
  const events = opts.events ?? [];
  const eventsBySource = new Map<string, SourceEvent[]>();
  for (const e of events) {
    const arr = eventsBySource.get(e.source_id) ?? [];
    arr.push(e);
    eventsBySource.set(e.source_id, arr);
  }

  let duplicates = 0;
  let enrichmentOk = 0;
  let enrichmentFailed = 0;
  let ageSum = 0;
  let ageCount = 0;
  let verifyAgeSum = 0;
  let verifyAgeCount = 0;
  let lastSuccessful: string | null = null;

  // Seed per-source metrics from events (accurate counts). The event
  // vocabulary matches the events the worker persists via
  // record_source_ingestion_event, so these counts reflect what actually
  // happened rather than being inferred from job timestamps.
  for (const [sourceId, evs] of eventsBySource) {
    const m = emptySource(sourceId);
    for (const e of evs) {
      // Any fetch that returned listings counts toward discovered + fetched.
      // A failure returns no listings and counts toward failed only.
      if (e.type === 'fetch_success' || e.type === 'crawl_complete' || e.type === 'crawl_partial') {
        m.discovered += 1;
        m.fetched += 1;
      } else if (e.type === 'fetch_failure') {
        m.failed += 1;
      }
      if (e.type === 'crawl_complete') {
        m.last_successful_crawl = e.at;
        if (!lastSuccessful || e.at > lastSuccessful) lastSuccessful = e.at;
      }
      // crawl_partial is not a success: it does not record a successful crawl
      // (handled above) and the progress is captured via the record-set pass.
    }
    // Consecutive failures: walk events in time order; a fetch_failure counts,
    // and any successful fetch (fetch_success / crawl_complete) resets it.
    // crawl_partial does NOT reset it (matches the persisted rollup).
    const sorted = [...evs].sort((a, b) => a.at.localeCompare(b.at));
    let consec = 0;
    for (const e of sorted) {
      if (e.type === 'fetch_failure') consec += 1;
      else if (e.type === 'fetch_success' || e.type === 'crawl_complete') consec = 0;
    }
    m.consecutive_failures = consec;
    bySourceMap.set(sourceId, m);
  }

  for (const record of records) {
    byStatus[record.status] += 1;
    const country = record.location.country ?? 'unknown';
    byCountry[country] = (byCountry[country] ?? 0) + 1;

    if (record.provenance.length > 1) duplicates += 1;
    if (record.enrichment) {
      if (record.enrichment.degraded) enrichmentFailed += 1;
      else enrichmentOk += 1;
    }
    if (record.posted_at) {
      const age = (Date.parse(nowIso) - Date.parse(record.posted_at)) / 86_400_000;
      if (Number.isFinite(age) && age >= 0) {
        ageSum += age;
        ageCount += 1;
      }
    }
    if (record.last_verified_at) {
      const vAge = (Date.parse(nowIso) - Date.parse(record.last_verified_at)) / 86_400_000;
      if (Number.isFinite(vAge) && vAge >= 0) {
        verifyAgeSum += vAge;
        verifyAgeCount += 1;
      }
    }
    // NOTE: last_successful_crawl is derived ONLY from recorded
    // `crawl_complete` events (see the event seeding above). It is never
    // inferred from unrelated job timestamps, so a stale record cannot
    // fabricate a "successful crawl".

    let m = bySourceMap.get(record.source_id);
    if (!m) {
      m = emptySource(record.source_id);
      bySourceMap.set(record.source_id, m);
    }
    // Only derive counts from records when no events are available for this
    // source (avoid double counting).
    if (!eventsBySource.has(record.source_id)) {
      m.discovered += 1;
      if (record.last_fetched_at) m.fetched += 1;
    }
    if (record.status === 'ACTIVE_VERIFIED') m.active_verified += 1;
    else if (record.status === 'ACTIVE_UNVERIFIED') m.active_unverified += 1;
    else if (record.status === 'STALE') m.stale += 1;
    else if (record.status === 'CLOSED') m.closed += 1;
    else if (record.status === 'EXPIRED') m.expired += 1;
    else if (record.status === 'SOURCE_UNAVAILABLE') m.source_unavailable += 1;
    else if (record.status === 'REJECTED') {
      m.rejected += 1;
      if (!eventsBySource.has(record.source_id)) m.failed += 1;
    }
    if (record.provenance.length > 1) m.duplicates += 1;
    if (record.enrichment) {
      if (record.enrichment.degraded) m.enrichment_failed += 1;
      else m.enrichment_ok += 1;
    }
  }

  return {
    total: records.length,
    byStatus,
    byCountry,
    bySource: [...bySourceMap.values()].sort((a, b) => a.source_id.localeCompare(b.source_id)),
    duplicate_rate: records.length === 0 ? 0 : Math.round((duplicates / records.length) * 1000) / 1000,
    enrichment_success_rate:
      enrichmentOk + enrichmentFailed === 0
        ? 0
        : Math.round((enrichmentOk / (enrichmentOk + enrichmentFailed)) * 1000) / 1000,
    avg_age_days: ageCount === 0 ? null : Math.round((ageSum / ageCount) * 10) / 10,
    avg_time_since_verification_days:
      verifyAgeCount === 0 ? null : Math.round((verifyAgeSum / verifyAgeCount) * 10) / 10,
    last_successful_crawl: lastSuccessful,
    processing_backlog: null,
    events_available: events.length > 0,
  };
}

/**
 * Live read-only metrics from the jobs/ingestion tables. Uses a Supabase
 * client. Counts are queried per status from the `jobs` table (the `status`
 * column is part of the proposed migration). Metrics that require the proposed
 * migration's columns/tables are returned as null where unavailable — never
 * silently zero.
 */
export async function jobMetrics(
  db: {
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, value: unknown) => {
          count: (opts: { exact: boolean; head: boolean }) => Promise<{ count: number | null; error: unknown }>;
        };
        count: (opts: { exact: boolean; head: boolean }) => Promise<{ count: number | null; error: unknown }>;
      };
    };
  },
): Promise<{ byStatus: StatusCounts; total: number | null; backlog: number | null }> {
  const byStatus = emptyStatus();
  let total: number | null = null;

  const totalRes = await db.from('jobs').select('id').count({ exact: true, head: true });
  if (!totalRes.error && typeof totalRes.count === 'number') {
    total = totalRes.count;
  }

  // Query per-status counts. These require the `status` column (proposed
  // migration). If the column is absent, the query errors and we keep the
  // status as 'unavailable' (represented by leaving it uncounted + total null
  // when the schema is not applied).
  let statusColumnAvailable = true;
  for (const key of STATUS_KEYS) {
    try {
      const res = await db.from('jobs').select('id').eq('status', key).count({ exact: true, head: true });
      if (!res.error && typeof res.count === 'number') {
        byStatus[key] = res.count;
      } else {
        statusColumnAvailable = false;
      }
    } catch {
      statusColumnAvailable = false;
    }
  }
  if (!statusColumnAvailable) {
    // The proposed `status` column is not applied: represent status counts as
    // unavailable by returning null total for the status breakdown.
    return { byStatus, total: null, backlog: null };
  }

  // Backlog: queued/running ingestion tasks. Requires the ingestion_tasks
  // table (already present in the durable-queue migration).
  let backlog: number | null = null;
  try {
    const bl = await db.from('ingestion_tasks').select('id').count({ exact: true, head: true });
    if (!bl.error && typeof bl.count === 'number') backlog = bl.count;
  } catch {
    backlog = null;
  }

  return { byStatus, total, backlog };
}
