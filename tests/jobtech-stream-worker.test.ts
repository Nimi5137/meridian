import { describe, expect, it, vi } from 'vitest';
import { runMission12Ingestion } from '../src/lib/jobs/worker';
import {
  buildRegistry,
  type SourceRegistration,
} from '../src/lib/jobs/source-registry';
import {
  InMemoryRecordStore,
  processListing,
  type PipelineContext,
} from '../src/lib/jobs/pipeline';
import { normalizeListing, type RawListing } from '../src/lib/jobs/normalize';

const NOW = '2026-12-22T10:00:00.000Z';
const TASK = {
  task_id: '11111111-1111-4111-8111-111111111112',
  token: '22222222-2222-4222-9222-222222222225',
  source: 'jobtech_stream',
  board: 'all',
  company: 'Swedish Public Employment Service',
};

const registration: SourceRegistration = {
  id: 'jobtech_stream:all',
  kind: 'official_api',
  adapterId: 'jobtech_stream',
  board: 'all',
  company: 'Swedish Public Employment Service',
  accessMethod: 'JobTech JobStream v2',
  requiresAuthorization: false,
  schedule: { intervalMinutes: 15, enabled: true },
};

function sampleJob(): RawListing {
  return {
    id: '123',
    url: 'https://example.com/jobs/123',
    title: 'Senior Data Engineer',
    company: 'Example AB',
    location: { country: 'SE', city: 'Stockholm' },
    description: 'Build and maintain data pipelines with Python and SQL.',
    postedAt: '2026-12-01T09:00:00.000Z',
    last_verified_at: NOW,
  };
}

function makeDb(cursorCreatedAt: string) {
  let claimCount = 0;
  const events: Array<Record<string, unknown>> = [{
    source: 'jobtech_stream', board: 'all', event: 'crawl_complete', created_at: cursorCreatedAt,
  }];
  const commits: Array<Record<string, unknown>> = [];
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    if (name === 'enqueue_due_boards') return { data: [], error: null };
    if (name === 'claim_ingestion_task') {
      claimCount += 1;
      return { data: claimCount === 1 ? [TASK] : [], error: null };
    }
    if (name === 'commit_ingestion_batch') {
      commits.push(...((args?.p_jobs as Array<Record<string, unknown>>) ?? []));
      return { data: (args?.p_jobs as unknown[] ?? []).length, error: null };
    }
    if (name === 'record_source_ingestion_event') {
      events.push({
        source: args?.p_source, board: args?.p_board, event: args?.p_event,
        created_at: NOW,
      });
      return { data: true, error: null };
    }
    if (name === 'finish_ingestion_task') return { data: true, error: null };
    throw new Error(`Unexpected RPC ${name}`);
  });
  const from = vi.fn((table: string) => {
    if (table !== 'source_ingestion_events') throw new Error(`Unexpected table ${table}`);
    const filters: Record<string, unknown> = {};
    const query: Record<string, unknown> = {};
    query.select = () => query;
    query.eq = (field: string, value: unknown) => { filters[field] = value; return query; };
    query.order = () => query;
    query.limit = () => query;
    query.maybeSingle = async () => {
      const found = events.filter((event) => Object.entries(filters).every(([key, value]) => event[key] === value))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] ?? null;
      return { data: found, error: null };
    };
    return query;
  });
  return { db: { rpc, from } as never, rpc, from, events, commits };
}

describe('JobStream ingestion worker', () => {
  it('passes the last completed cursor with overlap and commits tombstones through the lease-fenced batch', async () => {
    const store = new InMemoryRecordStore();
    const meta = { source: 'jobtech_stream', board: 'all', company: TASK.company, now: NOW };
    const ctx: PipelineContext = { meta, now: NOW };
    await processListing(normalizeListing(sampleJob(), meta), store, ctx);
    const { registry } = buildRegistry([registration]);
    const mock = makeDb('2026-12-22T09:59:00.000Z');
    let passedEnv: Record<string, string | undefined> | undefined;

    const result = await runMission12Ingestion(mock.db, {
      store,
      registry,
      sourceEnv: { JOBTECH_STREAM_LOOKBACK_HOURS: '24' },
      now: () => NOW,
      resolveFetch: () => async (_board, _company, _transport, env) => {
        passedEnv = env;
        return {
          listings: [],
          removedSourceJobIds: ['123'],
          partial: false, reason: null, pages: 1, total: 1, skipped: 0,
        };
      },
    });

    expect(passedEnv?.JOBTECH_STREAM_UPDATED_AFTER).toBe('2026-12-22T09:57:00.000Z');
    expect(passedEnv?.JOBTECH_STREAM_UPDATED_BEFORE).toBe(NOW);
    expect(result).toMatchObject({ processed: 1, failed: 0, removed: 1, closed: 1 });
    expect(mock.commits).toHaveLength(1);
    expect(mock.commits[0].status).toBe('CLOSED');
    expect((mock.commits[0].source_meta as Record<string, unknown>).meridian_removed_source_links)
      .toContain('jobtech_stream::all:123');
    expect(mock.events.at(-1)?.event).toBe('crawl_complete');
  });

  it('commits the exact board provenance when one provider has multiple board links', async () => {
    const store = new InMemoryRecordStore();
    const meta = { source: 'jobtech_stream', board: 'all', company: TASK.company, now: NOW };
    const ctx: PipelineContext = { meta, now: NOW };
    await processListing(normalizeListing(sampleJob(), meta), store, ctx);
    const existing = await store.getBySourceJobId('jobtech_stream::all:123');
    expect(existing).not.toBeNull();
    await store.upsert({
      ...existing!,
      provenance: [
        {
          ...existing!.provenance[0],
          source_job_id: 'region__01:123',
        },
        ...existing!.provenance,
      ],
    });

    const { registry } = buildRegistry([registration]);
    const mock = makeDb('2026-12-22T09:59:00.000Z');
    const result = await runMission12Ingestion(mock.db, {
      store,
      registry,
      sourceEnv: {},
      now: () => NOW,
      resolveFetch: () => async () => ({
        listings: [],
        removedSourceJobIds: ['123'],
        partial: false, reason: null, pages: 1, total: 1, skipped: 0,
      }),
    });

    expect(result).toMatchObject({ failed: 0, removed: 1, closed: 0 });
    expect(mock.commits).toHaveLength(1);
    expect(mock.commits[0].source_id).toBe('all:123');
    expect(mock.commits[0].status).toBe('ACTIVE_VERIFIED');
  });

  it('does not advance the JobStream cursor when the provider window is partial', async () => {
    const { registry } = buildRegistry([registration]);
    const mock = makeDb('2026-12-22T09:59:00.000Z');
    let passedEnv: Record<string, string | undefined> | undefined;
    const store = new InMemoryRecordStore();
    const result = await runMission12Ingestion(mock.db, {
      store, registry, sourceEnv: {}, now: () => NOW,
      resolveFetch: () => async (_board, _company, _transport, env) => {
        passedEnv = env;
        return {
          listings: [], removedSourceJobIds: [],
          partial: true, reason: 'Synthetic cap reached', pages: 1, total: 99, skipped: 0,
        };
      },
    });
    expect(result.failed).toBe(0);
    expect(mock.events.at(-1)?.event).toBe('crawl_partial');
    // The only cursor row remains the earlier completed window; a partial
    // fetch is never written as a successful watermark.
    expect(mock.events.filter((event) => event.event === 'crawl_complete')).toHaveLength(1);
    expect(passedEnv?.JOBTECH_STREAM_UPDATED_AFTER).toBe('2026-12-22T09:57:00.000Z');
  });
});
