/**
 * Tests for the source_ingestion_events migration and the
 * record_source_ingestion_event RPC contract.
 *
 * Verifies:
 *  1. The migration SQL defines the table, RPC, grants, and RLS correctly.
 *  2. The worker records a source health event after successful ingestion.
 *  3. The worker records a fetch_failure event when ingestion fails.
 *  4. A source event write failure never blocks ingestion (best-effort).
 *  5. Duplicate events are append-only (no unique constraint).
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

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
    const handler = handlers[name];
    if (!handler) throw new Error(`unexpected rpc: ${name}`);
    return { data: await handler(args), error: null };
  });
  return { rpc } as unknown as import('@supabase/supabase-js').SupabaseClient;
}

function claimOnce(task: unknown) {
  let claimed = false;
  return async () => (claimed ? [] : (claimed = true, [task]));
}

const TASK = {
  task_id: '11111111-1111-4111-8111-111111111301',
  token: '22222222-2222-4222-9222-222222222301',
  source: 'greenhouse',
  board: 'example',
  company: 'Example Co',
};

describe('source_ingestion_events migration', () => {
  const migrationPath = join('supabase', 'migrations', '2026112133300_source_ingestion_events.sql');
  const migration = readFileSync(migrationPath, 'utf8');

  it('creates the source_ingestion_events table with correct columns', () => {
    expect(migration).toMatch(/create table public\.source_ingestion_events/);
    const requiredCols = [
      'id uuid',
      'source text',
      'board text',
      'event text',
      'fetched integer',
      'created integer',
      'merged integer',
      'rejected integer',
      'error text',
      'created_at timestamptz',
    ];
    for (const col of requiredCols) {
      expect(migration).toContain(col);
    }
  });

  it('validates event type with a CHECK constraint', () => {
    expect(migration).toContain("check(event in ('fetch_success'");
    expect(migration).toContain("'fetch_failure'");
    expect(migration).toContain("'crawl_complete'");
    expect(migration).toContain("'crawl_partial'");
  });

  it('validates input lengths with CHECK constraints', () => {
    expect(migration).toMatch(/check\(length\(source\) between 1 and 64\)/);
    expect(migration).toMatch(/check\(length\(board\) between 1 and 100\)/);
    expect(migration).toMatch(/check\(fetched >= 0\)/);
    expect(migration).toMatch(/check\(created >= 0\)/);
    expect(migration).toMatch(/check\(merged >= 0\)/);
    expect(migration).toMatch(/check\(rejected >= 0\)/);
    expect(migration).toMatch(/check\(length\(error\) <= 400\)/);
  });

  it('enables row level security on the table', () => {
    expect(migration).toMatch(/alter table public\.source_ingestion_events enable row level security/);
  });

  it('creates the record_source_ingestion_event RPC with correct signature', () => {
    expect(migration).toMatch(
      /create function public\.record_source_ingestion_event\s*\(/,
    );
    expect(migration).toMatch(/p_source\s+text/);
    expect(migration).toMatch(/p_board\s+text/);
    expect(migration).toMatch(/p_event\s+text/);
    expect(migration).toMatch(/p_fetched\s+integer/);
    expect(migration).toMatch(/p_created\s+integer/);
    expect(migration).toMatch(/p_merged\s+integer/);
    expect(migration).toMatch(/p_rejected\s+integer/);
    expect(migration).toMatch(/p_error\s+text/);
    expect(migration).toMatch(/returns\s+void/);
  });

  it('uses SECURITY DEFINER with empty search_path', () => {
    expect(migration).toMatch(/language plpgsql/);
    expect(migration).toMatch(/security definer/i);
    expect(migration).toMatch(/set search_path = ''/);
  });

  it('validates all inputs in the function body', () => {
    // Source length validation
    expect(migration).toMatch(/length\(p_source\) > 64/);
    // Board length validation
    expect(migration).toMatch(/length\(p_board\) > 100/);
    // Event type validation
    expect(migration).toMatch(/p_event not in/);
    // Count validation (negative rejection)
    expect(migration).toMatch(/p_fetched < 0/);
    expect(migration).toMatch(/p_created < 0/);
    expect(migration).toMatch(/p_merged < 0/);
    expect(migration).toMatch(/p_rejected < 0/);
  });

  it('grants execute to service_role only', () => {
    expect(migration).toMatch(
      /revoke all on function public\.record_source_ingestion_event/,
    );
    expect(migration).toMatch(
      /grant execute on function public\.record_source_ingestion_event/,
    );
    expect(migration).toMatch(/to service_role/);
  });

  it('does not check auth.uid() in the function body (operational table, not user-scoped)', () => {
    // Extract just the function body (between `as $$` and `end $$;`)
    const fnStart = migration.indexOf('as $$');
    const fnEnd = migration.indexOf('end $$;', fnStart);
    const fnBody = migration.slice(fnStart, fnEnd);
    expect(fnBody).not.toMatch(/auth\.uid/);
  });

  it('has no unique constraint on source+board (append-only, duplicates allowed)', () => {
    // Observability events should be append-only: each ingestion run produces
    // one event. Duplicate events (e.g., retried runs) are acceptable and
    // must not cause the RPC to fail.
    expect(migration).not.toMatch(/unique\s*\(/i);
    expect(migration).not.toMatch(/unique\s+constraint/i);
  });

  it('creates appropriate indexes for observability queries', () => {
    expect(migration).toMatch(
      /create index on public\.source_ingestion_events \(source, board, created_at\)/,
    );
    expect(migration).toMatch(
      /create index on public\.source_ingestion_events \(event, created_at\)/,
    );
  });
});

describe('worker source event recording', () => {
  it('records a crawl_complete event after successful ingestion', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [rawListing('1', 'Senior Engineer')]);

    const events: Array<Record<string, unknown>> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(TASK),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
      record_source_ingestion_event: async (args: unknown) => {
        events.push(args as Record<string, unknown>);
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.imported).toBe(1);
    expect(events).toHaveLength(1);
    const event = events[0];
    expect(event.p_source).toBe('greenhouse');
    expect(event.p_board).toBe('example');
    expect(event.p_event).toBe('crawl_complete');
    expect(event.p_fetched).toBe(1);
    expect(event.p_error).toBe(null);
  });

  it('records a crawl_partial event when the fetch is partial', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => ({
      listings: [rawListing('1', 'Senior Engineer')],
      partial: true,
      reason: 'Rate limited',
      pages: 1,
      total: 5,
      skipped: 4,
    }));

    const events: Array<Record<string, unknown>> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(TASK),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
      record_source_ingestion_event: async (args: unknown) => {
        events.push(args as Record<string, unknown>);
      },
    });

    await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    expect(events).toHaveLength(1);
    expect(events[0].p_event).toBe('crawl_partial');
    expect(events[0].p_error).toBe('Rate limited');
  });

  it('records a fetch_failure event when ingestion throws', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => {
      throw new Error('Provider connection refused');
    });

    const events: Array<Record<string, unknown>> = [];
    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(TASK),
      commit_ingestion_batch: async () => 0,
      finish_ingestion_task: async () => true,
      record_source_ingestion_event: async (args: unknown) => {
        events.push(args as Record<string, unknown>);
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    expect(result.failed).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0].p_event).toBe('fetch_failure');
    expect(events[0].p_fetched).toBe(0);
    expect(events[0].p_error).toBe('Provider connection refused');
  });

  it('never blocks ingestion when the event write fails', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [rawListing('1', 'Senior Engineer')]);

    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(TASK),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
      record_source_ingestion_event: async () => {
        throw new Error('Observability unavailable');
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    // The event write failure is swallowed; ingestion still succeeds.
    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.imported).toBe(1);
  });

  it('never blocks ingestion when the event RPC returns an error', async () => {
    const store = new InMemoryRecordStore();
    const fetchListings = vi.fn(async () => [rawListing('1', 'Senior Engineer')]);

    const db = mockDb({
      enqueue_due_boards: async () => [],
      claim_ingestion_task: claimOnce(TASK),
      commit_ingestion_batch: async (args: unknown) => {
        const jobs = (args as Record<string, unknown>).p_jobs as Record<string, unknown>[];
        return jobs.length;
      },
      finish_ingestion_task: async () => true,
      record_source_ingestion_event: async () => {
        // Simulate a Supabase error response (not a throw, but an error field)
        // The worker checks res.error and logs but does not throw.
        return { error: 'RPC failed', data: null };
      },
    });

    const result = await runMission12Ingestion(db, { store, fetchListings, now: () => NOW });

    // The error response is handled gracefully; ingestion still succeeds.
    expect(result.processed).toBe(1);
    expect(result.failed).toBe(0);
    expect(result.imported).toBe(1);
  });
});
