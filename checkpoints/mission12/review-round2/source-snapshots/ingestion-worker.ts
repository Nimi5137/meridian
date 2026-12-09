/**
 * Ingestion worker entry point. Run once from an external scheduler. No
 * in-memory scheduling or credentials in clients.
 *
 * Two execution paths:
 *   * DEFAULT (legacy): `runIngestion` — the original bounded worker against
 *     the durable queue and `commit_ingestion_batch`. Preserved unchanged so
 *     existing deployments keep working.
 *   * OPT-IN (Mission012): set MISSION12_INGESTION=1 to run
 *     `runMission12Ingestion` — the full connected pipeline (registry →
 *     adapter → fetch → normalize → dedupe → lifecycle → enrichment →
 *     lease-fenced `commit_ingestion_records` commit → source health event).
 *
 * The Mission012 path requires an operator source registry, supplied as JSON
 * via MISSION12_SOURCES_JSON (an array of SourceRegistration objects). Source
 * registration is an operator/server-side concern: it is NOT exposed to
 * unauthenticated callers, and unknown/unregistered sources fail clearly.
 *
 * No production route for arbitrary crawling or source registration is added
 * here; this script is invoked only by the external scheduler with the
 * service-role client.
 */
import { createClient } from '@supabase/supabase-js';
import { runIngestion, runMission12Ingestion } from '../src/lib/jobs/worker';
import { SupabaseRecordStore, type SupabaseLike } from '../src/lib/jobs/store-supabase';
import { buildRegistry, type SourceRegistration } from '../src/lib/jobs/source-registry';
import { getAdapter } from '../src/lib/jobs/sources';

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing server-side Supabase configuration');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const useMission12 = process.env.MISSION12_INGESTION === '1';

  if (!useMission12) {
    const result = await runIngestion(db);
    console.log(`Ingestion finished: ${result.processed} tasks, ${result.imported} records, ${result.failed} failed`);
    if (result.failed) process.exitCode = 1;
    return;
  }

  // Mission012 path: build the operator source registry from configuration.
  const rawConfig = process.env.MISSION12_SOURCES_JSON;
  let configs: SourceRegistration[] = [];
  if (rawConfig) {
    try {
      const parsed = JSON.parse(rawConfig);
      if (!Array.isArray(parsed)) throw new Error('MISSION12_SOURCES_JSON must be an array');
      configs = parsed as SourceRegistration[];
    } catch (error) {
      throw new Error(`Invalid MISSION12_SOURCES_JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const { registry, accepted, rejected } = buildRegistry(configs);
  if (rejected.length > 0) {
    console.warn(`Rejected ${rejected.length} invalid source registration(s)`);
  }

  const store = new SupabaseRecordStore(db as unknown as SupabaseLike);
  // Resolve a validated registration to a fetch function via the adapter
  // registry. Generic JSON feeds use the hardened transport inside their
  // adapter; ATS adapters use the existing connectors. No source access
  // restriction is bypassed.
  const resolveFetch = (reg: SourceRegistration) =>
    (board: string, company: string, transport?: typeof fetch) =>
      getAdapter(reg.adapterId).fetch({ board, company, transport });

  const result = await runMission12Ingestion(db, {
    store,
    registry,
    resolveFetch,
  });
  console.log(
    `Mission012 ingestion finished: ${result.processed} tasks, ${result.imported} records, ` +
      `${result.failed} failed, ${result.created} created, ${result.merged} merged, ${result.enriched} enriched`,
  );
  console.log(`Registry: ${accepted.length} accepted, ${rejected.length} rejected`);
  if (result.failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Worker could not complete', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
