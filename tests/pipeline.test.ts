import { describe, it, expect } from 'vitest';
import {
  processBatch,
  processListing,
  InMemoryRecordStore,
  type PipelineContext,
} from '../src/lib/jobs/pipeline';
import { normalizeListing } from '../src/lib/jobs/normalize';

const now = '2026-11-21T00:00:00.000Z';
const meta = { source: 'greenhouse', board: 'example', company: 'Example Co', now };
const ctx: PipelineContext = { meta, now };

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

describe('processBatch ingestion', () => {
  it('creates new listings as ACTIVE_UNVERIFIED', async () => {
    const store = new InMemoryRecordStore();
    const { outcomes, summary } = await processBatch([raw()], store, ctx);
    expect(summary.created).toBe(1);
    expect(outcomes[0].action).toBe('created');
    expect(outcomes[0].record?.status).toBe('ACTIVE_UNVERIFIED');
    expect(outcomes[0].record?.last_verified_at).toBeNull();
  });

  it('is idempotent: re-ingesting the same batch does not create duplicates', async () => {
    const store = new InMemoryRecordStore();
    const distinct = raw({ id: '2', url: 'https://example.com/job/2', title: 'Staff Engineer', description: 'A different, distinct role.' });
    await processBatch([raw(), distinct], store, ctx);
    const again = await processBatch([raw(), distinct], store, ctx);
    expect(again.summary.created).toBe(0);
    expect(again.summary.updated).toBe(2);
    expect(store.size()).toBe(2);
  });

  it('merges the same vacancy from a second source into one canonical record', async () => {
    const store = new InMemoryRecordStore();
    await processBatch([raw()], store, ctx);
    const candidate = raw({
      id: '1',
      url: 'https://example.com/job/1',
      title: 'Senior Engineer',
      location: { country: 'DE', city: 'Berlin' },
      description: 'Build pipelines and ship products.',
    });
    const { summary } = await processBatch([candidate], store, { ...ctx, meta: { ...meta, source: 'lever' } });
    expect(summary.merged).toBe(1);
    expect(store.size()).toBe(1);
    const record = await store.getByCanonicalUrl('https://example.com/job/1');
    expect(record?.provenance.length).toBe(2);
  });

  it('does not merge the same employer+role in different locations', async () => {
    const store = new InMemoryRecordStore();
    await processBatch([raw({ location: { country: 'DE', city: 'Berlin' } })], store, ctx);
    const tokyo = raw({ id: '1', url: 'https://example.com/job/1', location: { country: 'JP', city: 'Tokyo' }, description: 'A different local role entirely.' });
    const { summary } = await processBatch([tokyo], store, { ...ctx, meta: { ...meta, source: 'lever' } });
    expect(summary.merged).toBe(0);
    expect(summary.created).toBe(1);
    expect(store.size()).toBe(2);
  });

  it('rejects malformed listings without aborting the batch', async () => {
    const store = new InMemoryRecordStore();
    const { summary } = await processBatch([raw(), { title: 'no id' }, raw({ id: '3', url: 'https://example.com/job/3', title: 'Product Manager', description: 'A distinct product role.' })], store, ctx);
    expect(summary.rejected).toBe(1);
    expect(summary.created).toBe(2);
  });

  it('does not copy a stale source_job_id from a different board into the DLQ', async () => {
    const store = new InMemoryRecordStore();
    const jobtechCtx: PipelineContext = {
      now,
      meta: { source: 'jobtech', board: 'all', company: 'Swedish Public Employment Service', now },
    };
    const malformed = {
      source_job_id: 'recent24h:31591820',
      title: 'Role with a stale cross-board identifier',
      url: 'https://arbetsformedlingen.se/platsbanken/annonser/31591820',
    };
    const { outcomes, summary } = await processBatch([malformed], store, jobtechCtx);
    expect(summary.rejected).toBe(1);
    expect(outcomes[0].action).toBe('rejected');
    expect(outcomes[0].sourceJobId).toBeUndefined();
  });

  it('quarantines listings without a valid HTTPS URL without aborting the rest of the batch', async () => {
    const store = new InMemoryRecordStore();
    const missingUrl = raw({ id: 'missing-url', url: '', title: 'Role without a listing link' });
    const validUrl = raw({ id: 'valid-url', url: 'https://example.com/job/valid-url', title: 'Valid Engineer' });
    const { outcomes, summary } = await processBatch([missingUrl, validUrl], store, ctx);
    expect(summary.rejected).toBe(1);
    expect(summary.created).toBe(1);
    expect(store.size()).toBe(1);
    expect(outcomes[0]).toMatchObject({
      action: 'rejected',
      reason: 'Listing is missing a valid HTTPS URL',
      sourceJobId: 'example:missing-url',
      title: 'Role without a listing link',
    });
  });

  it('verifies a listing and preserves the original posting date on refresh', async () => {
    const store = new InMemoryRecordStore();
    const created = await processBatch([raw()], store, ctx);
    const record = created.outcomes[0].record!;
    // Simulate a verified-active refresh.
    const refreshed = await processListing(
      { ...normalizeListing(raw(), meta), last_verified_at: now },
      store,
      { ...ctx, now: '2026-12-21T00:00:00.000Z' },
    );
    expect(refreshed.record?.status).toBe('ACTIVE_VERIFIED');
    expect(refreshed.record?.posted_at).toBe('2026-11-01T00:00:00.000Z');
    expect(record.posted_at).toBe('2026-11-01T00:00:00.000Z');
  });

  it('is recoverable: a partial batch can be re-run safely', async () => {
    const store = new InMemoryRecordStore();
    const distinct = raw({ id: '2', url: 'https://example.com/job/2', title: 'Staff Engineer', description: 'A different, distinct role.' });
    await processBatch([raw(), distinct], store, ctx);
    // Worker crash mid-batch is safe: re-running the same batch is idempotent.
    const rerun = await processBatch([raw(), distinct], store, ctx);
    expect(rerun.summary.created).toBe(0);
    expect(store.size()).toBe(2);
  });
});
