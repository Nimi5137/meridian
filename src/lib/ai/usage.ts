import 'server-only';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Adapter,Provider,Task} from './service';
type UsageTask=Extract<Task,'extraction'|'matching'|'cv'|'cover_letter'|'interview'|'career'|'email'>|'readiness';
type Configured={adapter:Adapter;provider:Provider;model:string};
const validTokens=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=100_000_000?value:null;
/** One quota reservation and one provider call. Records are observations, not billing-grade evidence. */
export async function trackedAdapter(db:SupabaseClient,task:UsageTask,configured:Configured):Promise<Adapter> {
 const started=await db.rpc('begin_ai_usage',{p_task:task,p_provider:configured.provider,p_model:configured.model});
 if(started.error||typeof started.data!=='string')throw new Error('AI request limit reached or usage tracking unavailable');
 const id=started.data;let used=false;
 async function finish(success:boolean,input:unknown,output:unknown){
  try {
   const result=await db.rpc('finish_ai_usage',{
    p_id:id,p_success:success,
    p_input:success?validTokens(input):null,
    p_output:success?validTokens(output):null,
   });
   if(result.error||result.data!==true) throw new Error('AI usage completion could not be recorded');
  } catch {
   throw new Error('AI usage completion could not be recorded; provider output has been withheld.');
  }
 }
 return {capabilities:configured.adapter.capabilities,async generate(request){if(used)throw new Error('AI usage reservation already used');used=true;let result;try{result=await configured.adapter.generate(request);}catch(error){try{await finish(false,null,null);}catch{/* Preserve the provider error; no output is returned. */}throw error;}await finish(true,result.inputTokens,result.outputTokens);return result;}};
}


/**
 * Usage wrapper for non-chat model operations such as embeddings/reranking.
 * It uses the same matching-task ledger and withholds output when usage cannot
 * be accurately finalised. No operation is silently treated as free.
 */
export async function trackedAiOperation<T>(
 db:SupabaseClient,
 task:'matching',
 configured:{provider:Provider;model:string},
 operation:()=>Promise<{value:T;inputTokens:number;outputTokens:number}>,
):Promise<T> {
 const pricing=await db.from('active_ai_models')
  .select('input_usd_per_million,output_usd_per_million')
  .eq('provider',configured.provider)
  .eq('model',configured.model)
  .maybeSingle();
 if(pricing.error||!pricing.data) {
  throw new Error(`AI pricing is not configured for ${configured.provider}/${configured.model}.`);
 }
 const inputPrice=Number(pricing.data.input_usd_per_million);
 const outputPrice=Number(pricing.data.output_usd_per_million);
 if(!Number.isFinite(inputPrice)||inputPrice<0||
    !Number.isFinite(outputPrice)||outputPrice<0||
    inputPrice+outputPrice<=0) {
  throw new Error(`AI pricing is invalid or zero for ${configured.provider}/${configured.model}.`);
 }
 const started=await db.rpc('begin_ai_usage',{
  p_task:task,p_provider:configured.provider,p_model:configured.model,
 });
 if(started.error||typeof started.data!=='string') {
  throw new Error('AI request limit reached or usage tracking unavailable');
 }
 const id=started.data;
 let result:{value:T;inputTokens:number;outputTokens:number};
 try {
  result=await operation();
 } catch(error) {
  try { await db.rpc('finish_ai_usage',{p_id:id,p_success:false,p_input:null,p_output:null}); } catch {}
  throw error;
 }
 if(!Number.isSafeInteger(result.inputTokens)||result.inputTokens<0||
    !Number.isSafeInteger(result.outputTokens)||result.outputTokens<0) {
  try { await db.rpc('finish_ai_usage',{p_id:id,p_success:false,p_input:null,p_output:null}); } catch {}
  throw new Error('AI provider returned invalid token usage; output has been withheld.');
 }
 try {
  const finished=await db.rpc('finish_ai_usage',{
   p_id:id,p_success:true,p_input:result.inputTokens,p_output:result.outputTokens,
  });
  if(finished.error||finished.data!==true) throw new Error('AI usage completion could not be recorded');
 } catch {
  throw new Error('AI usage completion could not be recorded; provider output has been withheld.');
 }
 return result.value;
}
