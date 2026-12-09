/**
 * Mission012 correction-round 5 — direct `CollectingRecordStore` tests.
 *
 * Reproduces the round-4 canonical-buffer-replacement defect: `index()` removed
 * an older buffered record with the same `dedupe_key` from the indexes, but
 * `upsert()` only replaced the buffered-array entry when the ingestion identity
 * (`recordKey`) matched, so a stale canonical record survived into `clear()`.
 *
 * These tests exercise `CollectingRecordStore` DIRECTLY (not only through the
 * worker pipeline): canonical replacement, provenance preservation, and
 * canonical-identity deduplication across the buffer and base store.
 */

import { describe, it, expect } from 'vitest';

import {
  CollectingRecordStore,
  InMemoryRecordStore,
  recordKey,
  toRecord,
  type JobRecord,
} from '../src/lib/jobs/pipeline';
import { initialState } from '../src/lib/jobs/lifecycle';
import { normalizeListing, type RawListing } from '../src/lib/jobs/normalize';

const NOW = '2026-11-21T00:00:00.000Z';

function rawListing(id: string, url: string, title: string, description: string, city = 'Berlin'): RawListing {
  return {
    id,
    url,
    title,
    location: { country: 'DE', city },
    description,
  };
}

/** Build a JobRecord with the given ingestion identity and canonical content.
 *  Two records with the same employer/title/location share a `dedupe_key`
 *  (canonical identity) regardless of source_job_id or URL. */
function makeRecord(opts: {
  id: string;
  url: string;
  title?: string;
  description?: string;
  city?: string;
}): JobRecord {
  const listing = normalizeListing(
    rawListing(opts.id, opts.url, opts.title ?? 'Senior Engineer', opts.description ?? 'Build pipelines.', opts.city),
    { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
  );
  const state = initialState(listing.posted_at, listing.discovered_at);
  const record = toRecord({ ...listing, last_verified_at: null }, state, [], null);
  record.provenance = [
    {
      source_id: 'greenhouse',
      source_job_id: listing.source_job_id,
      canonical_url: opts.url,
      original_url: opts.url,
      first_seen_at: NOW,
      last_seen_at: NOW,
    },
  ];
  return record;
}

/** CollectingRecordStore with the private indexes exposed for assertion. */
function inspectable(store: CollectingRecordStore) {
  return store as unknown as {
    buffered: JobRecord[];
    byRecordKey: Map<string, JobRecord>;
    byDedupeKey: Map<string, JobRecord>;
    byCanonicalUrl: Map<string, JobRecord>;
    byEmployer: Map<string, Set<string>>;
    byTitle: Map<string, Set<string>>;
    byCountry: Map<string, Set<string>>;
  };
}

describe('CollectingRecordStore — canonical buffer replacement (round 5)', () => {
  it('1. two records with different (source_id, source_job_id) but the same dedupe_key collapse to one canonical record in clear()', async () => {
    const base = new InMemoryRecordStore();
    const store = new CollectingRecordStore(base);
    // Same employer/title/location → same dedupe_key. Different id → different
    // ingestion identity (recordKey).
    const a = makeRecord({ id: 'A1', url: 'https://example.com/job/A1' });
    const b = makeRecord({ id: 'B1', url: 'https://example.com/job/B1' });
    expect(a.dedupe_key).toBe(b.dedupe_key);
    expect(a.source_job_id).not.toBe(b.source_job_id);

    await store.upsert(a);
    await store.upsert(b);

    const cleared = store.clear();
    // The old buffered entry must NOT survive as a second canonical record.
    expect(cleared).toHaveLength(1);
    expect(cleared[0].dedupe_key).toBe(a.dedupe_key);
  });

  it('2. the replacement retains BOTH source representations in provenance', async () => {
    const base = new InMemoryRecordStore();
    const store = new CollectingRecordStore(base);
    const a = makeRecord({ id: 'A1', url: 'https://example.com/job/A1' });
    const b = makeRecord({ id: 'B1', url: 'https://example.com/job/B1' });

    await store.upsert(a);
    await store.upsert(b);

    const cleared = store.clear();
    expect(cleared).toHaveLength(1);
    const provIds = cleared[0].provenance.map((l) => l.source_job_id).sort();
    expect(provIds).toEqual(['example:A1', 'example:B1']);
  });

  it('3. replacing a record with the same ingestion identity still works', async () => {
    const base = new InMemoryRecordStore();
    const store = new CollectingRecordStore(base);
    const a1 = makeRecord({ id: 'A1', url: 'https://example.com/job/A1' });
    // Same source_job_id (same ingestion identity), updated content.
    const a2 = makeRecord({ id: 'A1', url: 'https://example.com/job/A1', title: 'Principal Engineer' });

    await store.upsert(a1);
    await store.upsert(a2);

    const cleared = store.clear();
    expect(cleared).toHaveLength(1);
    // The latest content is retained.
    expect(cleared[0].title_normalized).toBe('principal engineer');
  });

  it('4. a buffered record and a base-store record with the same canonical identity yield ONE candidate with merged provenance', async () => {
    const base = new InMemoryRecordStore();
    // Pre-seed the BASE store with canonical A.
    await base.upsert(makeRecord({ id: 'A1', url: 'https://example.com/job/A1' }));
    const store = new CollectingRecordStore(base);
    // Buffer canonical B — same dedupe_key, different ingestion identity.
    await store.upsert(makeRecord({ id: 'B1', url: 'https://example.com/job/B1' }));

    const candidates = await store.findCandidates({
      source_id: 'greenhouse',
      employerName: 'Example Co',
      title: 'senior engineer',
      country: 'DE',
      limit: 50,
    });

    // One canonical candidate, not two.
    expect(candidates).toHaveLength(1);
    // Buffered (most recently updated) record wins; base provenance merged in.
    const provIds = candidates[0].provenance.map((l) => l.source_job_id).sort();
    expect(provIds).toEqual(['example:A1', 'example:B1']);
  });

  it('5. findBySourceBoard() does not yield duplicate canonical records for the same vacancy under different ingestion identities', async () => {
    const base = new InMemoryRecordStore();
    // Base store holds canonical A (source_job_id example:A1, board link).
    await base.upsert(makeRecord({ id: 'A1', url: 'https://example.com/job/A1' }));
    const store = new CollectingRecordStore(base);
    // Buffer canonical B: same dedupe_key, different ingestion identity, and a
    // provenance link for the same source+board.
    await store.upsert(makeRecord({ id: 'B1', url: 'https://example.com/job/B1' }));

    const yielded: JobRecord[] = [];
    for await (const record of store.findBySourceBoard('greenhouse', 'example')) {
      yielded.push(record);
    }

    expect(yielded).toHaveLength(1);
    const provIds = yielded[0].provenance.map((l) => l.source_job_id).sort();
    expect(provIds).toEqual(['example:A1', 'example:B1']);
  });

  it('6. two genuinely distinct vacancies from the same employer with similar titles are NOT collapsed', async () => {
    const base = new InMemoryRecordStore();
    const store = new CollectingRecordStore(base);
    // Same employer, similar titles, different city → different dedupe_key
    // (canonical identity includes location). Genuinely distinct vacancies.
    const x = makeRecord({ id: 'X1', url: 'https://example.com/job/X1', title: 'Senior Engineer', city: 'Berlin' });
    const y = makeRecord({ id: 'Y1', url: 'https://example.com/job/Y1', title: 'Senior Engineer', city: 'Munich' });
    expect(x.dedupe_key).not.toBe(y.dedupe_key);

    await store.upsert(x);
    await store.upsert(y);

    const cleared = store.clear();
    expect(cleared).toHaveLength(2);

    // findCandidates must also preserve both.
    const store2 = new CollectingRecordStore(new InMemoryRecordStore());
    await store2.upsert(x);
    await store2.upsert(y);
    const candidates = await store2.findCandidates({ source_id: 'greenhouse', employerName: 'Example Co', title: 'senior engineer', limit: 50 });
    expect(candidates).toHaveLength(2);
  });

  it('7. after multiple replacements, every buffered index returns the current record and no stale record', async () => {
    const base = new InMemoryRecordStore();
    const store = new CollectingRecordStore(base);
    const ix = inspectable(store);

    await store.upsert(makeRecord({ id: 'A1', url: 'https://example.com/job/A1' }));
    await store.upsert(makeRecord({ id: 'B1', url: 'https://example.com/job/B1' }));
    const current = makeRecord({ id: 'C1', url: 'https://example.com/job/C1' });
    await store.upsert(current);

    // Every index resolves to the single current record.
    expect(ix.buffered).toHaveLength(1);
    expect(ix.buffered[0]).toBe(current);
    expect(ix.byDedupeKey.get(current.dedupe_key)).toBe(current);
    expect(ix.byRecordKey.get(recordKey(current))).toBe(current);
    expect(ix.byCanonicalUrl.get(current.canonical_url)).toBe(current);
    // Employer/title/country index sets contain exactly one (current) dedupe_key.
    expect(ix.byEmployer.get('Example Co')?.size).toBe(1);
    expect(ix.byTitle.get('senior engineer')?.size).toBe(1);
    expect(ix.byCountry.get('DE')?.size).toBe(1);
    // No stale records remain in the buffer.
    expect(ix.buffered.some((r) => r !== current)).toBe(false);

    const cleared = store.clear();
    expect(cleared).toHaveLength(1);
    expect(cleared[0]).toBe(current);
    // clear() empties every index.
    expect(ix.buffered).toHaveLength(0);
    expect(ix.byDedupeKey.size).toBe(0);
    expect(ix.byRecordKey.size).toBe(0);
  });
});
