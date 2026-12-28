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
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { runIngestion, runMission12Ingestion } from '../src/lib/jobs/worker';
import { SupabaseRecordStore, type SupabaseLike } from '../src/lib/jobs/store-supabase';
import { buildRegistry, globalProviderRegistrations, type SourceRegistration } from '../src/lib/jobs/source-registry';
import { getAdapter, resolveAdapterFetch } from '../src/lib/jobs/sources';
import { aiForTask, type Adapter, type Task } from '../src/lib/ai/service';
import { ensureCentralJobIntelligence, readCentralJobIntelligence } from '../src/lib/jobs/central-job-intelligence';
import { resolveProactiveMatchingFlags, runProactiveMatching } from '../src/lib/jobs/proactive-matching';
import { filterReusableCentralJobEvaluations, resolveCentralJobIntelligenceBatchLimit, selectPendingCentralJobs } from '../src/lib/jobs/central-job-intelligence-batch';
import { isAiEnrichmentAllowed } from '../src/lib/jobs/ai-policy';
import { createHeadcountDescriptionProcessor } from '../src/lib/jobs/headcount-job-description-intelligence';
import {processNotificationEmailOutbox} from '../src/lib/notifications/email-outbox';
import {syncApplicationEmailThreads} from '../src/lib/integrations/application-email-sync';

/**
 * CORRECTION ROUND 4 — production enrichment wiring.
 *
 * Builds the enrichment configuration for the Mission012 worker using the REAL
 * server-side AI adapter from the existing provider registry/configuration
 * (`aiForTask`). The adapter is only constructed when a provider is
 * configured; `aiForTask` throws when the provider/key/model are missing, so
 * NO unconfigured provider is ever silently selected and no mock is introduced.
 *
 * When the provider is NOT configured, this returns `enrichment: undefined`
 * (and `provider: null`) so the worker persists jobs WITHOUT the enrichment
 * stage — the enrichment stage is optional and item 1 ensures JSON-null
 * enrichment cannot break ordinary job commits. The caller logs an explicit
 * warning that production enrichment is not wired; this is documented, not
 * silent.
 *
 * `aiForTaskFn` is injected for testability; the production default is the
 * real `aiForTask`.
 */
export function buildEnrichmentConfig(
  aiForTaskFn: (task: Task) => { adapter: Adapter; provider: string; model: string } = aiForTask,
): { enrichment: { adapter: Adapter; concurrency: number } | undefined; provider: string | null } {
  try {
    const ai = aiForTaskFn('extraction');
    return {
      enrichment: { adapter: ai.adapter, concurrency: 4 },
      provider: `${ai.provider}/${ai.model}`,
    };
  } catch {
    return { enrichment: undefined, provider: null };
  }
}

/**
 * Central job intelligence is platform-level data, not a per-user analysis.
 * It uses source-permitted AI when configured and a deterministic fallback otherwise.
 * Evaluate recently discovered listings from the ingestion worker so the
 * first person to open a job does not need to trigger its extraction. The
 * helper caches by (job id, description hash), so repeated scheduled runs and
 * multiple users reuse the exact same central result.
 */
export async function evaluateRecentlyDiscoveredJobs(
  db: SupabaseClient,
  options: { limit?: number; concurrency?: number; since?: string; includeAll?: boolean } = {},
): Promise<{ checked: number; ready: number; pending: number; failed: number; blocked: number }> {
  // Default to the full active catalogue so older, still-active listings are
  // not silently excluded. Callers can explicitly opt into the recent window.
  const cutoff = options.since ?? (options.includeAll === false
    ? new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    : null);
  const pageSize = 500;
  const extractionProviderConfigured = buildEnrichmentConfig().enrichment !== undefined;
  const batchLimit = resolveCentralJobIntelligenceBatchLimit(extractionProviderConfigured, options.limit);
  const pendingJobs: Array<Record<string, unknown>> = [];
  let offset = 0;

  // Walk key-stable pages, oldest first. Each page is checked against the exact
  // description hash before it is considered complete. Stop as soon as this
  // worker run has enough pending work; completed pages are skipped on the next
  // run, allowing the scan to advance through the catalogue without a cursor
  // table or schema migration.
  for (;;) {
    let jobsQuery = db
      .from('jobs')
      .select('id,title,company,location,source,description,discovered_at')
      .eq('active', true);
    if (cutoff) jobsQuery = jobsQuery.gte('discovered_at', cutoff);
    const { data, error } = await jobsQuery
      .order('discovered_at', { ascending: true, nullsFirst: false })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);

    if (error || !Array.isArray(data)) {
      console.warn('Central job evaluation could not load active jobs');
      return { checked: 0, ready: 0, pending: 0, failed: 1, blocked: 0 };
    }

    const jobs = data as Array<Record<string, unknown> & { id: string; description?: string | null; discovered_at?: string | null }>;
    if (jobs.length === 0) break;

    const jobIds = jobs.map((job) => String(job.id));
    const descriptions = new Map(jobs.map((job) => [
      String(job.id),
      String(job.description ?? ''),
    ]));
    const completed = await readCentralJobIntelligence(db, jobIds, descriptions);
    // When Groq (or another approved extraction provider) is configured, a
    // cached deterministic fallback is not complete for AI-eligible sources.
    // Requeue those jobs so ensureCentralJobIntelligence can upgrade them;
    // retain deterministic results for sources that prohibit AI processing.
    const reusableCompleted = filterReusableCentralJobEvaluations(
      jobs,
      completed,
      extractionProviderConfigured,
      isAiEnrichmentAllowed,
    );

    // Keep retries ordered by their oldest attempt, but always process never-
    // attempted jobs first within each stable page.
    const { data: attemptRows } = await db
      .from('job_enrichments')
      .select('job_id,enriched_at')
      .in('job_id', jobIds)
      .order('enriched_at', { ascending: false });
    const latestAttempt = new Map<string, number>();
    for (const row of (attemptRows ?? []) as Array<Record<string, unknown>>) {
      const id = String(row.job_id);
      if (!latestAttempt.has(id)) {
        const timestamp = new Date(String(row.enriched_at)).getTime();
        latestAttempt.set(id, Number.isFinite(timestamp) ? timestamp : 0);
      }
    }

    const pagePending = selectPendingCentralJobs(jobs, reusableCompleted, latestAttempt, batchLimit - pendingJobs.length);
    pendingJobs.push(...pagePending);

    if (pendingJobs.length >= batchLimit || jobs.length < pageSize) break;
    offset += pageSize;
  }

  let ready = 0;
  let pending = 0;
  let failed = 0;
  let blocked = 0;
  let providerCalls = 0;
  const delayBetweenCallsMs = 40_000;

  for (let index = 0; index < pendingJobs.length; index += 1) {
    const job = pendingJobs[index];
    const outcome = await ensureCentralJobIntelligence(db, {
      id: String(job.id),
      title: String(job.title ?? ''),
      company: String(job.company ?? ''),
      location: String(job.location ?? ''),
      source: String(job.source ?? ''),
      description: String(job.description ?? ''),
    });

    if (outcome.status === 'ready') ready += 1;
    else if (outcome.status === 'pending') pending += 1;
    else if (outcome.status === 'unavailable' && /not permitted/i.test(outcome.message)) blocked += 1;
    else failed += 1;

    const actuallyCalledProvider = outcome.providerCalled;
    if (actuallyCalledProvider) providerCalls += 1;

    if (actuallyCalledProvider && index < pendingJobs.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayBetweenCallsMs));
    }
  }

  console.log(`Central job intelligence pass: ${ready}/${pendingJobs.length} ready, ${pending} pending, ${failed} failed, ${blocked} source-policy blocked; ${providerCalls} AI provider calls.`);
  return { checked: pendingJobs.length, ready, pending, failed, blocked };
}

async function runProactiveMatchingIfEnabled(db: SupabaseClient) {
  const flags = resolveProactiveMatchingFlags(process.env);
  if (!flags.enabled) return;
  const result = await runProactiveMatching(db, {
    dryRun: flags.dryRun,
    limitUsers: 10,
    limitJobsPerUser: 100,
  });
  console.log(
    `Proactive matching ${flags.dryRun ? 'DRY RUN' : 'LIVE'}: ${result.claimed} claimed, ${result.assessed} assessed (${result.qualified} qualified, ${result.notQualified} not qualified, ${result.needsReview} needs review), ${result.lowExtractionConfidence} low-confidence extraction, ${result.noExtractedRequirements} without extracted requirements, ${result.assessmentsWithUnknownMandatory} with unknown mandatory evidence, ${result.assessmentsWithUnassessedMandatory} with unassessed mandatory extraction, ${result.assessmentsWithUnsatisfiedMandatory} with unsatisfied mandatory evidence, ${flags.dryRun ? result.wouldNotify : result.notified} ${flags.dryRun ? 'would notify' : 'notified'}, ${result.failed} failed.`,
  );
}


async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing server-side Supabase configuration');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // Process a small, lease-fenced batch before the longer job-intelligence pass.
  // When SMTP is not configured, the outbox remains pending and no rows are claimed.
  const emailOutbox = await processNotificationEmailOutbox(db);
  if (emailOutbox.claimed > 0) {
    console.log(`Notification email outbox: ${emailOutbox.sent} sent, ${emailOutbox.retrying} retrying, ${emailOutbox.failed} exhausted.`);
  }

  // Refresh only employer conversations explicitly linked to an application.
  // No mailbox-wide scan occurs, and every new reply creates a deduplicated notice.
  try {
    const emailSync = await syncApplicationEmailThreads(db, 30);
    if (emailSync.checked > 0 || emailSync.failed > 0) {
      console.log(`Employer email sync: ${emailSync.checked} threads checked, ${emailSync.imported} replies stored, ${emailSync.failed} failed.`);
    }
  } catch {
    // Mailbox/API/database failures must not block job ingestion or scoring.
    console.warn('Employer email sync unavailable; continuing scheduled worker.');
  }

  // A targeted proactive-matching dry-run avoids claiming an ingestion task or
  // re-evaluating the central catalogue. It is intentionally unavailable in
  // live mode: production matching must use the regular scheduled pipeline.
  if (process.env.PROACTIVE_MATCHING_ONLY === '1') {
    const flags = resolveProactiveMatchingFlags(process.env);
    if (!flags.enabled || !flags.dryRun) {
      throw new Error('PROACTIVE_MATCHING_ONLY requires proactive matching enabled in dry-run mode');
    }
    console.log('Proactive matching-only DRY RUN: skipping ingestion and central job evaluation.');
    await runProactiveMatchingIfEnabled(db);
    return;
  }

  const useMission12 = process.env.MISSION12_INGESTION === '1';

  // A dedicated scheduled service can run central job extraction without
  // touching the ingestion queue. This fills the entire active inventory once
  // and keeps new jobs evaluated on subsequent cron runs.
  if (process.env.CENTRAL_AI_ONLY === '1') {
    const central = await evaluateRecentlyDiscoveredJobs(db, {
      includeAll: process.env.CENTRAL_AI_EVALUATE_ALL !== '0',
    });
    console.log(`Central job intelligence: ${central.ready}/${central.checked} ready, ${central.pending} pending, ${central.failed} failed, ${central.blocked} source-policy blocked`);
    await runProactiveMatchingIfEnabled(db);
    return;
  }

  if (!useMission12) {
    const result = await runIngestion(db);
    console.log(`Ingestion finished: ${result.processed} tasks, ${result.imported} records, ${result.failed} failed`);
    const central = await evaluateRecentlyDiscoveredJobs(db);
    console.log(`Central job intelligence: ${central.ready}/${central.checked} ready, ${central.pending} pending, ${central.failed} failed, ${central.blocked} source-policy blocked`);
    await runProactiveMatchingIfEnabled(db);
    if (result.failed) process.exitCode = 1;
    return;
  }

  // Mission012 path: build the operator source registry from configuration.
  const rawConfig = process.env.MISSION12_SOURCES_JSON;
  let configs: SourceRegistration[] = globalProviderRegistrations();
  if (rawConfig) {
    try {
      const parsed = JSON.parse(rawConfig);
      if (!Array.isArray(parsed)) throw new Error('MISSION12_SOURCES_JSON must be an array');
      configs = parsed as SourceRegistration[];
    } catch (error) {
      throw new Error(`Invalid MISSION12_SOURCES_JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  // Preserve all operator-created boards already in the durable queue (including
  // the existing Greenhouse/Lever/Ashby/SmartRecruiters sources). New global
  // registrations take precedence so missing credentials or revoked approval
  // flags can disable a provider on the next scheduled run.
  const queued = await db
    .from('job_boards')
    .select('source,board,company,enabled,interval_minutes');
  if (queued.error) throw new Error('Could not load existing source-board registrations');

  const configuredKeys = new Set(
    configs.map((registration) => `${registration.adapterId}::${registration.board}`),
  );
  const unsupportedBoards: Array<{ source: string; board: string }> = [];
  for (const board of (queued.data ?? []) as Array<{
    source: string;
    board: string;
    company: string;
    enabled: boolean;
    interval_minutes: number;
  }>) {
    const key = `${board.source}::${board.board}`;
    if (configuredKeys.has(key)) continue;
    try {
      const adapter = getAdapter(board.source);
      if (adapter.kind === 'not_implemented') {
        unsupportedBoards.push({ source: board.source, board: board.board });
        continue;
      }
      configs.push({
        id: `${board.source}:${board.board}`,
        kind: adapter.kind,
        adapterId: adapter.id,
        board: board.board,
        company: board.company,
        accessMethod: adapter.accessMethod,
        requiresAuthorization: adapter.requiresAuthorization,
        schedule: {
          intervalMinutes: board.interval_minutes,
          enabled: board.enabled,
        },
      });
      configuredKeys.add(key);
    } catch {
      unsupportedBoards.push({ source: board.source, board: board.board });
    }
  }

  // Unknown and explicitly unimplemented adapters must not remain scheduled:
  // otherwise enqueue_due_boards would keep creating tasks that can only fail.
  for (const board of unsupportedBoards) {
    const { error } = await db
      .from('job_boards')
      .update({ enabled: false })
      .eq('source', board.source)
      .eq('board', board.board);
    if (error) throw new Error(`Could not disable unsupported source board: ${board.source}/${board.board}`);
    console.warn(`Disabled queued source without a supported adapter: ${board.source}/${board.board}`);
  }

  const { registry, accepted, rejected } = buildRegistry(configs);
  if (rejected.length > 0) {
    console.warn(`Rejected ${rejected.length} invalid source registration(s)`);
  }

  // Synchronize all entries, including disabled ones. This prevents a provider
  // that loses its credentials or licence-approval flag from remaining enabled
  // in the durable queue from a prior run.
  const configuredBoards = accepted.map((registration) => ({
    source: registration.adapterId,
    board: registration.board,
    company: registration.company,
    enabled: registration.schedule.enabled,
    interval_minutes: registration.schedule.intervalMinutes,
  }));
  if (configuredBoards.length > 0) {
    const { error } = await db.from('job_boards').upsert(configuredBoards, { onConflict: 'source,board' });
    if (error) throw new Error('Could not synchronize global provider board configuration');
  }

  const store = new SupabaseRecordStore(db as unknown as SupabaseLike);
  // Resolve a validated registration to a fetch function via the adapter
  // registry. Generic JSON feeds use the hardened transport inside their
  // adapter; ATS adapters use the existing connectors. No source access
  // restriction is bypassed.
  const resolveFetch = (reg: SourceRegistration) => {
    const adapter = getAdapter(reg.adapterId);
    const fetchFn = resolveAdapterFetch(adapter);
    return (
      board: string,
      company: string,
      transport?: typeof fetch,
      env?: Record<string, string | undefined>,
      checkpoint?: { cursor: string | null; since: string | null },
    ) => fetchFn({ board, company, transport, env, checkpoint });
  };

  // Optional per-listing AI enrichment is intentionally disabled when no
  // extraction provider is configured. This is not an ingestion failure:
  // deterministic central job intelligence still runs after this pipeline.
  const { enrichment, provider } = buildEnrichmentConfig();
  // Headcount's separate two-stage processor is inert unless all three
  // description-rights flags are true AND the extraction adapter is configured.
  const headcountDescriptionProcessor = enrichment
    ? createHeadcountDescriptionProcessor(enrichment.adapter, { env: process.env })
    : undefined;
  if (!enrichment) {
    console.log(
      'Mission012: optional AI enrichment is disabled; ingestion continues and deterministic central evaluation remains enabled.',
    );
  } else {
    console.log(`Mission012: enrichment wired with provider ${provider}`);
  }

  const result = await runMission12Ingestion(db, {
    store,
    registry,
    resolveFetch,
    enrichment,
    headcountDescriptionProcessor,
  });
  console.log(
    `Mission012 ingestion finished: ${result.processed} tasks, ${result.imported} records, ` +
      `${result.failed} failed, ${result.created} created, ${result.merged} merged, ${result.enriched} enriched`,
  );
  console.log(`Registry: ${accepted.length} accepted, ${rejected.length} rejected`);
  const central = await evaluateRecentlyDiscoveredJobs(db);
  console.log(`Central job intelligence: ${central.ready}/${central.checked} ready, ${central.pending} pending, ${central.failed} failed, ${central.blocked} source-policy blocked`);
    await runProactiveMatchingIfEnabled(db);
  if (result.failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error('Worker could not complete', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
