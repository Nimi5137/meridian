/**
 * One-time, staging-only JobTech JobStream sample import.
 *
 * This deliberately uses the existing Mission012 queue/pipeline/lease-fenced
 * commit path. It creates one temporary board, processes one task, and disables
 * the board in finally. It does not configure or start a recurring worker.
 *
 * Safety: the URL, project ref, and explicit confirmation must all identify
 * Meridian Staging. Production project refs are rejected.
 */
import { createClient } from '@supabase/supabase-js';
import { SupabaseRecordStore, type SupabaseLike } from '../src/lib/jobs/store-supabase';
import { runMission12Ingestion } from '../src/lib/jobs/worker';
import { buildRegistry, type SourceRegistration } from '../src/lib/jobs/source-registry';
import { getAdapter, resolveAdapterFetch } from '../src/lib/jobs/sources';

const STAGING_PROJECT_REF = 'wtvjlrjjwpzfcttkrizu';
const SOURCE = 'jobtech_stream';
const BOARD = 'recent24h';
const COMPANY = 'Swedish Public Employment Service (Arbetsförmedlingen)';

function requireStagingConfiguration(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const confirmation = process.env.MERIDIAN_STAGING_IMPORT_CONFIRM ?? '';

  if (!url || !key) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  let projectRef = '';
  try {
    projectRef = new URL(url).hostname.split('.')[0] ?? '';
  } catch {
    throw new Error('Supabase URL is invalid');
  }
  if (projectRef !== STAGING_PROJECT_REF) {
    throw new Error(`Safety stop: expected Meridian Staging (${STAGING_PROJECT_REF}), received project ref "${projectRef}"`);
  }
  if (confirmation !== STAGING_PROJECT_REF) {
    throw new Error('Safety stop: MERIDIAN_STAGING_IMPORT_CONFIRM must exactly match the staging project ref');
  }
  return { url, key };
}

async function main(): Promise<void> {
  const { url, key } = requireStagingConfiguration();
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Avoid accidentally processing another operator's staging queue.
  const [existingJobs, enabledBoards, pendingTasks] = await Promise.all([
    db.from('jobs').select('id').eq('source', SOURCE).limit(1),
    db.from('job_boards').select('source,board').eq('enabled', true),
    db.from('ingestion_tasks').select('id,status').in('status', ['queued', 'running']).limit(1),
  ]);
  if (existingJobs.error || enabledBoards.error || pendingTasks.error) {
    throw new Error('Could not verify staging ingestion state before import');
  }
  if (existingJobs.data?.length) {
    console.log('A JobTech JobStream sample is already present in staging; no duplicate import was run.');
    return;
  }
  const otherEnabled = (enabledBoards.data ?? []).filter(
    (row) => row.source !== SOURCE || row.board !== BOARD,
  );
  if (otherEnabled.length) {
    throw new Error('Safety stop: another source board is enabled in staging. Disable it before this one-time import.');
  }
  if (pendingTasks.data?.length) {
    throw new Error('Safety stop: staging already has a queued/running ingestion task.');
  }

  const registration: SourceRegistration = {
    id: 'jobtech-stream:sweden:staging-sample',
    kind: 'official_api',
    adapterId: SOURCE,
    board: BOARD,
    company: COMPANY,
    accessMethod: 'JobTech JobStream v2 change stream (public CC0; one-time staging sample)',
    requiresAuthorization: false,
    schedule: { intervalMinutes: 10080, enabled: true },
    rateLimits: { requestsPerMinute: 1 },
  };
  const built = buildRegistry([registration]);
  if (built.rejected.length || built.accepted.length !== 1) {
    throw new Error('Could not register the staging-only JobTech JobStream sample source');
  }

  let boardCreated = false;
  try {
    const { error: boardError } = await db.from('job_boards').upsert({
      source: SOURCE,
      board: BOARD,
      company: COMPANY,
      enabled: true,
      interval_minutes: 10080,
      next_run_at: new Date().toISOString(),
    }, { onConflict: 'source,board' });
    if (boardError) throw new Error('Could not create the temporary staging JobTech board');
    boardCreated = true;

    const adapter = getAdapter(SOURCE);
    const fetch = resolveAdapterFetch(adapter);
    const result = await runMission12Ingestion(db, {
      store: new SupabaseRecordStore(db as unknown as SupabaseLike),
      registry: built.registry,
      resolveFetch: () => (board, company, transport, env) =>
        fetch({ board, company, transport, env }),
      maxClaims: 1,
      batchSize: 50,
      // No enrichment adapter is supplied: this is a data-source/UI test,
      // not an AI-provider usage test.
    });

    console.log(JSON.stringify({
      stagingProjectRef: STAGING_PROJECT_REF,
      source: SOURCE,
      lookbackHours: process.env.JOBTECH_STREAM_LOOKBACK_HOURS ?? '24',
      maxRecords: process.env.JOBTECH_STREAM_MAX_RECORDS ?? '50',
      ...result,
    }));

    if (result.failed || result.imported === 0) {
      throw new Error('JobTech JobStream did not import any usable listings. Check the workflow log for the fetch/normalization result.');
    }
    console.log(`Staging sample ready: ${result.imported} JobTech JobStream listings imported.`);
  } finally {
    if (boardCreated) {
      const { error } = await db.from('job_boards')
        .update({ enabled: false })
        .eq('source', SOURCE)
        .eq('board', BOARD);
      if (error) {
        console.error('CRITICAL: could not disable the temporary JobTech staging board.');
        process.exitCode = 1;
      } else {
        console.log('Temporary JobTech board disabled; no recurring ingestion is configured.');
      }
    }
  }
}

main().catch((error) => {
  console.error('Staging JobTech JobStream sample import failed:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
