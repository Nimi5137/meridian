/**
 * Priority-3 test: scheduled ingestion cron route handler.
 *
 * Verifies the route's contract:
 *  - Returns 503 when the cron secret is not configured.
 *  - Returns 401 when the provided secret does not match.
 *  - Authenticates via x-cron-secret or Bearer authorization header.
 *  - On success, loads enabled boards, builds a registry, wires the real
 *    connector adapter (fetchBoard), runs the worker, and returns the result.
 *  - Returns 500 when the worker throws.
 *
 * The Supabase admin client and the worker are mocked so no live database or
 * network is touched.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));

const mockAdminClient = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({
  adminClient: () => mockAdminClient(),
}));

const mockRunMission12Ingestion = vi.fn();
vi.mock('@/lib/jobs/worker', () => ({
  runMission12Ingestion: (...args: unknown[]) => mockRunMission12Ingestion(...args),
}));

const mockFetchBoard = vi.fn();
vi.mock('@/lib/jobs/connectors', () => ({
  fetchBoard: (...args: unknown[]) => mockFetchBoard(...args),
}));

// The store-supabase module is imported for its class; we let it load normally
// but it will receive the mocked admin client (which has a chainable `from`).

import { POST } from '../src/app/api/cron/ingestion/route';

/** A chainable mock for the Supabase `.from()` query builder. */
function mockFrom(rows: unknown[]) {
  const builder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    then: vi.fn(async (resolve: (v: unknown) => void) => resolve({ data: rows, error: null })),
  };
  return builder;
}

function makeAdminClient(boards: unknown[]) {
  return {
    from: vi.fn(() => mockFrom(boards)),
    rpc: vi.fn(async () => {
      // No RPCs are expected in the route path itself; the worker is mocked.
      return { data: null, error: null };
    }),
  };
}

describe('POST /api/cron/ingestion', () => {
  const SECRET = 'test-cron-secret-123';

  beforeEach(() => {
    vi.stubEnv('INGESTION_CRON_SECRET', SECRET);
    mockAdminClient.mockReset();
    mockRunMission12Ingestion.mockReset();
    mockFetchBoard.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 503 when the cron secret is not configured', async () => {
    vi.stubEnv('INGESTION_CRON_SECRET', '');
    const req = new Request('https://example.com/api/cron/ingestion', {
      method: 'POST',
      headers: { 'x-cron-secret': SECRET },
    });
    const res = await POST(req);
    expect(res.status).toBe(503);
  });

  it('returns 401 when the secret does not match', async () => {
    const req = new Request('https://example.com/api/cron/ingestion', {
      method: 'POST',
      headers: { 'x-cron-secret': 'wrong-secret' },
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('returns 401 when no secret is provided', async () => {
    const req = new Request('https://example.com/api/cron/ingestion', { method: 'POST' });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('accepts Bearer authorization as the secret', async () => {
    mockAdminClient.mockReturnValue(makeAdminClient([]));
    mockRunMission12Ingestion.mockResolvedValue({
      processed: 0, failed: 0, imported: 0, created: 0, updated: 0,
      merged: 0, rejected: 0, enriched: 0, enrichment_blocked: 0,
    });
    const req = new Request('https://example.com/api/cron/ingestion', {
      method: 'POST',
      headers: { authorization: `Bearer ${SECRET}` },
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
  });

  it('loads enabled boards, builds registry, wires fetchBoard, runs the worker', async () => {
    const boards = [
      { source: 'greenhouse', board: 'acme', company: 'Acme Co', interval_minutes: 360 },
    ];
    mockAdminClient.mockReturnValue(makeAdminClient(boards));
    mockRunMission12Ingestion.mockResolvedValue({
      processed: 1, failed: 0, imported: 3, created: 3, updated: 0,
      merged: 0, rejected: 0, enriched: 3, enrichment_blocked: 0,
    });

    const req = new Request('https://example.com/api/cron/ingestion', {
      method: 'POST',
      headers: { 'x-cron-secret': SECRET },
    });
    const res = await POST(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.result.imported).toBe(3);

    // The worker was called with the admin client, a store, a registry, and
    // a resolveFetch that wires the real fetchBoard connector.
    expect(mockRunMission12Ingestion).toHaveBeenCalledTimes(1);
    const workerArgs = mockRunMission12Ingestion.mock.calls[0][1];
    expect(workerArgs.registry).toBeDefined();
    expect(workerArgs.resolveFetch).toBeTypeOf('function');
    expect(workerArgs.store).toBeDefined();
    // No fetchListings fallback is injected (production uses the real adapter).
    expect(workerArgs.fetchListings).toBeUndefined();

    // The admin client was used to load job_boards.
    expect(mockAdminClient).toHaveBeenCalled();
  });

  it('returns 500 when the worker throws', async () => {
    mockAdminClient.mockReturnValue(makeAdminClient([]));
    mockRunMission12Ingestion.mockRejectedValue(new Error('Could not claim a task'));

    const req = new Request('https://example.com/api/cron/ingestion', {
      method: 'POST',
      headers: { 'x-cron-secret': SECRET },
    });
    const res = await POST(req);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error).toContain('Could not claim a task');
  });
});
