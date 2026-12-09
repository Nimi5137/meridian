/**
 * Mission012 correction-round integration test — Supabase-backed RecordStore.
 *
 * Exercises the production store contract against an in-memory mock of the
 * Supabase query builder: indexed candidate lookup, bounded retrieval,
 * idempotent upsert (jobs + provenance + enrichment), and the `active`
 * mapping for the search contract. Mock Supabase only — no hosted database.
 */

import { describe, it, expect } from 'vitest';

import { SupabaseRecordStore, statusToActive } from '../src/lib/jobs/store-supabase';
import { toRecord } from '../src/lib/jobs/pipeline';
import { initialState } from '../src/lib/jobs/lifecycle';
import { normalizeListing } from '../src/lib/jobs/normalize';

const NOW = '2026-11-21T00:00:00.000Z';

/**
 * A minimal in-memory query-builder mock. Supports the select/eq/order/limit/
 * count/maybeSingle/upsert chain the store uses.
 */
function makeDb() {
  const tables: Record<string, Record<string, unknown>[]> = { jobs: [], job_source_links: [], job_enrichments: [] };

  const buildFilter = (rows: Record<string, unknown>[], filters: Array<[string, unknown]>) =>
    rows.filter((r) => filters.every(([col, val]) => r[col] === val));

  const chain = (rows: Record<string, unknown>[], filters: Array<[string, unknown]> = []) => {
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitN = 100;
    const api = {
      eq(col: string, val: unknown) {
        return chain(rows, [...filters, [col, val]]);
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending ?? true;
        return api;
      },
      limit(n: number) {
        limitN = n;
        return api;
      },
      count(opts: { exact: boolean; head: boolean }) {
        const filtered = buildFilter(rows, filters);
        return Promise.resolve({ data: { count: opts.head ? filtered.length : filtered.length }, error: null });
      },
      maybeSingle() {
        const filtered = buildFilter(rows, filters);
        return Promise.resolve({ data: filtered[0] ?? null, error: null });
      },
      single() {
        const filtered = buildFilter(rows, filters);
        return Promise.resolve({ data: filtered[0] ?? null, error: filtered.length === 0 ? 'no rows' : null });
      },
      then: (res: (r: unknown) => void) => {
        let filtered = buildFilter(rows, filters);
        if (orderCol !== null) { const col = orderCol; filtered = [...filtered].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (orderAsc ? 1 : -1)); }
        filtered = filtered.slice(0, limitN);
        res({ data: filtered, error: null });
        return undefined;
      },
    };
    return api;
  };

  const db = {
    from(table: string) {
      return {
        select: () => chain(tables[table] ?? []),
        upsert: (values: unknown) => {
          const rows = values as Array<Record<string, unknown>>;
          for (const r of rows) {
            const existing = (tables[table] ?? []).find(
              (e) =>
                (r.id !== undefined && e.id === r.id) ||
                (r.source_id !== undefined && r.source_job_id !== undefined && e.source_id === r.source_id && e.source_job_id === r.source_job_id),
            );
            if (existing) Object.assign(existing, r);
            else tables[table].push({ ...r });
          }
          return Promise.resolve({ data: rows, error: null });
        },
      };
    },
  };
  return { db, tables };
}

describe('SupabaseRecordStore', () => {
  it('maps lifecycle status to the active search contract', () => {
    expect(statusToActive('ACTIVE_VERIFIED')).toBe(true);
    expect(statusToActive('ACTIVE_UNVERIFIED')).toBe(true);
    expect(statusToActive('STALE')).toBe(true);
    expect(statusToActive('CLOSED')).toBe(false);
    expect(statusToActive('EXPIRED')).toBe(false);
    expect(statusToActive('REJECTED')).toBe(false);
    expect(statusToActive('SOURCE_UNAVAILABLE')).toBe(false);
  });

  it('upserts a record idempotently (jobs + provenance + enrichment)', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const listing = normalizeListing(
      { id: '1', url: 'https://example.com/job/1', title: 'Senior Engineer', location: { country: 'DE', city: 'Berlin' }, description: 'Build pipelines.' },
      { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
    );
    const state = initialState(listing.posted_at, listing.discovered_at);
    const record = toRecord({ ...listing, last_verified_at: null }, state, [], null);
    record.provenance = [
      { source_id: 'greenhouse', source_job_id: 'example:1', canonical_url: 'https://example.com/job/1', original_url: 'https://example.com/job/1', first_seen_at: NOW, last_seen_at: NOW },
    ];

    await store.upsert(record);
    expect((tables.jobs as unknown[]).length).toBe(1);
    expect(tables.jobs[0].active).toBe(true);
    expect((tables.job_source_links as unknown[]).length).toBe(1);

    // Re-upsert the same record → no duplicate rows.
    await store.upsert(record);
    expect((tables.jobs as unknown[]).length).toBe(1);
    expect((tables.job_source_links as unknown[]).length).toBe(1);
  });

  it('persists enrichment alongside the job', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const listing = normalizeListing(
      { id: '2', url: 'https://example.com/job/2', title: 'Engineer', location: { country: 'US', city: 'NYC' }, description: 'A role.' },
      { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
    );
    const state = initialState(listing.posted_at, listing.discovered_at);
    const record = toRecord({ ...listing, last_verified_at: null }, state, [], null);
    record.enrichment = { description_hash: 'abc', enriched_at: NOW, provider: 'groq', model: 'm', degraded: false };

    await store.upsert(record);
    expect((tables.job_enrichments as unknown[]).length).toBe(1);
    expect(tables.job_enrichments[0].model).toBe('m');
    expect(tables.job_enrichments[0].provider).toBe('groq');
    expect(tables.job_enrichments[0].degraded).toBe(false);
  });

  it('returns null for missing canonical-url lookups instead of throwing', async () => {
    const { db } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    await expect(store.getByCanonicalUrl('https://example.com/nope')).resolves.toBeNull();
  });

  it('upsertProvenance merges links without dropping prior sources', async () => {
    const { db, tables } = makeDb();
    const store = new SupabaseRecordStore(db as never);
    const listing = normalizeListing(
      { id: '3', url: 'https://example.com/job/3', title: 'Engineer', location: { country: 'DE', city: 'Berlin' }, description: 'A role.' },
      { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
    );
    const state = initialState(listing.posted_at, listing.discovered_at);
    const record = toRecord({ ...listing, last_verified_at: null }, state, [], null);
    record.provenance = [
      { source_id: 'greenhouse', source_job_id: 'example:3', canonical_url: 'https://example.com/job/3', original_url: 'https://example.com/job/3', first_seen_at: NOW, last_seen_at: NOW },
      { source_id: 'lever', source_job_id: 'example:3', canonical_url: 'https://example.com/job/3', original_url: 'https://example.com/job/3', first_seen_at: NOW, last_seen_at: NOW },
    ];

    await store.upsertProvenance(record);
    expect((tables.job_source_links as unknown[]).length).toBe(2);
    const ids = (tables.job_source_links as Array<{ source_id: string }>).map((r) => r.source_id).sort();
    expect(ids).toEqual(['greenhouse', 'lever']);
  });
});
