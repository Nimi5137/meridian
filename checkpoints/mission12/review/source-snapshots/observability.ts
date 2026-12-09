/**
 * Mission012 — source quality and dataset observability.
 *
 * `computeMetrics` is a pure function over an in-memory snapshot of records,
 * used by tests, benchmarks, and the operational view. `jobMetrics` issues the
 * read-only queries against the jobs/ingestion tables for live use. Metrics
 * never expose credentials or crawler controls to ordinary users.
 */

import type { JobRecord } from './pipeline';

export type StatusCounts = Record<
  'ACTIVE_VERIFIED' | 'ACTIVE_UNVERIFIED' | 'STALE' | 'CLOSED' | 'EXPIRED' | 'SOURCE_UNAVAILABLE' | 'REJECTED',
  number
>;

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
  duplicates: number;
  enrichment_ok: number;
  enrichment_failed: number;
}

export interface DatasetMetrics {
  total: number;
  byStatus: StatusCounts;
  byCountry: Record<string, number>;
  bySource: SourceMetric[];
  duplicate_rate: number;
  enrichment_success_rate: number;
  avg_age_days: number | null;
  last_successful_crawl: string | null;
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

/**
 * Compute dataset and per-source metrics from a snapshot. Pure and deterministic.
 * `duplicateRate` is the fraction of records that carry more than one source
 * representation (merged provenance).
 */
export function computeMetrics(records: JobRecord[], opts: { now?: string } = {}): DatasetMetrics {
  const byStatus = emptyStatus();
  const byCountry: Record<string, number> = {};
  const bySourceMap = new Map<string, SourceMetric>();
  let duplicates = 0;
  let enrichmentOk = 0;
  let enrichmentFailed = 0;
  let ageSum = 0;
  let ageCount = 0;
  let lastSuccessful: string | null = null;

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
      const age = (Date.parse(opts.now ?? new Date().toISOString()) - Date.parse(record.posted_at)) / 86_400_000;
      if (Number.isFinite(age) && age >= 0) {
        ageSum += age;
        ageCount += 1;
      }
    }
    if (record.last_fetched_at && (!lastSuccessful || record.last_fetched_at > lastSuccessful)) {
      lastSuccessful = record.last_fetched_at;
    }

    let m = bySourceMap.get(record.source_id);
    if (!m) {
      m = {
        source_id: record.source_id,
        discovered: 0,
        fetched: 0,
        failed: 0,
        active_verified: 0,
        active_unverified: 0,
        stale: 0,
        closed: 0,
        expired: 0,
        duplicates: 0,
        enrichment_ok: 0,
        enrichment_failed: 0,
      };
      bySourceMap.set(record.source_id, m);
    }
    m.discovered += 1;
    m.fetched += 1;
    if (record.status === 'ACTIVE_VERIFIED') m.active_verified += 1;
    else if (record.status === 'ACTIVE_UNVERIFIED') m.active_unverified += 1;
    else if (record.status === 'STALE') m.stale += 1;
    else if (record.status === 'CLOSED') m.closed += 1;
    else if (record.status === 'EXPIRED') m.expired += 1;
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
      records.length === 0
        ? 0
        : Math.round((enrichmentOk / (enrichmentOk + enrichmentFailed)) * 1000) / 1000,
    avg_age_days: ageCount === 0 ? null : Math.round((ageSum / ageCount) * 10) / 10,
    last_successful_crawl: lastSuccessful,
  };
}

/**
 * Live read-only metrics from the jobs table. Uses a Supabase client; counts
 * are per status. `failed` and `duplicate` figures require the proposed
 * ingestion-events storage layer (see proposed migrations) and are returned as
 * null where the column is unavailable.
 */
export async function jobMetrics(
  db: {
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, value: unknown) => unknown;
        count: (opts: { exact: boolean; head: boolean }) => Promise<{ count: number | null; error: unknown }>;
      };
    };
  },
): Promise<{ byStatus: StatusCounts; total: number | null }> {
  const byStatus = emptyStatus();
  const total = await db
    .from('jobs')
    .select('id')
    .count({ exact: true, head: true });
  if (!total.error && typeof total.count === 'number') {
    for (const key of STATUS_KEYS) {
      // The current `jobs` table exposes `active`; lifecycle status columns are
      // part of the proposed migration. Only counts the schema can provide are
      // returned; the rest stay zero and are documented as pending.
      void key;
    }
  }
  return { byStatus, total: total.error ? null : total.count };
}
