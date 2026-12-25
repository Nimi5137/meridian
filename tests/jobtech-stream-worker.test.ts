import { describe, expect, it, vi } from 'vitest';
import { resolveJobtechSnapshotTimeoutMs, runMission12Ingestion } from '../src/lib/jobs/worker';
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

function makeDb(cursorCreatedAt: string, snapshotCompletedAt: string | null = cursorCreatedAt, streamCursor: string | null = snapshotCompletedAt) {
  let claimCount = 0;
  const events: Array<Record<string, unknown>> = [{
    source: 'jobtech_stream', board: 'all', event: 'crawl_complete', created_at: cursorCreatedAt,
  }];
  const commits: Array<Record<string, unknown>> = [];
  const commitBatchSizes: number[] = [];
  const deadLetters: Array<Record<string, unknown>> = [];
  const leaseRenewals: Array<Record<string, unknown>> = [];
  const stateWrites: Array<Record<string, unknown>> = [];
  let streamState: Record<string, unknown> = {
    source: 'jobtech_stream',
    board: 'all',
    snapshot_completed_at: snapshotCompletedAt,
    stream_cursor: streamCursor,
    status: snapshotCompletedAt ? 'snapshot_complete' : 'not_started',
  };
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    if (name === 'enqueue_due_boards') return { data: [], error: null };
    if (name === 'claim_ingestion_task') {
      claimCount += 1;
      return { data: claimCount === 1 ? [TASK] : [], error: null };
    }
    if (name === 'commit_ingestion_batch') {
      const jobs = (args?.p_jobs as Array<Record<string, unknown>>) ?? [];
      commitBatchSizes.push(jobs.length);
      commits.push(...jobs);
      return { data: jobs.length, error: null };
    }
    if (name === 'record_ingestion_dead_letter') {
      deadLetters.push(args ?? {});
      return { data: 'dead-letter-id', error: null };
    }
    if (name === 'renew_ingestion_task_lease') {
      leaseRenewals.push(args ?? {});
      return { data: NOW, error: null };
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
    if (table === 'jobtech_stream_sync_state') {
      const filters: Record<string, unknown> = {};
      const query: Record<string, unknown> = {};
      query.select = () => query;
      query.eq = (field: string, value: unknown) => { filters[field] = value; return query; };
      query.maybeSingle = async () => ({ data: streamState, error: null });
      query.upsert = async (patch: Record<string, unknown>) => {
        streamState = { ...streamState, ...patch };
        stateWrites.push(patch);
        return { error: null };
      };
      query.update = (patch: Record<string, unknown>) => {
        query.patch = patch;
        return query;
      };
      query.patch = {};
      query.then = (resolve: (value: { error: null }) => unknown) => {
        streamState = { ...streamState, ...(query.patch as Record<string, unknown>) };
        stateWrites.push(query.patch as Record<string, unknown>);
        return Promise.resolve({ error: null }).then(resolve);
      };
      return query;
    }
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
  return { db: { rpc, from } as never, rpc, from, events, commits, commitBatchSizes, deadLetters, leaseRenewals, stateWrites, get streamState() { return streamState; } };
}

describe('JobStream snapshot timeout configuration', () => {
  it('allows a long full-catalogue snapshot by default', () => {
    expect(resolveJobtechSnapshotTimeoutMs(undefined)).toBe(12 * 60 * 60 * 1000);
  });

  it('accepts a bounded operator override and caps excessive values', () => {
    expect(resolveJobtechSnapshotTimeoutMs('7200000')).toBe(2 * 60 * 60 * 1000);
    expect(resolveJobtechSnapshotTimeoutMs('999999999')).toBe(12 * 60 * 60 * 1000);
  });

  it('falls back safely for invalid timeout configuration', () => {
    expect(resolveJobtechSnapshotTimeoutMs('not-a-number')).toBe(12 * 60 * 60 * 1000);
    expect(resolveJobtechSnapshotTimeoutMs('')).toBe(12 * 60 * 60 * 1000);
  });
});

describe('JobStream ingestion worker', () => {
  it('bootstraps the full snapshot in lease-fenced batches before the change stream', async () => {
    const { registry } = buildRegistry([registration]);
    const mock = makeDb(NOW, null);
    const lines = [
      JSON.stringify({
        id: 'snapshot-123',
        headline: 'Senior Data Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Build data pipelines with Python and SQL.' },
        webpage_url: 'https://example.com/jobs/snapshot-123',
        publication_date: '2026-12-01T09:00:00',
      }),
      JSON.stringify({
        id: 'snapshot-456',
        headline: 'Platform Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Operate cloud platforms and Kubernetes.' },
        webpage_url: 'https://example.com/jobs/snapshot-456',
        publication_date: '2026-12-02T09:00:00',
      }),
    ].join('\n') + '\n';
    let requestedUrl = '';
    let accept = '';
    const store = new InMemoryRecordStore();
    const result = await runMission12Ingestion(mock.db, {
      store,
      registry,
      sourceEnv: {},
      now: () => NOW,
      jobtechSnapshotTransport: async (input, init) => {
        requestedUrl = String(input);
        accept = new Headers(init?.headers).get('accept') ?? '';
        return new Response(lines, { status: 200, headers: { 'content-type': 'application/jsonl' } });
      },
      resolveFetch: () => async () => {
        throw new Error('Delta endpoint must not run before snapshot completion');
      },
    });

    expect(requestedUrl).toBe('https://jobstream.api.jobtechdev.se/v2/snapshot');
    expect(accept).toBe('application/jsonl');
    expect(result).toMatchObject({ processed: 1, failed: 0, imported: 2, created: 2, rejected: 0 });
    expect(mock.commits).toHaveLength(2);
    expect(mock.commits.map((row) => row.source_id)).toEqual(['all:snapshot-123', 'all:snapshot-456']);
    expect(mock.leaseRenewals.length).toBeGreaterThanOrEqual(2);
    expect(mock.streamState).toMatchObject({ status: 'snapshot_complete' });
    expect(mock.streamState.snapshot_completed_at).toBeTruthy();
    expect(mock.events.at(-1)?.event).toBe('crawl_complete');
    expect(mock.stateWrites.map((entry) => entry.status)).toContain('snapshot_running');
    expect(mock.stateWrites.at(-1)?.status).toBe('snapshot_complete');
  });

  it('quarantines one invalid snapshot listing without losing valid neighbours', async () => {
    const { registry } = buildRegistry([registration]);
    const mock = makeDb(NOW, null);
    const lines = [
      JSON.stringify({
        id: 'snapshot-valid-before',
        headline: 'Data Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Build reliable data systems.' },
        webpage_url: 'https://example.com/jobs/snapshot-valid-before',
      }),
      JSON.stringify({
        id: 'x'.repeat(4096),
        headline: 'This listing has an overlong source identifier',
        employer: { name: 'Example AB' },
        description: { text: 'This listing has no valid title.' },
        webpage_url: 'https://example.com/jobs/snapshot-invalid',
      }),
      JSON.stringify({
        id: 'snapshot-valid-after',
        headline: 'Platform Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Operate cloud platforms.' },
        webpage_url: 'https://example.com/jobs/snapshot-valid-after',
      }),
    ].join('\n') + '\n';

    const result = await runMission12Ingestion(mock.db, {
      store: new InMemoryRecordStore(),
      registry,
      sourceEnv: {},
      now: () => NOW,
      jobtechSnapshotTransport: async () => new Response(lines, {
        status: 200,
        headers: { 'content-type': 'application/jsonl' },
      }),
      resolveFetch: () => async () => [],
    });

    expect(result).toMatchObject({ imported: 2, created: 2, rejected: 1 });
    expect(mock.commits.map((row) => row.source_id)).toEqual([
      'all:snapshot-valid-before',
      'all:snapshot-valid-after',
    ]);
    expect(mock.deadLetters).toHaveLength(1);
    expect(mock.deadLetters[0].p_payload).toMatchObject({
      source_job_id: `all:${'x'.repeat(4096)}`,
    });
    expect(mock.streamState).toMatchObject({
      status: 'error',
      snapshot_completed_at: null,
    });
    expect(mock.events.at(-1)?.event).toBe('crawl_partial');
  });

  it('uses small default snapshot batches to keep the streaming response active during serial DB work', async () => {
    const { registry } = buildRegistry([registration]);
    const mock = makeDb(NOW, null);
    const lines = Array.from({ length: 25 }, (_, index) => JSON.stringify({
      id: `snapshot-batch-${index}`,
      headline: `Engineer ${index}`,
      employer: { name: 'Example AB' },
      description: { text: 'Build and maintain data platforms with Python and SQL.' },
      webpage_url: `https://example.com/jobs/snapshot-batch-${index}`,
    })).join('\n') + '\n';

    const result = await runMission12Ingestion(mock.db, {
      store: new InMemoryRecordStore(),
      registry,
      sourceEnv: {},
      now: () => NOW,
      jobtechSnapshotTransport: async () => new Response(lines, {
        status: 200,
        headers: { 'content-type': 'application/jsonl' },
      }),
      resolveFetch: () => async () => {
        throw new Error('Delta endpoint must not run before snapshot completion');
      },
    });

    expect(result).toMatchObject({ processed: 1, failed: 0, imported: 25, rejected: 0 });
    expect(mock.commitBatchSizes).toEqual([10, 10, 5]);
    expect(mock.streamState).toMatchObject({ status: 'snapshot_complete' });
  });

  it('certifies a complete snapshot when multiple source ads deduplicate to one canonical job', async () => {
    const { registry } = buildRegistry([registration]);
    const mock = makeDb(NOW, null);
    const lines = [
      JSON.stringify({
        id: 'snapshot-duplicate-a',
        headline: 'Senior Data Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Build data pipelines with Python and SQL.' },
        webpage_url: 'https://example.com/jobs/shared-canonical',
      }),
      JSON.stringify({
        id: 'snapshot-duplicate-b',
        headline: 'Senior Data Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Build data pipelines with Python and SQL.' },
        webpage_url: 'https://example.com/jobs/shared-canonical',
      }),
    ].join('\n') + '\n';
    const result = await runMission12Ingestion(mock.db, {
      store: new InMemoryRecordStore(),
      registry,
      sourceEnv: {},
      now: () => NOW,
      jobtechSnapshotTransport: async () => new Response(lines, { status: 200 }),
      resolveFetch: () => async () => {
        throw new Error('Delta endpoint must not run before snapshot completion');
      },
    });

    expect(result).toMatchObject({ processed: 1, failed: 0, imported: 1, created: 1, merged: 1, rejected: 0 });
    expect(mock.commits).toHaveLength(1);
    expect((mock.commits[0].provenance as Array<Record<string, unknown>>)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source_job_id: 'all:snapshot-duplicate-a' }),
        expect.objectContaining({ source_job_id: 'all:snapshot-duplicate-b' }),
      ]),
    );
    expect(mock.streamState).toMatchObject({ status: 'snapshot_complete' });
    expect(mock.streamState.snapshot_completed_at).toBeTruthy();
    expect(mock.events.at(-1)?.event).toBe('crawl_complete');
  });

  it('does not certify a capped snapshot and leaves the state eligible for replay', async () => {
    const { registry } = buildRegistry([registration]);
    const mock = makeDb(NOW, null);
    const lines = [
      JSON.stringify({
        id: 'snapshot-1',
        headline: 'Senior Data Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Build data pipelines with Python and SQL.' },
        webpage_url: 'https://example.com/jobs/1',
      }),
      JSON.stringify({
        id: 'snapshot-2',
        headline: 'Platform Engineer',
        employer: { name: 'Example AB' },
        description: { text: 'Operate cloud platforms and Kubernetes.' },
        webpage_url: 'https://example.com/jobs/2',
      }),
    ].join('\n') + '\n';
    const store = new InMemoryRecordStore();
    const result = await runMission12Ingestion(mock.db, {
      store,
      registry,
      sourceEnv: { JOBTECH_SNAPSHOT_MAX_RECORDS: '1' },
      batchSize: 1,
      now: () => NOW,
      jobtechSnapshotTransport: async () => new Response(lines, { status: 200 }),
      resolveFetch: () => async () => [],
    });

    expect(result.failed).toBe(0);
    expect(result.imported).toBe(1);
    expect(mock.streamState.status).toBe('error');
    expect(mock.streamState.snapshot_completed_at).toBeNull();
    expect(mock.events.at(-1)?.event).toBe('crawl_partial');
  });
  it('starts delta catch-up at snapshot start when its completion event is newer', async () => {
    const { registry } = buildRegistry([registration]);
    const snapshotStartedAt = '2026-12-22T09:30:00.000Z';
    const snapshotCompletedAt = '2026-12-22T09:55:00.000Z';
    const snapshotEventAt = '2026-12-22T09:55:05.000Z';
    const mock = makeDb(snapshotEventAt, snapshotCompletedAt, snapshotStartedAt);
    let passedEnv: Record<string, string | undefined> | undefined;

    const result = await runMission12Ingestion(mock.db, {
      store: new InMemoryRecordStore(),
      registry,
      sourceEnv: { JOBTECH_STREAM_LOOKBACK_HOURS: '24' },
      now: () => NOW,
      resolveFetch: () => async (_board, _company, _transport, env) => {
        passedEnv = env;
        return { listings: [], removedSourceJobIds: [], partial: false, reason: null, pages: 1, total: 0, skipped: 0 };
      },
    });

    expect(result).toMatchObject({ processed: 1, failed: 0 });
    expect(passedEnv?.JOBTECH_STREAM_UPDATED_AFTER).toBe('2026-12-22T09:28:00.000Z');
  });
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

  it('falls back to the durable snapshot cursor if the crawl-complete event is unavailable', async () => {
    const { registry } = buildRegistry([registration]);
    const mock = makeDb('2026-12-22T09:59:00.000Z');
    mock.events.splice(0);
    let passedEnv: Record<string, string | undefined> | undefined;
    const result = await runMission12Ingestion(mock.db, {
      store: new InMemoryRecordStore(),
      registry,
      sourceEnv: {},
      now: () => NOW,
      resolveFetch: () => async (_board, _company, _transport, env) => {
        passedEnv = env;
        return { listings: [], removedSourceJobIds: [], partial: false, reason: null, pages: 1, total: 0, skipped: 0 };
      },
    });

    expect(result.failed).toBe(0);
    expect(passedEnv?.JOBTECH_STREAM_UPDATED_AFTER).toBe('2026-12-22T09:57:00.000Z');
    expect(mock.streamState.status).toBe('streaming');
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
