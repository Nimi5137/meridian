import 'server-only';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveOpenAiCompatibleBaseUrl } from './openai-compatible';
import { isQwenModel } from './service';
import { runAiOperation } from './task-runner';
import { trackedAiOperation } from './usage';

const MAX_TEXTS=64;
const MAX_DOCUMENTS=100;
const MAX_TEXT_LENGTH=40_000;
const MAX_RESPONSE_BYTES=8*1024*1024;
const TOKEN_LIMIT=z.number().int().nonnegative().max(100_000_000);

type RetrievalKind='embedding'|'reranker';
export interface RetrievalModelConfig {
 provider:'openai';
 model:string;
 key:string;
 baseUrl:string;
 endpointUrl?:string;
}

function validateInferenceEndpoint(raw:string):string {
 let parsed:URL; try{parsed=new URL(raw);}catch{throw new Error('Inference endpoint must be an absolute URL.');}
 if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash)throw new Error('Inference endpoint must be HTTPS and cannot contain credentials, query parameters, or fragments.');
 return parsed.toString().replace(/\/$/,'');
}
export function resolveRetrievalModelConfig(kind:RetrievalKind,env:Record<string,string|undefined>=process.env):RetrievalModelConfig {
 const prefix=kind==='embedding'?'AI_EMBEDDING':'AI_RERANKER';
 const model=env[`${prefix}_MODEL`]?.trim();
 if(!model||!/^[A-Za-z0-9._:/-]{1,160}$/.test(model))throw new Error(`${kind} model is not configured with a valid model ID.`);
 if(isQwenModel(model)&&env.AI_QWEN_ENABLED?.trim().toLowerCase()!=='true')throw new Error('Qwen inference is disabled. Set AI_QWEN_ENABLED=true after DeepInfra billing is available.');
 const endpointUrl=kind==='reranker'&&env.AI_RERANKER_ENDPOINT_URL?validateInferenceEndpoint(env.AI_RERANKER_ENDPOINT_URL):undefined;
 const base=env[`${prefix}_BASE_URL`]||env.OPENAI_BASE_URL||(kind==='reranker'&&endpointUrl?'https://api.deepinfra.com/v1/openai':undefined);
 if(!base)throw new Error(`${kind} requires an explicit OpenAI-compatible base URL; refusing to send candidate data to an implicit provider endpoint.`);
 const baseUrl=resolveOpenAiCompatibleBaseUrl(base);
 const deepInfraHost=new URL(endpointUrl??baseUrl).hostname.toLowerCase()==='api.deepinfra.com';
 const key=(env[`${prefix}_API_KEY`]||(deepInfraHost?env.DEEPINFRA_API_KEY:undefined)||env.OPENAI_API_KEY)?.trim();
 if(!key)throw new Error(`${kind} inference API key is not configured.`);
 return {provider:'openai',model,key,baseUrl,...(endpointUrl?{endpointUrl}:{})};
}

async function readJson(response:Response):Promise<unknown> {
 const length=response.headers.get('content-length');
 if(length && Number.isFinite(Number(length)) && Number(length)>MAX_RESPONSE_BYTES) {
  throw new Error('Inference provider returned an oversized response.');
 }
 if(!response.body) throw new Error('Inference provider returned an empty response.');
 const reader=response.body.getReader();
 const chunks:Uint8Array[]=[];
 let size=0;
 try {
  for(;;) {
   const {done,value}=await reader.read();
   if(done) break;
   size+=value.byteLength;
   if(size>MAX_RESPONSE_BYTES) {
    await reader.cancel();
    throw new Error('Inference provider returned an oversized response.');
   }
   chunks.push(value);
  }
 } finally { reader.releaseLock(); }
 const bytes=new Uint8Array(size);
 let offset=0;
 for(const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.byteLength; }
 try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); }
 catch { throw new Error('Inference provider returned invalid JSON.'); }
}

async function postJson(
 config:RetrievalModelConfig,
 route:'embeddings'|'rerank',
 payload:Record<string,unknown>,
 endpointUrl?:string,
):Promise<unknown> {
 let response:Response;
 try {
  response=await fetch(endpointUrl??`${config.baseUrl}/${route}`,{
   method:'POST',
   headers:{'content-type':'application/json',authorization:`Bearer ${config.key}`},
   body:JSON.stringify(payload),
   signal:AbortSignal.timeout(30_000),
   redirect:'error',
  });
 } catch {
  throw new Error('OpenAI-compatible inference endpoint could not be reached or timed out.');
 }
 if(!response.ok) {
  // Do not echo provider response bodies: they may contain prompts or secrets.
  throw new Error(`OpenAI-compatible inference request failed with HTTP ${response.status}.`);
 }
 return readJson(response);
}

function validateTextInputs(values:string[],max:number,label:string):void {
 if(!Array.isArray(values)||values.length<1||values.length>max) {
  throw new Error(`${label} must contain between 1 and ${max} items.`);
 }
 if(values.some(value=>typeof value!=='string'||value.trim().length===0||value.length>MAX_TEXT_LENGTH)) {
  throw new Error(`${label} contains an empty or oversized text value.`);
 }
}

function measuredInputTokens(raw:unknown):number {
 const usage=z.object({
  total_tokens:TOKEN_LIMIT.optional(),
  prompt_tokens:TOKEN_LIMIT.optional(),
  input_tokens:TOKEN_LIMIT.optional(),
 }).safeParse(raw);
 if(!usage.success || raw==null) throw new Error('Inference response is not metered or has invalid token usage; output has been withheld.');
 const tokens=usage.data.total_tokens ?? usage.data.prompt_tokens ?? usage.data.input_tokens;
 if(tokens===undefined) throw new Error('Inference response is not metered; output has been withheld.');
 return tokens;
}

export interface EmbedTextsOptions {
 inputType:'query'|'document';
 instruction?:string;
}

/**
 * Create L2-normalised embeddings through an OpenAI-compatible endpoint.
 * Query instructions follow Qwen3-Embedding's retrieval prompting convention.
 * The caller remains responsible for storing vectors and versioning the index.
 */
export async function embedTexts(
 db:SupabaseClient,
 userId:string,
 texts:string[],
 options:EmbedTextsOptions,
):Promise<number[][]> {
 validateTextInputs(texts,MAX_TEXTS,'Embedding input');
 if(options.inputType!=='query' && options.inputType!=='document') throw new Error('Invalid embedding input type.');
 const config=resolveRetrievalModelConfig('embedding');
 const instruction=(options.instruction ?? 'Given a candidate career profile, retrieve job descriptions that best match the candidate\'s skills, experience, seniority and preferences.').trim();
 const input=options.inputType==='query'
  ? texts.map(text=>`Instruct: ${instruction}
Query: ${text}`)
  : texts;
 return runAiOperation(db,userId,()=>trackedAiOperation(
  db,'matching',{provider:config.provider,model:config.model},
  async()=>{
   const raw=await postJson(config,'embeddings',{model:config.model,input,encoding_format:'float'});
   const parsed=z.object({
    data:z.array(z.object({index:z.number().int().nonnegative(),embedding:z.array(z.number().finite()).min(1)})).min(1),
    usage:z.unknown().optional(),
   }).safeParse(raw);
   if(!parsed.success || parsed.data.data.length!==texts.length) {
    throw new Error('Embedding provider returned an incomplete or invalid vector batch.');
   }
   const ordered:Array<number[]|undefined>=Array(texts.length).fill(undefined);
   let dimension:number|undefined;
   for(const item of parsed.data.data) {
    if(item.index>=texts.length || ordered[item.index]) throw new Error('Embedding provider returned duplicate or out-of-range indices.');
    if(dimension===undefined) dimension=item.embedding.length;
    if(item.embedding.length!==dimension) throw new Error('Embedding provider returned inconsistent vector dimensions.');
    const norm=Math.sqrt(item.embedding.reduce((sum,value)=>sum+value*value,0));
    if(!Number.isFinite(norm)||norm<=0) throw new Error('Embedding provider returned an invalid zero vector.');
    ordered[item.index]=item.embedding.map(value=>value/norm);
   }
   if(ordered.some(value=>!value)) throw new Error('Embedding provider omitted one or more requested vectors.');
   return {value:ordered as number[][],inputTokens:measuredInputTokens(parsed.data.usage),outputTokens:0};
  },
 ));
}

export interface RerankDocument {
 id:string;
 text:string;
 [key:string]:unknown;
}
export interface RankedDocument<T extends RerankDocument> {
 document:T;
 score:number;
}

/**
 * Rerank a bounded shortlist. Supports DeepInfra's Qwen3 scores-vector API
 * and maps scores back to original input documents. It does not replace
 * deterministic eligibility or profile-evidence checks.
 */
export async function rerankDocuments<T extends RerankDocument>(
 db:SupabaseClient,
 userId:string,
 query:string,
 documents:T[],
 topN=Math.min(20,documents.length),
):Promise<RankedDocument<T>[]> {
 if(typeof query!=='string'||!query.trim()||query.length>MAX_TEXT_LENGTH) throw new Error('Rerank query is empty or oversized.');
 if(!Array.isArray(documents)||documents.length<1||documents.length>MAX_DOCUMENTS) {
  throw new Error(`Rerank documents must contain between 1 and ${MAX_DOCUMENTS} items.`);
 }
 validateTextInputs(documents.map(item=>item?.text),MAX_DOCUMENTS,'Rerank documents');
 if(!Number.isInteger(topN)||topN<1||topN>documents.length) throw new Error('topN must be between 1 and the document count.');
 const config=resolveRetrievalModelConfig('reranker');
 return runAiOperation(db,userId,()=>trackedAiOperation(
  db,'matching',{provider:config.provider,model:config.model},
  async()=>{
   if(config.endpointUrl) {
    // DeepInfra's Qwen3 API accepts query/document arrays and returns a scores vector.
    const raw=await postJson(config,'rerank',{
     queries:[query],documents:documents.map(item=>item.text),
     instruction:'Given a candidate career profile, rank job descriptions by relevance to the candidate’s confirmed skills, experience, seniority and stated preferences. Do not infer missing qualifications.',
    },config.endpointUrl);
    const parsed=z.object({scores:z.array(z.number().finite()).min(1),usage:z.unknown().optional()}).safeParse(raw);
    if(!parsed.success||parsed.data.scores.length!==documents.length)throw new Error('Reranker returned an incomplete or invalid score vector.');
    const ranked=parsed.data.scores.map((score,index)=>({document:documents[index],score})).sort((a,b)=>b.score-a.score).slice(0,topN);
    // DeepInfra's scores-only endpoint omits token usage. This estimate is for
    // quota telemetry only and is not provider-billed token evidence.
    const estimatedTokens=Math.ceil((query.length+documents.reduce((sum,item)=>sum+item.text.length,0))/3);
    const inputTokens=parsed.data.usage==null?estimatedTokens:measuredInputTokens(parsed.data.usage);
    return {value:ranked,inputTokens,outputTokens:0};
   }

   // Retain the generic /rerank contract for other OpenAI-compatible servers.
   const raw=await postJson(config,'rerank',{
    model:config.model,query,documents:documents.map(item=>item.text),top_n:topN,return_documents:false,
   });
   const parsed=z.object({
    results:z.array(z.object({index:z.number().int(),relevance_score:z.number().finite()})).min(1),
    usage:z.unknown(),
   }).safeParse(raw);
   if(!parsed.success)throw new Error('Reranker returned an invalid result list.');
   const seen=new Set<number>();
   for(const item of parsed.data.results) {
    if(item.index<0||item.index>=documents.length||seen.has(item.index)) {
     throw new Error('Reranker returned duplicate or out-of-range document indices.');
    }
    seen.add(item.index);
   }
   const ranked=parsed.data.results.map(item=>({document:documents[item.index],score:item.relevance_score}))
    .sort((a,b)=>b.score-a.score).slice(0,topN);
   return {value:ranked,inputTokens:measuredInputTokens(parsed.data.usage),outputTokens:0};
  },
 ));
}
