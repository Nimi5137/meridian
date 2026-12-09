/**
 * Mission012 correction-round 6 — stream-safe canonical merging in
 * `CollectingRecordStore.findBySourceBoard()`.
 *
 * Round 5 yielded buffered records first and merged base-store provenance into
 * them AFTER they were already yielded. Because an async-iterator consumer
 * processes each yielded record immediately (e.g. `reconcileCrawl` inspects
 * provenance and calls `upsert`), that merge-after-yield was unsafe: the
 * consumer could act on incomplete provenance, and a later merge could target an
 * object the consumer had already replaced.
 *
 * These tests exercise the ACTUAL async-iterator consumption order and verify
 * that all available base-store provenance is merged into a canonical object
 * BEFORE it is yielded.
 */

import { describe, it, expect } from 'vitest';

import {
  CollectingRecordStore,
  InMemoryRecordStore,
  recordKey,
  reconcileCrawl,
  toRecord,
  type JobRecord,
  type PipelineContext,
  type RecordStore,
} from '../src/lib/jobs/pipeline';
import { initialState } from '../src/lib/jobs/lifecycle';
import { normalizeListing, type RawListing } from '../src/lib/jobs/normalize';
import type { SourceLink } from '../src/lib/jobs/dedupe';

const NOW = '2026-11-21T00:00:00.000Z';
const LATER = '2026-12-01T00:00:00.000Z';

function link(sourceId: string, sourceJobId: string, url: string): SourceLink {
  return {
    source_id: sourceId,
    source_job_id: sourceJobId,
    canonical_url: url,
    original_url: url,
    first_seen_at: NOW,
    last_seen_at: NOW,
  };
}

function rawListing(id: string, url: string, title: string, description: string, city = 'Berlin'): RawListing {
  return {
    id,
    url,
    title,
    location: { country: 'DE', city },
    description,
  };
}

/** Build a JobRecord with controllable provenance. Same employer/title/location
 *  → same dedupe_key (canonical identity), regardless of source_job_id/URL. */
function makeRecord(opts: {
  id: string;
  url: string;
  title?: string;
  description?: string;
  city?: string;
  provenance?: SourceLink[];
}): JobRecord {
  const listing = normalizeListing(
    rawListing(opts.id, opts.url, opts.title ?? 'Senior Engineer', opts.description ?? 'Build pipelines.', opts.city),
    { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
  );
  const state = initialState(listing.posted_at, listing.discovered_at);
  const prov = opts.provenance ?? [link('greenhouse', listing.source_job_id, opts.url)];
  return toRecord({ ...listing, last_verified_at: null }, state, prov, null);
}

/** CollectingRecordStore with the private indexes exposed for assertion. */
function inspectable(store: CollectingRecordStore) {
  return store as unknown as {
    buffered: JobRecord[];
    byRecordKey: Map<string, JobRecord>;
    byDedupeKey: Map<string, JobRecord>;
  };
}

const ctx: PipelineContext = {
  meta: { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
  now: NOW,
};

describe('CollectingRecordStore.findBySourceBoard — merge-before-consumption (round 6)', () => {
  it('1. merges all base-store provenance into the canonical BEFORE yielding it', async () => {
    const base = new InMemoryRecordStore();
    // Base canonical A: two provenance links, one an another-source confirmation.
    await base.upsert(
      makeRecord({
        id: 'A1',
        url: 'https://example.com/job/A1',
        provenance: [
          link('greenhouse', 'example:A1', 'https://example.com/job/A1'),
          link('lever', 'example:L1', 'https://example.com/job/L1'),
        ],
      }),
    );
    const collecting = new CollectingRecordStore(base);
    // Buffer B: same dedupe_key, different ingestion identity, INCOMPLETE
    // provenance (only its own link).
    await collecting.upsert(
      makeRecord({
        id: 'B1',
        url: 'https://example.com/job/B1',
        provenance: [link('greenhouse', 'example:B1', 'https://example.com/job/B1')],
      }),
    );

    const seen: JobRecord[] = [];
    for await (const record of collecting.findBySourceBoard('greenhouse', 'example')) {
      seen.push(record);
      // AT YIELD TIME (not after completion) both base links must be present.
      const ids = record.provenance.map((l) => l.source_job_id);
      expect(ids).toContain('example:A1');
      expect(ids).toContain('example:L1');
    }

    // Exactly one canonical yielded — the buffered one, fully merged.
    expect(seen).toHaveLength(1);
    expect(seen[0].source_job_id).toBe('example:B1');
  });

  it('2. reconcileCrawl sees another-source provenance before lifecycle reconciliation', async () => {
    const base = new InMemoryRecordStore();
    // Base canonical A: confirmed by another source (lever).
    await base.upsert(
      makeRecord({
        id: 'A1',
        url: 'https://example.com/job/A1',
        provenance: [
          link('greenhouse', 'example:A1', 'https://example.com/job/A1'),
          link('lever', 'example:L1', 'https://example.com/job/L1'),
        ],
      }),
    );
    const collecting = new CollectingRecordStore(base);
    // Buffer B: same vacancy, incomplete provenance (greenhouse only).
    await collecting.upsert(
      makeRecord({
        id: 'B1',
        url: 'https://example.com/job/B1',
        provenance: [link('greenhouse', 'example:B1', 'https://example.com/job/B1')],
      }),
    );

    // The lever confirmation must be visible BEFORE reconciliation decides
    // whether to count a source-specific miss.
    const { missed, closed } = await reconcileCrawl(
      collecting,
      'greenhouse',
      'example',
      new Set(),
      { ...ctx, now: LATER },
    );

    expect(missed).toBe(0);
    expect(closed).toBe(0);
  });

  it('3. a consumer upsert during iteration cannot cause post-yield mutation of an obsolete object', async () => {
    const base = new InMemoryRecordStore();
    // Base canonical A matching buffered B1, with extra another-source provenance.
    await base.upsert(
      makeRecord({
        id: 'A1',
        url: 'https://example.com/job/A1',
        provenance: [
          link('greenhouse', 'example:A1', 'https://example.com/job/A1'),
          link('lever', 'example:L1', 'https://example.com/job/L1'),
        ],
      }),
    );
    const collecting = new CollectingRecordStore(base);
    const b1 = makeRecord({
      id: 'B1',
      url: 'https://example.com/job/B1',
      provenance: [link('greenhouse', 'example:B1', 'https://example.com/job/B1')],
    });
    const b2 = makeRecord({
      id: 'B2',
      url: 'https://example.com/job/B2',
      title: 'Data Scientist',
      provenance: [link('greenhouse', 'example:B2', 'https://example.com/job/B2')],
    });
    await collecting.upsert(b1);
    await collecting.upsert(b2);
    const ix = inspectable(collecting);

    const yielded: JobRecord[] = [];
    let b1AtYield: JobRecord | null = null;
    let b1ProvAtYield = 0;
    for await (const record of collecting.findBySourceBoard('greenhouse', 'example')) {
      yielded.push(record);
      if (record.source_job_id === 'example:B1') {
        b1AtYield = record;
        b1ProvAtYield = record.provenance.length;
        // Consumer upserts a replacement (simulating reconciliation), which
        // replaces the buffered B1 object.
        const updated: JobRecord = {
          ...record,
          miss_count: record.miss_count + 1,
          provenance: record.provenance,
        };
        await collecting.upsert(updated);
      }
    }

    // B1 was yielded with the merged another-source provenance already present.
    expect(b1AtYield!.provenance.some((l) => l.source_id === 'lever')).toBe(true);

    // The final buffered B1 is the consumer's updated object (replaced), still
    // carrying the full merged provenance.
    const finalB1 = ix.byRecordKey.get(recordKey(b1))!;
    expect(finalB1).not.toBe(b1AtYield);
    expect(finalB1.provenance.some((l) => l.source_id === 'lever')).toBe(true);
    expect(finalB1.miss_count).toBe(b1AtYield!.miss_count + 1);

    // The obsolete object was NOT mutated after it was yielded/replaced.
    expect(b1AtYield!.provenance.length).toBe(b1ProvAtYield);

    // B2 (yielded after B1's replacement) is intact and is the current buffered
    // object.
    const b2Yielded = yielded.find((r) => r.source_job_id === 'example:B2')!;
    expect(b2Yielded.provenance).toHaveLength(1);
    expect(ix.byRecordKey.get(recordKey(b2))).toBe(b2Yielded);

    // Each canonical yielded exactly once.
    expect(yielded.filter((r) => r.source_job_id === 'example:B1')).toHaveLength(1);
    expect(yielded.filter((r) => r.source_job_id === 'example:B2')).toHaveLength(1);
  });

  it('4. buffered records absent from the base store are still yielded exactly once', async () => {
    const base = new InMemoryRecordStore();
    const collecting = new CollectingRecordStore(base);
    await collecting.upsert(makeRecord({ id: 'A1', url: 'https://example.com/job/A1' }));
    await collecting.upsert(
      makeRecord({ id: 'B1', url: 'https://example.com/job/B1', title: 'Data Scientist' }),
    );

    const yielded: string[] = [];
    for await (const record of collecting.findBySourceBoard('greenhouse', 'example')) {
      yielded.push(record.source_job_id);
    }

    expect(yielded.sort()).toEqual(['example:A1', 'example:B1']);
    expect(yielded.filter((id) => id === 'example:A1')).toHaveLength(1);
    expect(yielded.filter((id) => id === 'example:B1')).toHaveLength(1);
  });

  it('5. a large board is processed incrementally without accumulating it in memory', async () => {
    // Base store whose findBySourceBoard is a generator that counts how many
    // records it has yielded so far — used to prove the collecting store does
    // not drain/accumulate the whole board before yielding.
    class CountingBaseStore {
      public yieldedCount = 0;
      private records: JobRecord[] = [];
      add(r: JobRecord): void {
        this.records.push(r);
      }
      async *findBySourceBoard(sourceId: string, board: string): AsyncIterable<JobRecord> {
        for (const r of this.records) {
          if (
            r.provenance.some(
              (l) => l.source_id === sourceId && l.source_job_id.startsWith(`${board}:`),
            )
          ) {
            this.yieldedCount += 1;
            yield r;
          }
        }
      }
      async getBySourceJobId(): Promise<JobRecord | null> {
        return null;
      }
      async getByCanonicalUrl(): Promise<JobRecord | null> {
        return null;
      }
      async findCandidates(): Promise<JobRecord[]> {
        return [];
      }
      async upsert(r: JobRecord): Promise<JobRecord> {
        this.records.push(r);
        return r;
      }
      async upsertProvenance(): Promise<void> {}
    }

    const base = new CountingBaseStore();
    // 1000 distinct base-only canonicals (distinct dedupe_keys), no buffered match.
    for (let i = 1; i <= 1000; i += 1) {
      base.add(
        makeRecord({
          id: `N${i}`,
          url: `https://example.com/job/N${i}`,
          title: `Role ${i}`,
          description: `Unique role ${i} building distinct pipelines.`,
        }),
      );
    }
    const collecting = new CollectingRecordStore(base as unknown as RecordStore);
    // One buffered record with no base match (yielded in pass 2).
    await collecting.upsert(
      makeRecord({ id: 'Z1', url: 'https://example.com/job/Z1', title: 'Zebra Role', description: 'Unique zebra role.' }),
    );

    const yielded: string[] = [];
    let baseYieldedAtFirstYield = -1;
    for await (const record of collecting.findBySourceBoard('greenhouse', 'example')) {
      yielded.push(record.source_job_id);
      if (baseYieldedAtFirstYield < 0) baseYieldedAtFirstYield = base.yieldedCount;
    }

    // At the FIRST yield the base generator had produced only a tiny number of
    // records — the board was NOT accumulated in full before yielding.
    expect(baseYieldedAtFirstYield).toBeLessThan(10);
    // All records yielded: 1000 base + 1 buffered.
    expect(yielded).toHaveLength(1001);
    expect(yielded).toContain('example:Z1');
  });
});
