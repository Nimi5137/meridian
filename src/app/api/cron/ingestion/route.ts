import 'server-only';

import { adminClient } from '@/lib/supabase/admin';
import { runMission12Ingestion } from '@/lib/jobs/worker';
import { SupabaseRecordStore, type SupabaseLike } from '@/lib/jobs/store-supabase';
import { SourceRegistry, type SourceRegistration } from '@/lib/jobs/source-registry';
import { fetchBoard } from '@/lib/jobs/connectors';
import type { Source } from '@/lib/jobs/connectors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Scheduled ingestion trigger.
 *
 * This route is the production invocation point for the Mission012 ingestion
 * worker: a cron service (Vercel Cron, a container scheduler, or an external
 * timer) hits this endpoint on a schedule. It:
 *
 *   1. Authenticates the caller with a shared cron secret (never exposed to
 *      unauthenticated clients — the route uses the service-role client and
 *      touches the lease-fenced ingestion RPCs, which are service_role-only).
 *   2. Loads the enabled `job_boards` rows from the durable queue and builds
 *      a `SourceRegistry` from them.
 *   3. Wires the real ATS connectors (`fetchBoard`) as the fetch adapter, so
 *      the worker fetches live boards — no mock fallback.
 *   4. Runs `runMission12Ingestion`, which claims lease-fenced tasks, fetches,
 *      normalizes, dedupes, enriches, commits in bounded lease-fenced batches,
 *      records dead-letter entries for rejections, and completes tasks.
 *
 * The route is additive: it does not alter any existing behavior, only
 * provides the missing scheduled invocation of the already-built worker.
 */

interface JobBoardRow {
  source: Source;
  board: string;
  company: string;
  interval_minutes: number;
}

function boardToRegistration(board: JobBoardRow): SourceRegistration {
  return {
    id: `${board.source}:${board.board}`,
    kind: 'official_api',
    adapterId: board.source,
    board: board.board,
    company: board.company,
    accessMethod: `${board.source} ATS board (${board.board})`,
    requiresAuthorization: false,
    schedule: {
      intervalMinutes: board.interval_minutes,
      enabled: true,
    },
  };
}

/** Load enabled boards and build a validated registry. */
async function buildRegistry(db: ReturnType<typeof adminClient>): Promise<SourceRegistry> {
  const res = await db
    .from('job_boards')
    .select('source, board, company, interval_minutes')
    .eq('enabled', true);
  if (res.error || !Array.isArray(res.data)) {
    throw new Error('Could not load enabled job boards');
  }
  const registry = new SourceRegistry();
  for (const row of res.data as JobBoardRow[]) {
    if (!row.source || !row.board || !row.company) continue;
    try {
      registry.register(boardToRegistration(row));
    } catch {
      // An invalid board registration is skipped, not fatal: one bad board
      // must not block ingestion for the others.
    }
  }
  return registry;
}

export async function POST(request: Request): Promise<Response> {
  // Cron-secret authentication. The endpoint drives service-role ingestion
  // RPCs, so it must never be reachable without an authenticated scheduler.
  const secret = process.env.INGESTION_CRON_SECRET;
  if (!secret) {
    return new Response('Ingestion cron is not configured', { status: 503 });
  }
  const provided =
    request.headers.get('x-cron-secret') ??
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!provided || provided !== secret) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    const db = adminClient();
    const registry = await buildRegistry(db);
    // The record store operates through the minimal SupabaseLike surface
    // (only `.from()`); the full service-role client satisfies it structurally.
    const store = new SupabaseRecordStore(db as unknown as SupabaseLike);

    // The real connector adapter: fetches live ATS boards. No mock fallback.
    const resolveFetch = (reg: SourceRegistration) => {
      const source = reg.adapterId as Source;
      return (board: string, company: string, transport?: typeof fetch) =>
        fetchBoard(source, board, company, transport);
    };

    const result = await runMission12Ingestion(db, {
      store,
      registry,
      resolveFetch,
    });

    return new Response(
      JSON.stringify({ ok: true, result }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ingestion run failed';
    return new Response(
      JSON.stringify({ ok: false, error: message }),
      { status: 500, headers: { 'content-type': 'application/json' } },
    );
  }
}
