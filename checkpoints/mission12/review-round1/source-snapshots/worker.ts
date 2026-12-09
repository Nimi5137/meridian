/** Bounded worker logic. The caller supplies a privileged server-only client. */
import type {SupabaseClient} from '@supabase/supabase-js';
import {z} from 'zod';
import {fetchBoard, type Source} from './connectors';
import {processBatch, CollectingRecordStore, type RecordStore, type PipelineContext} from './pipeline';
import type {RawListing} from './normalize';

const claimSchema=z.object({
 task_id:z.string().uuid(),token:z.string().uuid(),
 source:z.enum(['greenhouse','lever','lever_eu','ashby','smartrecruiters']),
 board:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
 company:z.string().min(1).max(200).refine(value=>!!value.trim()),
});

/**
 * Mission012 worker claim schema. Unlike the legacy worker, sources are not
 * limited to the five static ATS adapters: dynamic and feed-based sources are
 * registered in the source registry, so the source is a validated string
 * (non-empty, bounded) rather than a fixed enum.
 */
const mission12ClaimSchema=z.object({
 task_id:z.string().uuid(),token:z.string().uuid(),
 source:z.string().min(1).max(64),
 board:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
 company:z.string().min(1).max(200).refine(value=>!!value.trim()),
});

/**
 * Run at most ten claims. Partial batches may already be committed on failure;
 * lease-fenced idempotent upserts make a subsequent retry safe. A successful
 * fetch is not enough: every batch and the final lease transition must succeed.
 */
export async function runIngestion(db:SupabaseClient,fetchListings:typeof fetchBoard=fetchBoard):Promise<{processed:number;failed:number;imported:number}> {
 const scheduled=await db.rpc('enqueue_due_boards');if(scheduled.error)throw new Error('Could not enqueue due boards');
 let processed=0,failed=0,imported=0;
 for(let i=0;i<10;i++){
  const claim=await db.rpc('claim_ingestion_task');if(claim.error)throw new Error('Could not claim a task');
  if(!Array.isArray(claim.data))throw new Error('Invalid task claim response');
  if(claim.data.length===0)break;
  if(claim.data.length!==1)throw new Error('Invalid task claim response');
  const parsed=claimSchema.safeParse(claim.data[0]);if(!parsed.success)throw new Error('Invalid task claim response');
  const task=parsed.data;processed++;
  try {
   const jobs=await fetchListings(task.source as Source,task.board,task.company);
   for(let offset=0;offset<jobs.length;offset+=100){
    const batch=jobs.slice(offset,offset+100);const result=await db.rpc('commit_ingestion_batch',{p_id:task.task_id,p_token:task.token,p_jobs:batch});
    if(result.error||result.data!==batch.length)throw new Error('Batch commit failed or lease lost');
   }
   const finished=await db.rpc('finish_ingestion_task',{p_id:task.task_id,p_token:task.token,p_success:true,p_count:jobs.length,p_error:null});
   if(finished.error||finished.data!==true)throw new Error('Task lease lost before completion');
   imported+=jobs.length;
  } catch {
   failed++;
   try {
    const finished=await db.rpc('finish_ingestion_task',{p_id:task.task_id,p_token:task.token,p_success:false,p_count:0,p_error:'Provider or storage error'});
    if(finished.error||finished.data!==true)console.error('Task failure could not be recorded; lease recovery will retry');
   } catch {console.error('Task failure could not be recorded; lease recovery will retry');}
  }
 }
 return {processed,failed,imported};
}

/**
 * Mission012 pipeline worker. Runs the full connected flow against the durable
 * ingestion queue: claim task → fetch via source adapter → normalize →
 * deduplicate → lifecycle → enrichment → lease-fenced persistent commit.
 *
 * It preserves the existing queue, task claiming, lease fencing, and retry
 * guarantees: the batch is committed through the lease-fenced
 * `commit_ingestion_records` RPC (an extension of `commit_ingestion_batch`),
 * never a direct per-record write. Reads (candidate lookup) go through the
 * RecordStore; writes are buffered and committed in one lease-fenced call, so a
 * lost lease prevents the commit and a retry is safe (idempotent upserts).
 *
 * The fetch adapter and store are injected so the flow is testable without a
 * hosted database or network.
 */
export interface Mission12WorkerOptions {
  /** Read-through store for candidate lookup and reconciliation. */
  store: RecordStore;
  /** Resolves (source, board, company) to raw listings via a source adapter. */
  fetchListings: (source: string, board: string, company: string, transport?: typeof fetch) => Promise<RawListing[]>;
  /** Optional AI adapter for enrichment. */
  enrichment?: { adapter: unknown; concurrency?: number };
  /** Max task claims per run. Default 10. */
  maxClaims?: number;
  /** Batch size for processing. Default 100. */
  batchSize?: number;
  /** Clock for deterministic lifecycle/enrichment timestamps. */
  now?: () => string;
}

export interface Mission12WorkerResult {
  processed: number;
  failed: number;
  imported: number;
  created: number;
  updated: number;
  merged: number;
  rejected: number;
  enriched: number;
}

export async function runMission12Ingestion(
  db: SupabaseClient,
  options: Mission12WorkerOptions,
): Promise<Mission12WorkerResult> {
  const { store, fetchListings, enrichment, maxClaims = 10, batchSize = 100, now } = options;
  const clock = now ?? (() => new Date().toISOString());

  const scheduled = await db.rpc('enqueue_due_boards');
  if (scheduled.error) throw new Error('Could not enqueue due boards');

  const result: Mission12WorkerResult = {
    processed: 0, failed: 0, imported: 0,
    created: 0, updated: 0, merged: 0, rejected: 0, enriched: 0,
  };

  for (let i = 0; i < maxClaims; i += 1) {
    const claim = await db.rpc('claim_ingestion_task');
    if (claim.error) throw new Error('Could not claim a task');
    if (!Array.isArray(claim.data)) throw new Error('Invalid task claim response');
    if (claim.data.length === 0) break;
    if (claim.data.length !== 1) throw new Error('Invalid task claim response');
    const parsed = mission12ClaimSchema.safeParse(claim.data[0]);
    if (!parsed.success) throw new Error('Invalid task claim response');
    const task = parsed.data;
    result.processed += 1;

    try {
      const listings = await fetchListings(task.source, task.board, task.company);
      // Reads go through the real store; writes are buffered, not written
      // directly, so the lease-fenced RPC remains the only write path.
      const collecting = new CollectingRecordStore(store);
      const ctx: PipelineContext = {
        meta: { source: task.source, board: task.board, company: task.company, now: clock() },
        now: clock(),
        enrichment: enrichment as PipelineContext['enrichment'],
      };
      const { summary } = await processBatch(listings, collecting, ctx, batchSize);

      const records = collecting.clear();
      // Lease-fenced persistent commit. Rejects if the lease was lost.
      const commit = await db.rpc('commit_ingestion_records', {
        p_id: task.task_id,
        p_token: task.token,
        p_records: records,
      });
      if (commit.error || commit.data !== records.length) {
        throw new Error('Batch commit failed or lease lost');
      }

      const finished = await db.rpc('finish_ingestion_task', {
        p_id: task.task_id, p_token: task.token,
        p_success: true, p_count: listings.length, p_error: null,
      });
      if (finished.error || finished.data !== true) {
        throw new Error('Task lease lost before completion');
      }

      result.imported += listings.length;
      result.created += summary.created;
      result.updated += summary.updated;
      result.merged += summary.merged;
      result.rejected += summary.rejected;
      result.enriched += summary.enriched;
    } catch {
      result.failed += 1;
      try {
        const finished = await db.rpc('finish_ingestion_task', {
          p_id: task.task_id, p_token: task.token,
          p_success: false, p_count: 0, p_error: 'Provider or storage error',
        });
        if (finished.error || finished.data !== true) {
          console.error('Task failure could not be recorded; lease recovery will retry');
        }
      } catch {
        console.error('Task failure could not be recorded; lease recovery will retry');
      }
    }
  }
  return result;
}
