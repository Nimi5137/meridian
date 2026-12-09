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

import { runMission12Ingestion } from '../src/lib/jobs/worker';
import { InMemoryRecordStore, type RecordStore, type JobRecord } from '../src/lib/jobs/pipeline';
import type { RawListing } from '../src/lib/jobs/normalize';
import type { Adapter, GenerateResult } from '../src/lib/ai/service';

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
    const handler = handlers[name];
    if (!handler) throw new Error(`unexpected rpc: ${name}`);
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

/** A commit handler that simulates the lease-fenced DB commit by persisting the
 * committed records into the store. This models the database side of the
 * `commit_ingestion_records` RPC (the InMemoryRecordStore stands in for the DB).
 */
function commitInto(store: RecordStore) {
  return async (args: unknown) => {
    const records = (args as Record<string, unknown>).p_records as JobRecord[];
    for (const r of records) await store.upsert(r);
    return records.length;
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

describe('runMission12Ingestion (durable worker)', () => {
  it('processes a task end-to-end: claim → fetch → pipeline → enrich → commit → complete', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [rawListing('1', 'Senior Engineer'), rawListing('2', 'Staff Engineer')]);
    const task = { task_id: '11111111-1111-4111-8111-111111111101', token: '22222222-2222-4222-9222-222222222222', source: 'greenhouse', board: 'example', company: 'Example Co' };

    let committedRecords: unknown;
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_records: async (args: unknown) => {
        committedRecords = (args as Record<string, unknown>).p_records;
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
    // The committed batch carries the enriched records, not raw connector data.
    const records = committedRecords as Array<{ enrichment: unknown; status: string }>;
    expect(records).toHaveLength(2);
    expect(records[0].enrichment).toBeTruthy();
    expect(records[0].status).toBe('ACTIVE_UNVERIFIED');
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
      commit_ingestion_records: async () => 0,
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
      commit_ingestion_records: async () => {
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
      commit_ingestion_records: async (args: unknown) => {
        if (attempt === 1) throw new Error('transient commit failure');
        const records = (args as Record<string, unknown>).p_records as JobRecord[];
        for (const r of records) await store.upsert(r);
        committed = records.length;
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
      commit_ingestion_records: commitInto(store),
      finish_ingestion_task: async () => true,
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
    expect(result.processed).toBe(3);
    expect(result.failed).toBe(0);
    expect(store.size()).toBe(1); // same listing from 3 sources merges to one record
  });
});
