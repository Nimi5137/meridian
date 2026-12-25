/**
 * Mission012 correction-round integration test — durable ingestion worker.
 *
 * Exercises `runMission12Ingestion` end-to-end against a mock Supabase client
 * (queue RPCs) and an in-memory RecordStore: claim → fetch → normalize →
 * deduplicate → lifecycle → enrichment → lease-fenced commit → complete.
 * Verifies source failure handling, lease-loss refusal, and retry recovery.
 * Mock Supabase + injected adapters only — no hosted database, no network.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { runMission12Ingestion, resolveTaskSourceJobId } from '../src/lib/jobs/worker';
import {
  InMemoryRecordStore,
  processListing,
  type RecordStore,
  type JobRecord,
  type PipelineContext,
} from '../src/lib/jobs/pipeline';
import { normalizeListing, type RawListing } from '../src/lib/jobs/normalize';
import type { Adapter, GenerateResult } from '../src/lib/ai/service';
import type { SourceRegistration } from '../src/lib/jobs/source-registry';

const NOW = '2026-11-21T00:00:00.000Z';

function rawListing(id: string, title: string): RawListing {
  return {
    id,
    url: `https://example.com/job/${id}`,
    title,
    location: { country: 'DE', city: 'Berlin' },
    description: `${title} role building pipelines.`,
    postedAt: '2026-11-01T00:00:00.000Z',
  };
}

/** A minimal mock Supabase client driven by configurable RPC handlers. */
function mockDb(handlers: Record<string, (...args: unknown[]) => Promise<unknown>>) {
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    // The source-health event has a sensible default (record success); every
    // other RPC must be explicitly handled by the test.
    if (!handlers[name] && name !== 'record_source_ingestion_event') {
      throw new Error(`unexpected rpc: ${name}`);
    }
    const handler = handlers[name] ?? (async () => true);
    return { data: await handler(args), error: null };
  });
  return { rpc } as unknown as import('@supabase/supabase-js').SupabaseClient;
}

/** A claim handler that yields the given task once, then reports no tasks. */
function claimOnce(task: unknown) {
  let claimed = false;
  return async () => (claimed ? [] : (claimed = true, [task]));
}

/** A claim handler that yields tasks from a queue until exhausted. */
function claimQueue(tasks: unknown[]) {
  let index = 0;
  return async () => (index < tasks.length ? [tasks[index++]] : []);
}

/** A claim handler that always yields the given task (for retry scenarios). */
function claimAlways(task: unknown) {
  return async () => [task];
}

/** Convert a flat committed job object (the shape `commit_ingestion_batch`
 * accepts) into a minimal `JobRecord` for the in-memory store. The store only
 * needs the indexed fields for dedup/read behavior.
 */
function flatJobToRecord(job: Record<string, unknown>): JobRecord {
  const source = String(job.source ?? '');
  const sourceJobId = String(job.source_id ?? '');
  const title = String(job.title ?? '');
  return {
    internal_id: null,
    source_id: source,
    source_job_id: sourceJobId,
    canonical_url: String(job.listing_url ?? ''),
    original_url: String(job.listing_url ?? ''),
    employer_name: String(job.company ?? ''),
    employer_id: null,
    first_discovered_at: String(job.last_verified_at ?? job.published_at ?? ''),
    title_original: title,
    title_normalized: title.toLowerCase(),
    occupation: null,
    seniority: 'unknown',
    department: null,
    location: { country: null, region: null, city: null, postal_code: null, remote_eligible: false, remote_geography: null, workplace: 'unknown', original: String(job.location ?? '') },
    employment_type: 'unknown',
    contract_duration: null,
    working_hours: null,
    compensation: { min: null, max: null, currency: null, period: 'year', frequency: null },
    benefits: null,
    skills: [],
    required_experience: null,
    education: null,
    certifications: [],
    licenses: [],
    languages: [],
    other_requirements: null,
    preferred_qualifications: null,
    description_original: String(job.description ?? ''),
    description_clean: String(job.description ?? ''),
    posted_at: job.published_at ? String(job.published_at) : null,
    discovered_at: String(job.last_verified_at ?? job.published_at ?? ''),
    last_fetched_at: job.last_verified_at ? String(job.last_verified_at) : null,
    last_verified_at: job.last_verified_at ? String(job.last_verified_at) : null,
    last_changed_at: null,
    next_verification_at: null,
    source_confidence: 1,
    source_updated_at: null,
    status: 'ACTIVE_UNVERIFIED',
    miss_count: 0,
    outage_count: 0,
    closure_evidence: null,
    change_count: 0,
    provenance: [],
    dedupe_key: `${source}::${sourceJobId}`,
    enrichment: null,
  } as unknown as JobRecord;
}

/** A commit handler that simulates the lease-fenced DB commit by persisting the
 * committed jobs into the store. This models the database side of the
 * `commit_ingestion_batch` RPC (the InMemoryRecordStore stands in for the DB).
 */
function commitInto(store: RecordStore) {
  return async (args: unknown) => {
    const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
    for (const job of jobs) await store.upsert(flatJobToRecord(job));
    return jobs.length;
  };
}

function mockAdapter(payload: unknown): Adapter {
  return {
    capabilities: { text: true, structured: true, streaming: false, tools: false, vision: false, embeddings: false },
    generate: vi.fn(async (): Promise<GenerateResult> => ({
      text: JSON.stringify(payload),
      provider: 'groq',
      model: 'mock-model',
    })),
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

describe('cross-board source identity', () => {
  it('never falls back to a canonical identifier from another source or board', () => {
    const record = flatJobToRecord({
      source: 'jobtech_stream',
      source_id: 'recent24h:31591820',
      title: 'Starta din säljkarriär hos oss idag!',
      company: 'Example Employer',
      listing_url: 'https://arbetsformedlingen.se/platsbanken/annonser/31591820',
    });

    expect(resolveTaskSourceJobId(record, 'jobtech', 'all')).toBe('');
    expect(resolveTaskSourceJobId(record, 'jobtech_stream', 'recent24h')).toBe('recent24h:31591820');

    record.provenance = [{
      source_id: 'jobtech',
      source_job_id: 'all:31591828',
      canonical_url: 'https://arbetsformedlingen.se/platsbanken/annonser/31591820',
      original_url: 'https://arbetsformedlingen.se/platsbanken/annonser/31591828',
      first_seen_at: NOW,
      last_seen_at: NOW,
    }];
    expect(resolveTaskSourceJobId(record, 'jobtech', 'all')).toBe('all:31591828');
  });
});

describe('runMission12Ingestion (durable worker)', () => {
  it('processes a task end-to-end: claim → fetch → pipeline → enrich → commit → complete', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [rawListing('1', 'Senior Engineer'), rawListing('2', 'Staff Engineer')]);
    const task = { task_id: '11111111-1111-4111-8111-111111111101', token: '22222222-2222-4222-9222-222222222222', source: 'greenhouse', board: 'example', company: 'Example Co' };

    let committedRecords: unknown;
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        committedRecords = (args as Record<string, unknown>).p_jobs;
        return commitInto(store)(args);
      },
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      fetchListings,
      enrichment: { adapter: mockAdapter(validPayload) },
      now: () => NOW,
    });

    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.imported).toBe(2);
    expect(result.created).toBe(2);
    expect(result.enriched).toBe(2);
    expect(store.size()).toBe(2);
    // The committed batch carries the flat job shape the lease-fenced
    // `commit_ingestion_batch` RPC accepts (source, source_id, title, ...).
    const jobs = committedRecords as Array<{ source: string; source_id: string; title: string; company: string; listing_url: string; active: boolean }>;
    expect(jobs).toHaveLength(2);
    expect(jobs[0].source).toBe('greenhouse');
    expect(jobs[0].source_id).toBe('example:1');
    expect(jobs[0].title).toBe('Senior Engineer');
    expect(jobs[0].company).toBe('Example Co');
    expect(jobs[0].listing_url).toBe('https://example.com/job/1');
    expect(jobs[0].active).toBe(true);
  });

  it('quarantines a missing-URL record and commits the valid records from the same ingestion task', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [
      { ...rawListing('missing-url', 'Role without a listing link'), url: '' },
      rawListing('valid-url', 'Valid Engineer'),
    ]);
    const task = {
      task_id: 'abababab-abab-4bab-8bab-abababababab',
      token: 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd',
      source: 'greenhouse', board: 'example', company: 'Example Co',
    };
    const committed: Record<string, unknown>[][] = [];
    const deadLetters: Record<string, unknown>[] = [];
    const events: Record<string, unknown>[] = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        committed.push(jobs);
        return jobs.length;
      },
      record_ingestion_dead_letter: async (args: unknown) => {
        deadLetters.push(args as Record<string, unknown>);
        return 'dead-letter-id';
      },
      record_source_ingestion_event: async (args: unknown) => {
        events.push(args as Record<string, unknown>);
        return 'event-id';
      },
      finish_ingestion_task: async () => true,
    });
    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    expect(result.failed).toBe(0);
    expect(result.imported).toBe(1);
    expect(result.rejected).toBe(1);
    expect(committed.flat()).toHaveLength(1);
    expect(committed.flat()[0].source_id).toBe('example:valid-url');
    expect(deadLetters).toHaveLength(1);
    expect(deadLetters[0].p_reason).toBe('Listing is missing a valid HTTPS URL');
    expect(deadLetters[0].p_payload).toMatchObject({
      source_job_id: 'example:missing-url',
      title: 'Role without a listing link',
    });
    expect(events[0].p_event).toBe('crawl_partial');
    expect(events[0].p_rejected).toBe(1);
  });

  it('records a source failure and marks the task failed (recovery path)', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => {
      throw new Error('provider unreachable');
    });
    const task = { task_id: '33333333-3333-4333-8333-333333333302', token: '44444444-4444-4444-9444-444444444444', source: 'lever', board: 'example', company: 'Example Co' };

    const finishCalls: Array<{ success: boolean }> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async () => 0,
      finish_ingestion_task: async (args: unknown) => {
        finishCalls.push({ success: (args as Record<string, unknown>).p_success === true });
        return true;
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    expect(result.processed).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.imported).toBe(0);
    expect(finishCalls[0].success).toBe(false);
  });

  it('does not commit a batch after the lease is lost', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [rawListing('1', 'Senior Engineer')]);
    const task = { task_id: '55555555-5555-4555-8555-555555555503', token: '66666666-6666-4666-9666-666666666666', source: 'ashby', board: 'example', company: 'Example Co' };

    let commitAttempted = false;
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      // Lease already lost: the fencing RPC rejects the commit.
      commit_ingestion_batch: async () => {
        commitAttempted = true;
        throw new Error('lease expired');
      },
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    expect(result.failed).toBe(1);
    expect(result.imported).toBe(0);
    // The commit was attempted (and rejected), so nothing was persisted as a
    // committed batch. The store was only used for reads.
    expect(commitAttempted).toBe(true);
    expect(store.size()).toBe(0);
  });

  it('is idempotent across retries after a partial failure', async () => {
    const store = new InMemoryRecordStore();
    // First run fetches; the commit fails. Second run re-fetches and commits.
    let attempt = 0;
    const fetchListings = vi.fn(async () => {
      attempt += 1;
      return [rawListing('1', 'Senior Engineer')];
    });
    const task = { task_id: '77777777-7777-4777-8777-777777777704', token: '88888888-8888-4888-9888-888888888888', source: 'smartrecruiters', board: 'example', company: 'Example Co' };

    let committed = 0;
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimAlways(task),
      commit_ingestion_batch: async (args: unknown) => {
        if (attempt === 1) throw new Error('transient commit failure');
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        for (const job of jobs) await store.upsert(flatJobToRecord(job));
        committed = jobs.length;
        return committed;
      },
      finish_ingestion_task: async (args: unknown) => (args as Record<string, unknown>).p_success === true,
    });

    const first = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    expect(first.failed).toBe(1);

    // Retry: same task (lease re-acquired), same listings → no duplicate creation.
    const second = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    expect(second.failed).toBe(0);
    expect(second.created).toBe(0); // already exists → updated, not created
    expect(store.size()).toBe(1);
    expect(committed).toBe(1);
  });

  it('runs multiple claims in a bounded loop until no tasks remain', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [rawListing('1', 'Senior Engineer')]);
    const tasks = Array.from({ length: 3 }, (_, i) => ({
      task_id: `99999999-9999-4999-8999-${String(i).padStart(12, '9')}`,
      token: `77777777-7777-4777-8777-${String(i).padStart(12, '7')}`,
      source: 'greenhouse',
      board: 'example',
      company: 'Example Co',
    }));
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimQueue(tasks),
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    expect(result.processed).toBe(3);
    expect(result.failed).toBe(0);
    expect(store.size()).toBe(1); // same listing from 3 sources merges to one record
  });
});

describe('runMission12Ingestion — source registry resolution', () => {
  const NOW = '2026-11-21T00:00:00.000Z';

  function reg(over: Partial<SourceRegistration> = {}) {
    return {
      id: 'greenhouse:example',
      kind: 'ats' as const,
      adapterId: 'greenhouse',
      board: 'example',
      company: 'Example Co',
      accessMethod: 'public_api',
      requiresAuthorization: false,
      schedule: { intervalMinutes: 60, enabled: true },
      ...over,
    };
  }

  it('resolves a registered source through the registry and fetches via the adapter', async () => {
    const { SourceRegistry } = await import('../src/lib/jobs/source-registry');
    const registry = new SourceRegistry();
    registry.register(reg());
    const store = new InMemoryRecordStore();
    const fetchFn = vi.fn(async () => [rawListing('1', 'Senior Engineer')]);
    const task = { task_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', token: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', source: 'greenhouse', board: 'example', company: 'Example Co' };

    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch: () => fetchFn,
      now: () => NOW,
    });

    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.created).toBe(1);
    expect(fetchFn).toHaveBeenCalledWith('example', 'Example Co');
  });

  it('fails clearly on an unknown source (no registration)', async () => {
    const { SourceRegistry } = await import('../src/lib/jobs/source-registry');
    const registry = new SourceRegistry();
    registry.register(reg());
    const store = new InMemoryRecordStore();
    const task = { task_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', token: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', source: 'unknown_src', board: 'example', company: 'Example Co' };

    const events: string[] = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      record_source_ingestion_event: async (args: unknown) => {
        events.push((args as Record<string, unknown>).p_event as string);
        return true;
      },
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch: () => vi.fn(async () => []),
      now: () => NOW,
    });

    expect(result.failed).toBe(1);
    expect(result.created).toBe(0);
    expect(events).toContain('fetch_failure');
  });

  it('fails clearly when the registration exists but is disabled', async () => {
    const { SourceRegistry } = await import('../src/lib/jobs/source-registry');
    const registry = new SourceRegistry();
    registry.register(reg({ schedule: { intervalMinutes: 60, enabled: false } }));
    const store = new InMemoryRecordStore();
    const task = { task_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', token: 'ffffffff-ffff-4fff-8fff-ffffffffffff', source: 'greenhouse', board: 'example', company: 'Example Co' };

    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      record_source_ingestion_event: async () => true,
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch: () => vi.fn(async () => []),
      now: () => NOW,
    });

    expect(result.failed).toBe(1);
  });

  it('fails clearly when an adapter resolver throws (adapter unavailable)', async () => {
    const { SourceRegistry } = await import('../src/lib/jobs/source-registry');
    const registry = new SourceRegistry();
    registry.register(reg());
    const store = new InMemoryRecordStore();
    const task = { task_id: '12121212-1212-4212-8212-121212121212', token: '34343434-3434-4434-8434-343434343434', source: 'greenhouse', board: 'example', company: 'Example Co' };

    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      record_source_ingestion_event: async () => true,
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch: () => {
        throw new Error('adapter not available');
      },
      now: () => NOW,
    });

    expect(result.failed).toBe(1);
  });

  it('records a crawl_complete event on a fully successful crawl', async () => {
    const { SourceRegistry } = await import('../src/lib/jobs/source-registry');
    const registry = new SourceRegistry();
    registry.register(reg());
    const store = new InMemoryRecordStore();
    const task = { task_id: '56565656-5656-4656-8656-565656565656', token: '78787878-7878-4878-8878-787878787878', source: 'greenhouse', board: 'example', company: 'Example Co' };

    const events: string[] = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      record_source_ingestion_event: async (args: unknown) => {
        events.push((args as Record<string, unknown>).p_event as string);
        return true;
      },
      commit_ingestion_batch: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch: () => vi.fn(async () => [rawListing('1', 'Senior Engineer')]),
      now: () => NOW,
    });

    expect(result.failed).toBe(0);
    expect(events).toContain('crawl_complete');
  });
});

// ---------------------------------------------------------------------------
// CORRECTION ROUND 3 — bounded 100-record commits + partial-failure handling
// ---------------------------------------------------------------------------

describe('runMission12Ingestion — bounded commits (round 3)', () => {
  it('commits 250 records in multiple bounded batches, none exceeding 100', async () => {
    const store = new InMemoryRecordStore();
    const listings = Array.from({ length: 250 }, (_, i) => rawListing(String(i), `Role ${i}`));
    const fetchListings = vi.fn(async () => listings);
    const task = { task_id: '11111111-1111-4111-8111-111111111110', token: '22222222-2222-4222-9222-222222222223', source: 'greenhouse', board: 'example', company: 'Example Co' };

    const commitSizes: number[] = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        commitSizes.push(jobs.length);
        for (const job of jobs) await store.upsert(flatJobToRecord(job));
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, {
      store,
      fetchListings,
      now: () => NOW,
    });

    // Multiple bounded commits, each <= 100, summing to the committed count.
    expect(commitSizes.length).toBeGreaterThan(1);
    for (const size of commitSizes) expect(size).toBeLessThanOrEqual(100);
    expect(commitSizes.reduce((a, b) => a + b, 0)).toBe(250);
    // All records persisted.
    expect(store.size()).toBe(250);
    expect(result.imported).toBe(250);
    expect(result.failed).toBe(0);
  });

  it('a failure on the second batch stops further commits and fails the task', async () => {
    const store = new InMemoryRecordStore();
    const listings = Array.from({ length: 250 }, (_, i) => rawListing(String(i), `Role ${i}`));
    const fetchListings = vi.fn(async () => listings);
    const task = { task_id: '11111111-1111-4111-8111-111111111111', token: '22222222-2222-4222-9222-222222222224', source: 'greenhouse', board: 'example', company: 'Example Co' };

    let commitCall = 0;
    let finishSuccess: boolean | null = null;
    const commitSizes: number[] = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        commitCall += 1;
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        commitSizes.push(jobs.length);
        if (commitCall === 2) {
          // Simulate a lease-lost / storage failure on the second batch.
          return { error: new Error('lease lost'), data: null };
        }
        for (const job of jobs) await store.upsert(flatJobToRecord(job));
        return jobs.length;
      },
      finish_ingestion_task: async (args: unknown) => {
        finishSuccess = (args as Record<string, unknown>).p_success as boolean;
        return true;
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    // The first batch committed; the second failed and stopped further commits.
    expect(commitSizes).toEqual([100, 100]); // two calls, second failed
    expect(store.size()).toBe(100); // only the first batch persisted
    expect(result.failed).toBe(1);
    expect(finishSuccess).toBe(false);
  });

  it('retrying after a partial failure commits the remainder idempotently (no duplicates)', async () => {
    const store = new InMemoryRecordStore();
    const listings = Array.from({ length: 250 }, (_, i) => rawListing(String(i), `Role ${i}`));
    const fetchListings = vi.fn(async () => listings);
    const task = { task_id: '11111111-1111-4111-8111-111111111113', token: '22222222-2222-4222-9222-222222222226', source: 'greenhouse', board: 'example', company: 'Example Co' };

    // First attempt: first batch persists, second fails.
    let failNextCommit = true;
    let commitCall = 0;
    let finishSuccess: boolean | null = null;
    const commitSizes: number[] = [];
    const commitFn = async (args: unknown) => {
      commitCall += 1;
      const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
      commitSizes.push(jobs.length);
      if (failNextCommit && commitCall === 2) return { error: new Error('lease lost'), data: null };
      for (const job of jobs) await store.upsert(flatJobToRecord(job));
      return jobs.length;
    };
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: commitFn,
      finish_ingestion_task: async (args: unknown) => {
        finishSuccess = (args as Record<string, unknown>).p_success as boolean;
        return true;
      },
    });
    await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    expect(store.size()).toBe(100);
    expect(finishSuccess).toBe(false);

    // Retry: a fresh task claim, all batches now succeed. The first 100 are
    // re-committed via idempotent upserts, so no duplicates are created.
    failNextCommit = false;
    commitCall = 0;
    const db2 = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: commitFn,
      finish_ingestion_task: async (args: unknown) => {
        finishSuccess = (args as Record<string, unknown>).p_success as boolean;
        return true;
      },
    });
    const result2 = await runMission12Ingestion(db2, { store, fetchListings, now: () => NOW });
    expect(result2.failed).toBe(0);
    expect(result2.imported).toBe(250);
    expect(store.size()).toBe(250); // not 500
    expect(finishSuccess).toBe(true);
  });

  it('handles an empty batch (no records) gracefully', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => []);
    const task = { task_id: '11111111-1111-4111-8111-111111111112', token: '22222222-2222-4222-9222-222222222225', source: 'greenhouse', board: 'example', company: 'Example Co' };
    let commitCalled = false;
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        commitCalled = true;
        const records = (args as Record<string, unknown>).p_jobs as JobRecord[];
        return records.length;
      },
      finish_ingestion_task: async () => true,
    });
    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    expect(result.processed).toBe(1);
    expect(result.imported).toBe(0);
    expect(result.failed).toBe(0);
    // No commit RPC is issued for an empty batch (the loop does not run).
    expect(commitCalled).toBe(false);
  });
});


// ---------------------------------------------------------------------------
// CORRECTION ROUND 4 — Item 2: buffered writes visible to later pipeline reads
// ---------------------------------------------------------------------------

describe('runMission12Ingestion — same-crawl buffered dedup (round 4, item 2)', () => {
  const task = { task_id: '11111111-1111-4111-8111-111111111201', token: '22222222-2222-4222-9222-222222222301', source: 'greenhouse', board: 'example', company: 'Example Co' };
  const ctx: PipelineContext = {
    meta: { source: 'greenhouse', board: 'example', company: 'Example Co', now: NOW },
    now: NOW,
  };

  it('deduplicates a second listing against a buffered first listing in one crawl', async () => {
    const store = new InMemoryRecordStore();
    // A and B are the SAME vacancy (identical employer/title/description) but
    // different source job ids and URLs. C is unrelated.
    const fetchListings = vi.fn(async () => [
      rawListing('A1', 'Senior Engineer'),
      rawListing('B1', 'Senior Engineer'),
      rawListing('C1', 'Data Scientist'),
    ]);

    let committed: Array<Record<string, unknown>> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        committed = jobs;
        for (const job of jobs) await store.upsert(flatJobToRecord(job));
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    // Only ONE canonical job for A+B (merged), plus C → 2 committed, not 3.
    expect(committed).toHaveLength(2);
    expect(store.size()).toBe(2);
    expect(result.created).toBe(2); // A and C created; B merged
    expect(result.merged).toBe(1); // B merged into A

    // The merged canonical is committed under A's source job id; B was merged.
    const merged = committed.find((j) => j.source_id === 'example:A1')!;
    expect(merged).toBeDefined();
    expect(merged.source).toBe('greenhouse');
    expect(merged.title).toBe('Senior Engineer');

    // C is a separate, independent canonical job.
    const c = committed.find((j) => j.source_id === 'example:C1')!;
    expect(c).toBeDefined();
    expect(c.title).toBe('Data Scientist');
  });

  it('a buffered record merges with a canonical already present in the base database', async () => {
    const store = new InMemoryRecordStore();
    // Pre-seed the BASE store with canonical A (same vacancy as B).
    const listingA = normalizeListing(rawListing('A1', 'Senior Engineer'), ctx.meta);
    await processListing({ ...listingA, last_verified_at: NOW }, store, { ...ctx, now: NOW });
    expect(store.size()).toBe(1);

    // Fetch B: same vacancy, different source job id. It must find and merge
    // into the base-database canonical A (visible via the collecting store's
    // base delegation), producing a single merged canonical.
    const fetchListings = vi.fn(async () => [rawListing('B1', 'Senior Engineer')]);

    let committed: Array<Record<string, unknown>> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        committed = jobs;
        for (const job of jobs) await store.upsert(flatJobToRecord(job));
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    // One merged canonical committed; store still has exactly one job.
    expect(committed).toHaveLength(1);
    expect(store.size()).toBe(1);
    expect(result.merged).toBe(1);
    // The merged record is committed under the canonical A source job id.
    expect(committed[0].source_id).toBe('example:A1');
    expect(committed[0].title).toBe('Senior Engineer');
  });

  it('a buffered update replaces the prior buffered version for the same canonical identity', async () => {
    const store = new InMemoryRecordStore();
    // Two listings that merge into the same canonical produce ONE buffered
    // record (the merge replaces the prior buffered version), not two.
    const fetchListings = vi.fn(async () => [
      rawListing('A1', 'Senior Engineer'),
      rawListing('B1', 'Senior Engineer'),
    ]);
    let committed: Array<Record<string, unknown>> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        committed = jobs;
        for (const job of jobs) await store.upsert(flatJobToRecord(job));
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
    });
    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    // One canonical (merged), not two stale intermediate versions.
    expect(committed).toHaveLength(1);
    expect(store.size()).toBe(1);
    expect(result.merged).toBe(1);
  });
});
