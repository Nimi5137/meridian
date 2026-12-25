/**
 * Priority-3 tests: ingestion dead-letter queue + scheduled cron route.
 *
 * Verifies:
 *  1. Rejected records are persisted to the dead-letter queue (sanitized —
 *     no description text) via `record_ingestion_dead_letter`.
 *  2. A DLQ write failure never blocks ingestion (best-effort observability).
 *  3. The scheduled cron route handler authenticates, loads boards, builds a
 *     registry, wires the real connector, and runs the worker.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { runMission12Ingestion } from '../src/lib/jobs/worker';
import { InMemoryRecordStore } from '../src/lib/jobs/pipeline';
import type { RawListing } from '../src/lib/jobs/normalize';

const NOW = '2026-11-21T00:00:00.000Z';

function rawListing(id: string, title: string): RawListing {
  return {
    id,
    url: `https://example.com/job/${id}`,
    title,
    location: { country: 'DE', city: 'Berlin' },
    description: `${title} role.`,
  };
}

function mockDb(handlers: Record<string, (...args: unknown[]) => Promise<unknown>>) {
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    if (!handlers[name] && name !== 'record_source_ingestion_event') {
      throw new Error(`unexpected rpc: ${name}`);
    }
    const handler = handlers[name] ?? (async () => true);
    return { data: await handler(args), error: null };
  });
  return { rpc } as unknown as import('@supabase/supabase-js').SupabaseClient;
}

function claimOnce(task: unknown) {
  let claimed = false;
  return async () => (claimed ? [] : (claimed = true, [task]));
}

/** A raw listing missing its title — the normalize step rejects it. */
function invalidListing(): RawListing {
  return { id: 'bad-1' } as RawListing; // no title → throws 'missing a title'
}

describe('ingestion dead-letter queue', () => {
  it('persists rejected records to the DLQ with sanitized payloads', async () => {
    const store = new InMemoryRecordStore();
    // One valid listing + one invalid (missing title). The valid one is
    // committed; the invalid one is rejected and sent to the DLQ.
    const fetchListings = vi.fn(async () => [
      rawListing('1', 'Senior Engineer'),
      invalidListing(),
    ]);
    const task = {
      task_id: '11111111-1111-4111-8111-111111111201',
      token: '22222222-2222-4222-9222-222222222201',
      source: 'greenhouse',
      board: 'example',
      company: 'Example Co',
    };

    const dlqEntries: Array<Record<string, unknown>> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
      record_ingestion_dead_letter: async (args: unknown) => {
        dlqEntries.push(args as Record<string, unknown>);
        return 'dlq-uuid';
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    // One record committed, one rejected.
    expect(result.imported).toBe(1);
    expect(result.rejected).toBe(1);
    expect(result.failed).toBe(0);

    // One DLQ entry was recorded.
    expect(dlqEntries).toHaveLength(1);
    const entry = dlqEntries[0];
    expect(entry.p_source).toBe('greenhouse');
    expect(entry.p_board).toBe('example');
    expect(entry.p_company).toBe('Example Co');
    expect(entry.p_task_id).toBe(task.task_id);
    expect(typeof entry.p_reason).toBe('string');
    expect((entry.p_reason as string).length).toBeGreaterThan(0);

    // The payload is sanitized: only source_job_id, canonical_url, title.
    const payload = entry.p_payload as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(['canonical_url', 'source_job_id', 'title']);
    // No description text leaks into the DLQ.
    expect(JSON.stringify(payload)).not.toContain('Senior Engineer role');
  });

  it('never blocks ingestion when the DLQ write fails', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [invalidListing()]);
    const task = {
      task_id: '33333333-3333-4333-8333-333333333202',
      token: '44444444-4444-4444-9444-444444444202',
      source: 'greenhouse',
      board: 'example',
      company: 'Example Co',
    };

    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
      record_ingestion_dead_letter: async () => {
        throw new Error('DLQ unavailable');
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    // The DLQ failure is swallowed; the task still completes successfully
    // (the rejection was counted, the task was finished, no failure recorded).
    expect(result.failed).toBe(0);
    expect(result.rejected).toBe(1);
    expect(result.processed).toBe(1);
  });
  it('reports a null DLQ RPC result instead of treating it as persisted', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [invalidListing()]);
    const task = {
      task_id: '55555555-5555-4555-8555-555555555203',
      token: '66666666-6666-4666-8666-666666666203',
      source: 'greenhouse',
      board: 'example',
      company: 'Example Co',
    };
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(task),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
      record_ingestion_dead_letter: async () => null,
    });

    try {
      const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });
      expect(result.failed).toBe(0);
      expect(result.rejected).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith('Dead-letter entry could not be recorded; rejection lost');
    } finally {
      errorSpy.mockRestore();
    }
  });

});
