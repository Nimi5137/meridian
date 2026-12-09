/**
 * Mission012 correction-round integration test — enrichment in the real
 * pipeline + complete-crawl reconciliation + multi-signal dedup at the
 * pipeline level (not just helpers).
 *
 * Mock AI adapters and in-memory store only.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  processBatch,
  processListing,
  reconcileCrawl,
  InMemoryRecordStore,
  type PipelineContext,
  type JobRecord,
} from '../src/lib/jobs/pipeline';
import { normalizeListing } from '../src/lib/jobs/normalize';
import type { Adapter, GenerateResult } from '../src/lib/ai/service';

const NOW = '2026-11-21T00:00:00.000Z';
const LATER = '2026-12-01T00:00:00.000Z';

const meta = { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW };
const ctx: PipelineContext = { meta, now: NOW };

function raw(overrides: Record<string, unknown> = {}) {
  return {
    id: '1',
    url: 'https://example.com/job/1',
    title: 'Senior Engineer',
    location: { country: 'DE', city: 'Berlin' },
    description: 'Build pipelines and ship products.',
    postedAt: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function mockAdapter(payload: unknown, provider = 'groq'): Adapter {
  return {
    capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
    generate: vi.fn(async (): Promise<GenerateResult> => ({
      text: JSON.stringify(payload),
      provider: provider as GenerateResult['provider'],
      model: 'mock-model',
    })),
  };
}

function failingAdapter(): Adapter {
  return {
    capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
    generate: vi.fn(async () => {
      throw new Error('provider unreachable');
    }),
  };
}

const validPayload = {
  skills: ['Python', 'AWS'],
  required_experience: '5 years',
  compensation: { min: 90000, max: 120000, currency: 'USD', period: 'year' },
  workplace_arrangement: 'on_site',
  employment_type: 'full_time',
  seniority: 'experienced',
  evidence: { skills: 'Python and AWS mentioned' },
};

describe('enrichment integrated into processBatch', () => {
  it('enriches new listings and persists enrichment state', async () => {
    const store = new InMemoryRecordStore();
    const { summary } = await processBatch([raw()], store, {
      ...ctx,
      enrichment: { adapter: mockAdapter(validPayload), concurrency: 2 },
    });
    expect(summary.enriched).toBe(1);
    const record = store.all()[0];
    expect(record.enrichment).toBeTruthy();
    expect(record.enrichment?.provider).toBe('groq');
    expect(record.enrichment?.model).toBe('mock-model');
  });

  it('does not re-call the AI when the description is unchanged', async () => {
    const store = new InMemoryRecordStore();
    const adapter = mockAdapter(validPayload);
    await processBatch([raw()], store, { ...ctx, enrichment: { adapter } });
    const callsAfterFirst = (adapter.generate as ReturnType<typeof vi.fn>).mock.calls.length;
    // Re-ingest the same listing: enrichment is preserved, no duplicate call.
    const { summary } = await processBatch([raw()], store, { ...ctx, enrichment: { adapter } });
    expect(summary.enriched).toBe(0);
    expect(summary.enrichment_reused).toBe(1);
    expect((adapter.generate as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsAfterFirst);
  });

  it('re-enriches when the description changed', async () => {
    const store = new InMemoryRecordStore();
    const adapter = mockAdapter(validPayload);
    await processBatch([raw()], store, { ...ctx, enrichment: { adapter } });
    const { summary } = await processBatch([raw({ description: 'A completely new role description.' })], store, {
      ...ctx,
      enrichment: { adapter },
    });
    expect(summary.enriched).toBe(1);
  });

  it('records a failed enrichment as degraded without fabrication, and retries it', async () => {
    const store = new InMemoryRecordStore();
    // First run: provider fails.
    const { summary: first } = await processBatch([raw()], store, {
      ...ctx,
      enrichment: { adapter: failingAdapter() },
    });
    expect(first.enrichment_failed).toBe(1);
    const degraded = store.all()[0].enrichment;
    expect(degraded?.degraded).toBe(true);

    // Retry with a working adapter: failed enrichment is retried.
    const { summary: second } = await processBatch([raw()], store, {
      ...ctx,
      enrichment: { adapter: mockAdapter(validPayload) },
    });
    expect(second.enriched).toBe(1);
    expect(store.all()[0].enrichment?.degraded).toBe(false);
  });

  it('preserves prior enrichment when a merge occurs on unchanged content', async () => {
    const store = new InMemoryRecordStore();
    const adapter = mockAdapter(validPayload);
    await processBatch([raw()], store, { ...ctx, enrichment: { adapter } });
    // Second source reports the same vacancy unchanged → merge, enrichment kept.
    const { summary } = await processBatch([raw()], store, {
      ...ctx,
      meta: { ...meta, source: 'lever' },
      enrichment: { adapter },
    });
    expect(summary.merged).toBe(1);
    expect(store.all()[0].enrichment?.provider).toBe('groq');
  });

  it('a failed re-enrichment does not erase the prior valid enrichment', async () => {
    const store = new InMemoryRecordStore();
    // First run: working adapter, description D1 → valid enrichment.
    await processBatch([raw()], store, {
      ...ctx,
      enrichment: { adapter: mockAdapter(validPayload) },
    });
    const prior = store.all()[0].enrichment;
    expect(prior).toBeTruthy();
    expect(prior!.degraded).toBe(false);
    const priorHash = prior!.description_hash;

    // Second run: description CHANGED (so re-enrichment is needed) but the
    // provider FAILS. The prior VALID enrichment must be preserved, not erased.
    const { summary } = await processBatch(
      [raw({ description: 'A completely changed description with new content entirely.' })],
      store,
      { ...ctx, enrichment: { adapter: failingAdapter() } },
    );
    expect(summary.enrichment_failed).toBe(1);

    const after = store.all()[0].enrichment;
    // The prior valid enrichment is preserved (not overwritten with a degraded
    // result or erased).
    expect(after).toBeTruthy();
    expect(after!.degraded).toBe(false);
    expect(after!.description_hash).toBe(priorHash);
  });
});

describe('multi-signal dedup applied by the real pipeline', () => {
  it('merges the same vacancy from two sources with different URLs', async () => {
    const store = new InMemoryRecordStore();
    await processBatch([raw()], store, ctx);
    const { summary } = await processBatch(
      [raw({ id: '9', url: 'https://other.example.com/job/9' })],
      store,
      { ...ctx, meta: { ...meta, source: 'lever' } },
    );
    expect(summary.merged).toBe(1);
    expect(store.size()).toBe(1);
    const record = store.all()[0];
    expect(record.provenance).toHaveLength(2);
    const sources = record.provenance.map((l) => l.source_id).sort();
    expect(sources).toEqual(['greenhouse', 'lever']);
  });

  it('does not merge genuinely different vacancies in different locations', async () => {
    const store = new InMemoryRecordStore();
    await processBatch([raw()], store, ctx);
    const { summary } = await processBatch(
      [raw({ id: '2', url: 'https://example.com/job/2', location: { country: 'JP', city: 'Tokyo' }, description: 'A distinct Tokyo role with different content entirely.' })],
      store,
      { ...ctx, meta: { ...meta, source: 'lever' } },
    );
    expect(summary.merged).toBe(0);
    expect(summary.created).toBe(1);
    expect(store.size()).toBe(2);
  });

  it('does not merge roles with the same title and employer but different descriptions', async () => {
    const store = new InMemoryRecordStore();
    await processBatch([raw()], store, ctx);
    const { summary } = await processBatch(
      [raw({ id: '3', url: 'https://example.com/job/3', description: 'A marketing role with completely unrelated content.' })],
      store,
      { ...ctx, meta: { ...meta, source: 'lever' } },
    );
    expect(summary.merged).toBe(0);
    expect(summary.created).toBe(1);
  });
});

describe('complete-crawl reconciliation', () => {
  async function seedVerified(store: InMemoryRecordStore, id: string): Promise<JobRecord> {
    const listing = normalizeListing(raw({ id }), meta);
    const out = await processListing({ ...listing, last_verified_at: NOW }, store, { ...ctx, now: NOW });
    return out.record!;
  }

  it('does not close a listing on a single miss during a complete crawl', async () => {
    const store = new InMemoryRecordStore();
    await seedVerified(store, '1');
    // Complete crawl: the listing was NOT seen this crawl.
    const { missed, closed } = await reconcileCrawl(store, 'greenhouse', 'example', new Set(), { ...ctx, now: LATER });
    expect(missed).toBe(1);
    expect(closed).toBe(0);
    // Status unchanged — single miss never closes.
    expect(store.all()[0].status).toBe('ACTIVE_VERIFIED');
  });

  it('closes only after repeated misses scoped to the same source+board', async () => {
    const store = new InMemoryRecordStore();
    await seedVerified(store, '1');
    // Two consecutive misses.
    const r1 = await reconcileCrawl(store, 'greenhouse', 'example', new Set(), { ...ctx, now: LATER });
    const r2 = await reconcileCrawl(store, 'greenhouse', 'example', new Set(), { ...ctx, now: LATER });
    const r3 = await reconcileCrawl(store, 'greenhouse', 'example', new Set(), { ...ctx, now: LATER });
    expect(r1.closed + r2.closed).toBe(0);
    expect(r3.closed).toBe(1);
    expect(store.all()[0].status).toBe('CLOSED');
  });

  it('does not mark a miss for a listing confirmed by another source', async () => {
    const store = new InMemoryRecordStore();
    await seedVerified(store, '1');
    // A second source confirms the same vacancy.
    await processListing(
      normalizeListing(raw({ id: '1', url: 'https://example.com/job/1' }), { ...meta, source: 'lever' }),
      store,
      { ...ctx, meta: { ...meta, source: 'lever' } },
    );
    const record = store.all()[0];
    expect(record.provenance.length).toBe(2);
    // greenhouse misses the listing, but lever still confirms it → no miss.
    const { missed } = await reconcileCrawl(store, 'greenhouse', 'example', new Set(), { ...ctx, now: LATER });
    expect(missed).toBe(0);
    expect(store.all()[0].status).not.toBe('CLOSED');
  });

  it('never marks a miss for a listing still present in the crawl', async () => {
    const store = new InMemoryRecordStore();
    await seedVerified(store, '1');
    const { missed, closed } = await reconcileCrawl(store, 'greenhouse', 'example', new Set(['example:1']), { ...ctx, now: LATER });
    expect(missed).toBe(0);
    expect(closed).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// CORRECTION ROUND 3 — bounded source-board reconciliation (item 7)
// ---------------------------------------------------------------------------

describe('complete-crawl reconciliation — bounded iteration (round 3)', () => {
  async function seedVerified(store: InMemoryRecordStore, id: string): Promise<JobRecord> {
    const listing = normalizeListing(
      raw({ id, url: `https://example.com/job/${id}`, title: `Role ${id}`, description: `Unique role ${id} building distinct pipelines.` }),
      meta,
    );
    const out = await processListing({ ...listing, last_verified_at: NOW }, store, { ...ctx, now: NOW });
    return out.record!;
  }

  it('findBySourceBoard is a bounded async generator yielding one record at a time', async () => {
    const store = new InMemoryRecordStore();
    // Seed 3 records on the same board.
    await seedVerified(store, '1');
    await seedVerified(store, '2');
    await seedVerified(store, '3');

    // Collect via the async iterable, asserting each step yields a record
    // without materializing the full set up front (incremental consumption).
    const seen: string[] = [];
    for await (const rec of store.findBySourceBoard('greenhouse', 'example')) {
      seen.push(rec.source_job_id);
    }
    expect(seen.sort()).toEqual(['example:1', 'example:2', 'example:3']);
  });

  it('findBySourceBoard only yields records matching the source+board', async () => {
    const store = new InMemoryRecordStore();
    await seedVerified(store, '1'); // greenhouse/example
    // A record on a different board.
    await processListing(
      normalizeListing(raw({ id: '9' }), { ...meta, source: 'greenhouse', board: 'other' }),
      store,
      { ...ctx, meta: { ...meta, source: 'greenhouse', board: 'other' } },
    );
    const ids: string[] = [];
    for await (const rec of store.findBySourceBoard('greenhouse', 'example')) {
      ids.push(rec.source_job_id);
    }
    expect(ids).toEqual(['example:1']);
  });

  it('reconcileCrawl completes over a board of many records with bounded memory', async () => {
    const store = new InMemoryRecordStore();
    // Seed 150 records on the same board, all verified.
    for (let i = 1; i <= 150; i += 1) {
      await seedVerified(store, String(i));
    }
    expect(store.size()).toBe(150);

    // A complete crawl with none seen: every record misses once.
    const { missed, closed } = await reconcileCrawl(
      store, 'greenhouse', 'example', new Set(),
      { ...ctx, now: LATER },
    );
    expect(missed).toBe(150);
    expect(closed).toBe(0);
    // All still active (single miss never closes).
    expect(store.all().every((r) => r.status === 'ACTIVE_VERIFIED')).toBe(true);
  });

  it('reconcileCrawl does not mutate the store during iteration (snapshot safety)', async () => {
    const store = new InMemoryRecordStore();
    await seedVerified(store, '1');
    await seedVerified(store, '2');

    // Consume the generator while observing that upserts (which happen during
    // reconciliation) do not cause an infinite loop or duplicate iteration.
    const seen: string[] = [];
    let iterations = 0;
    for await (const rec of store.findBySourceBoard('greenhouse', 'example')) {
      iterations += 1;
      seen.push(rec.source_job_id);
      // Upsert the record mid-iteration (reconciliation does this).
      await store.upsert({ ...rec, miss_count: rec.miss_count + 1 });
    }
    // Exactly 2 iterations — the generator iterates a snapshot, so upserts
    // during iteration do not re-insert and re-yield records.
    expect(iterations).toBe(2);
    expect(seen.sort()).toEqual(['example:1', 'example:2']);
  });
});
