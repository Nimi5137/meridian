/** Server-only AI gateway. Credentials and model configuration must never reach a client. */
import 'server-only';
import { z, type ZodType } from 'zod';
import {validAiModelName} from './config';
import { resolveOpenAiCompatibleBaseUrl } from './openai-compatible';
export type Provider = 'groq' | 'openai' | 'anthropic' | 'google';
export type Task =
  | 'extraction'
  | 'matching'
  | 'cv'
  | 'cover_letter'
  | 'email'
  | 'interview'
  | 'career';
export interface GenerateRequest {
 system: string;
 prompt: string;
 maxTokens?: number;
 /** JSON Schema used by providers that support constrained structured output. */
 jsonSchema?: Record<string, unknown>;
 /** Stable provider-facing name for a structured response schema. */
 schemaName?: string;
 /** Bounded retries for transient provider errors on structured tasks. */
 maxAttempts?: number;
 /** Exponential backoff base for structured retries, in milliseconds. */
 retryBaseMs?: number;
}
export interface GenerateResult { text: string; provider: Provider; model: string; inputTokens?: number; outputTokens?: number }
export interface Adapter { readonly capabilities: { text: boolean; structured: boolean; streaming: boolean; tools: boolean; vision: boolean; embeddings: boolean }; generate(request: GenerateRequest): Promise<GenerateResult> }
/**
 * Build a conservative JSON Schema for provider-constrained decoding.
 * Runtime Zod validation remains authoritative; provider-only schemas omit
 * validation keywords that are not needed to constrain JSON shape.
 */
export function toStructuredJsonSchema<T>(schema: ZodType<T>): Record<string, unknown> {
 const raw = z.toJSONSchema(schema, { target: 'draft-07' }) as Record<string, unknown>;
 const supportedKeys = new Set([
  'type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'anyOf', 'description',
 ]);
 const sanitize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sanitize);
  if (!value || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(source)) {
   if (!supportedKeys.has(key)) continue;
   if (key === 'properties' && child && typeof child === 'object' && !Array.isArray(child)) {
    const properties = Object.fromEntries(
     Object.entries(child as Record<string, unknown>).map(([name, property]) => [name, sanitize(property)]),
    );
    result.properties = properties;
    // Groq strict Structured Outputs requires every declared object key to be
    // required and forbids additional properties. Zod still supplies defaults
    // and performs the authoritative validation after the model response.
    result.required = Object.keys(properties);
    result.additionalProperties = false;
   } else if (key === 'required' || key === 'additionalProperties') {
    // These are set from the actual property map above, not copied from the
    // less restrictive validation schema.
    continue;
   } else {
    result[key] = sanitize(child);
   }
  }
  return result;
 };
 return sanitize(raw) as Record<string, unknown>;
}
const providerSchema=z.enum(['groq','openai','anthropic','google']);
export function isQwenModel(model:string):boolean { return /^Qwen\//i.test(model.trim()); }
function assertQwenEnabled(model:string,env:Record<string,string|undefined>):void {
 if(isQwenModel(model)&&env.AI_QWEN_ENABLED?.trim().toLowerCase()!=='true') {
  throw new Error('Qwen inference is disabled. Set AI_QWEN_ENABLED=true after DeepInfra billing is available.');
 }
}
const settingNames: Record<Provider,{key:string;model:string}> = {groq:{key:'GROQ_API_KEY',model:'GROQ_MODEL'},openai:{key:'OPENAI_API_KEY',model:'OPENAI_MODEL'},anthropic:{key:'ANTHROPIC_API_KEY',model:'ANTHROPIC_MODEL'},google:{key:'GOOGLE_API_KEY',model:'GOOGLE_MODEL'}};

export function resolveProviderApiKey(
 provider:Provider,
 baseUrl:string|undefined,
 env:Record<string,string|undefined>=process.env,
 taskKeyNames:string[]=[],
):string|undefined {
 for(const name of taskKeyNames){
  const taskKey=env[name]?.trim();
  if(taskKey)return taskKey;
 }
 const isDeepInfra=provider==='openai'&&!!baseUrl&&new URL(baseUrl).hostname.toLowerCase()==='api.deepinfra.com';
 if(isDeepInfra)return env.DEEPINFRA_API_KEY?.trim()||env.OPENAI_API_KEY?.trim();
 return env[settingNames[provider].key]?.trim();
}

export interface OpenAiCompatibleRequestOptions { extraBody?: Record<string, unknown>; timeoutMs: number; }
export function resolveOpenAiCompatibleRequestOptions(task: string, model: string, env: Record<string,string|undefined> = process.env): OpenAiCompatibleRequestOptions {
 const prefix = `AI_${task.toUpperCase()}`;
 const extraBody: Record<string,unknown> = {};
 if (/^Qwen\/Qwen4-35B-A3B$/i.test(model)) extraBody.reasoning_effort = task === 'career' ? 'high' : 'low';
 const raw = env[`${prefix}_EXTRA_BODY_JSON`]?.trim();
 if (raw) {
  if (raw.length > 2048) throw new Error(`${prefix}_EXTRA_BODY_JSON exceeds 2048 characters.`);
  let parsed:unknown; try { parsed=JSON.parse(raw); } catch { throw new Error(`${prefix}_EXTRA_BODY_JSON must be valid JSON.`); }
  if (!parsed || typeof parsed!=='object' || Array.isArray(parsed)) throw new Error(`${prefix}_EXTRA_BODY_JSON must be a JSON object.`);
  const reserved=new Set(['model','messages','max_tokens','max_completion_tokens','response_format','stream','tools']);
  for (const [key,value] of Object.entries(parsed as Record<string,unknown>)) {
   if (reserved.has(key)) throw new Error(`${prefix}_EXTRA_BODY_JSON cannot override protocol field ${key}.`);
   extraBody[key]=value;
  }
 }
 const rawTimeout=env[`${prefix}_TIMEOUT_MS`] ?? env.AI_REQUEST_TIMEOUT_MS;
 const timeoutMs=rawTimeout==null || rawTimeout.trim()==='' ? 90_000 : Number(rawTimeout);
 if (!Number.isInteger(timeoutMs) || timeoutMs<10_000 || timeoutMs>180_000) throw new Error('AI request timeout must be an integer between 10000 and 180000 milliseconds.');
 return {...(Object.keys(extraBody).length?{extraBody}:{}),timeoutMs};
}
export function resolveConfig(task:Task, env:Record<string,string|undefined>=process.env) {
 const prefix=`AI_${task.toUpperCase()}`;
 const defaultProvider=providerSchema.parse(env.AI_DEFAULT_PROVIDER || 'groq');
 const provider=providerSchema.parse(env[`${prefix}_PROVIDER`] || defaultProvider);
 // A default model belongs to the default provider; never silently send it to
 // a different provider selected by a task override.
 const model=(env[`${prefix}_MODEL`] || env[settingNames[provider].model] || (provider===defaultProvider?env.AI_DEFAULT_MODEL:undefined))?.trim();
 if(model) assertQwenEnabled(model,env);
 const baseUrl=provider==='openai' ? resolveOpenAiCompatibleBaseUrl(env[`${prefix}_BASE_URL`] || env.OPENAI_BASE_URL,{allowDefault:true}) : undefined;
 const key=resolveProviderApiKey(provider,baseUrl,env,[`${prefix}_API_KEY`]);
 if(!validAiModelName(model) || !key) throw new Error(`AI provider ${provider} is not configured with a valid key and model.`);
 const requestOptions=provider==='openai' ? resolveOpenAiCompatibleRequestOptions(task,model,env) : {};
 return {provider,model,key,...(baseUrl?{baseUrl}:{}),...requestOptions};
}
const caps={text:true,structured:true,streaming:false,tools:false,vision:false,embeddings:false} as const;
const MAX_PROVIDER_RESPONSE=2*1024*1024;
async function readProviderJson(response:Response):Promise<unknown> {
 const length=response.headers.get('content-length');if(length&&/^\d+$/.test(length)&&Number(length)>MAX_PROVIDER_RESPONSE)throw new Error('Provider response too large');
 if(!response.body)throw new Error('Provider response missing');const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_PROVIDER_RESPONSE){await reader.cancel();throw new Error('Provider response too large');}chunks.push(value);}}finally{reader.releaseLock();}
 const buffer=new Uint8Array(size);let offset=0;for(const chunk of chunks){buffer.set(chunk,offset);offset+=chunk.byteLength;}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buffer));
}
export class HttpAdapter implements Adapter {
 readonly capabilities=caps;
 constructor(private config:{provider:Provider;model:string;key:string;baseUrl?:string;extraBody?:Record<string,unknown>;timeoutMs?:number}, private transport:typeof fetch=fetch) {}
 async generate(request:GenerateRequest):Promise<GenerateResult> {
  const {provider,model,key}=this.config; let url:string; let headers:Record<string,string>={'content-type':'application/json'}; let body:unknown;
  if(provider==='anthropic') {url='https://api.anthropic.com/v1/messages'; headers={...headers,'x-api-key':key,'anthropic-version':'2023-06-01'}; body={model,max_tokens:request.maxTokens??2048,system:request.system,messages:[{role:'user',content:request.prompt}]};}
  else if(provider==='google') {url=`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`; headers={...headers,'x-goog-api-key':key}; body={systemInstruction:{parts:[{text:request.system}]},contents:[{role:'user',parts:[{text:request.prompt}]}],generationConfig:{maxOutputTokens:request.maxTokens??2048}};}
  else {
   url=provider==='groq'?'https://api.groq.com/openai/v1/chat/completions':`${resolveOpenAiCompatibleBaseUrl(this.config.baseUrl,{allowDefault:true})}/chat/completions`;
   headers={...headers,authorization:`Bearer ${key}`};
   const isGroqStrictModel=provider==='groq' && ['openai/gpt-oss-20b','openai/gpt-oss-120b'].includes(model);
   const structuredMode=(process.env.OPENAI_STRUCTURED_OUTPUT_MODE || 'json_schema').trim().toLowerCase();
   if(provider==='openai' && !['json_schema','json_object','none'].includes(structuredMode)) {
    throw new Error('OPENAI_STRUCTURED_OUTPUT_MODE must be json_schema, json_object or none.');
   }
   const responseFormat=request.jsonSchema
    ? isGroqStrictModel
      ? {type:'json_schema',json_schema:{name:request.schemaName || 'structured_response',strict:true,schema:request.jsonSchema}}
      : provider==='openai'
       ? structuredMode==='none' ? undefined
        : structuredMode==='json_object' ? {type:'json_object'}
        : {type:'json_schema',json_schema:{name:request.schemaName || 'structured_response',strict:true,schema:request.jsonSchema}}
       : {type:'json_object'}
    : undefined;
   body={
    model,
    messages:[{role:'system',content:request.system},{role:'user',content:request.prompt}],
    max_tokens:request.maxTokens??2048,
    ...(responseFormat?{response_format:responseFormat}:{}),
    ...(isGroqStrictModel?{reasoning_effort:'low'}:{}),
    ...(provider==='openai' ? this.config.extraBody ?? {} : {}),
   };
  }
  let response:Response;
  try {
   response=await this.transport(url,{method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(this.config.timeoutMs ?? 30_000),redirect:'error'});
  } catch {
   throw new Error(`AI provider ${provider} could not be reached or timed out.`);
  }
  if(!response.ok) {
   let detail='';
   try {
    const payload=await readProviderJson(response) as Record<string,unknown>;
    const error=payload.error && typeof payload.error==='object'
      ? payload.error as Record<string,unknown>
      : payload;
    const message=typeof error.message==='string'?error.message:'';
    const code=typeof error.code==='string'?error.code:'';
    const retryHeader=response.headers.get('retry-after');
    let retryAfterMs=0;
    if(retryHeader){
      const seconds=Number(retryHeader);
      retryAfterMs=Number.isFinite(seconds)
        ? Math.max(0,seconds*1000)
        : Math.max(0,Date.parse(retryHeader)-Date.now());
    }
    const retryDiagnostic=retryAfterMs>0?('retry-after-ms='+Math.round(retryAfterMs)):'';
    detail=[code,retryDiagnostic,message].filter(Boolean).join(': ')
      .replace(/gsk_[A-Za-z0-9_-]+/g,'[redacted]')
      .replace(/\\s+/g,' ')
      .slice(0,500);
   } catch {
    // Preserve the status code when the provider error body isn't valid JSON.
   }
   throw new Error('AI provider ' + provider + ' returned HTTP ' + response.status + (detail ? ': ' + detail : '') + '.');
  }
  let data:unknown;try{data=await readProviderJson(response);}catch{throw new Error(`AI provider ${provider} returned an invalid or oversized response.`);} let text:string|undefined; let inputTokens:number|undefined; let outputTokens:number|undefined;
  const tokens=z.number().int().nonnegative().max(100_000_000).optional();
  let finishReason:string|undefined;
  if(provider==='anthropic'){const parsed=z.object({stop_reason:z.string().nullable().optional(),content:z.array(z.object({type:z.string(),text:z.string().optional()})).optional(),usage:z.object({input_tokens:tokens,output_tokens:tokens}).optional()}).safeParse(data);if(!parsed.success)throw new Error(`AI provider ${provider} returned an invalid response.`);finishReason=parsed.data.stop_reason??undefined;text=parsed.data.content?.filter(p=>p.type==='text').map(p=>p.text||'').join('');inputTokens=parsed.data.usage?.input_tokens;outputTokens=parsed.data.usage?.output_tokens;}
  else if(provider==='google'){const parsed=z.object({candidates:z.array(z.object({finishReason:z.string().optional(),content:z.object({parts:z.array(z.object({text:z.string().optional(),thought:z.boolean().optional()})).optional()}).optional()})).optional(),usageMetadata:z.object({promptTokenCount:tokens,candidatesTokenCount:tokens}).optional()}).safeParse(data);if(!parsed.success)throw new Error(`AI provider ${provider} returned an invalid response.`);finishReason=parsed.data.candidates?.[0]?.finishReason;text=parsed.data.candidates?.[0]?.content?.parts?.filter(p=>p.thought!==true).map(p=>p.text||'').join('');inputTokens=parsed.data.usageMetadata?.promptTokenCount;outputTokens=parsed.data.usageMetadata?.candidatesTokenCount;}
  else {const parsed=z.object({choices:z.array(z.object({finish_reason:z.string().nullable().optional(),message:z.object({content:z.string().nullable().optional()}).optional()})).optional(),usage:z.object({prompt_tokens:tokens,completion_tokens:tokens}).nullable().optional()}).safeParse(data);if(!parsed.success)throw new Error(`AI provider ${provider} returned an invalid response.`);finishReason=parsed.data.choices?.[0]?.finish_reason??undefined;text=parsed.data.choices?.[0]?.message?.content??undefined;inputTokens=parsed.data.usage?.prompt_tokens;outputTokens=parsed.data.usage?.completion_tokens;}
  if(typeof text!=='string'||!text.trim()) throw new Error(`AI provider ${provider} returned no text.`);
  // A truncated, filtered, tool-use or unknown completion must not be saved as
  // a finished CV, cover letter or structured analysis. Do not echo its reason
  // or response body, which are provider-controlled and may contain user data.
  const complete=provider==='anthropic'?finishReason==='end_turn'||finishReason==='stop_sequence':provider==='google'?finishReason==='STOP':finishReason==='stop';
  if(!complete)throw new Error(`AI provider ${provider} did not return a complete response.`);
  return {text,provider,model,inputTokens,outputTokens};
 }
}
export function aiForTask(task:Task):{adapter:Adapter;provider:Provider;model:string} { const config=resolveConfig(task);return {adapter:new HttpAdapter(config),provider:config.provider,model:config.model}; }
export function aiForProvider(provider:Provider):{adapter:Adapter;provider:Provider;model:string} { const names=settingNames[provider]; const model=(process.env[names.model] || ((process.env.AI_DEFAULT_PROVIDER || 'groq')===provider ? process.env.AI_DEFAULT_MODEL : undefined))?.trim(); const baseUrl=provider==='openai'?resolveOpenAiCompatibleBaseUrl(process.env.OPENAI_BASE_URL,{allowDefault:true}):undefined; const key=resolveProviderApiKey(provider,baseUrl); if(!key||!validAiModelName(model))throw new Error(`AI provider ${provider} is not configured with a valid key and model.`); return {adapter:new HttpAdapter({provider,key,model,...(baseUrl?{baseUrl}:{})}),provider,model}; }
export async function generateStructured<T>(adapter:Adapter,request:GenerateRequest,schema:ZodType<T>):Promise<{value:T;usage:GenerateResult}> {
 const jsonSchema=toStructuredJsonSchema(schema);
 const {
  maxAttempts: requestedAttempts,
  retryBaseMs: requestedBackoff,
  ...providerRequest
 }=request;
 const maxAttempts=Math.min(Math.max(1,requestedAttempts ?? 3),3);
 const retryBaseMs=Math.min(Math.max(0,requestedBackoff ?? 1200),8000);
 const structuredRequest:GenerateRequest={
  ...providerRequest,
  jsonSchema,
  schemaName:providerRequest.schemaName || 'meridian_structured_response',
  system:`${providerRequest.system}\\nReturn only a valid JSON object that exactly follows the supplied schema. Do not include markdown or extra fields.`,
 };
 let usage:GenerateResult | null=null;
 for(let attempt=0;attempt<maxAttempts;attempt+=1){
  try{
   usage=await adapter.generate(structuredRequest);
   break;
  }catch(error){
   const message=error instanceof Error?error.message:'AI provider call failed.';
   const transient=/HTTP 429|HTTP 5\d\d|timed out|could not be reached|rate limit|overloaded|network|ECONN|ETIMEDOUT/i.test(message);
   if(!transient||attempt>=maxAttempts-1)throw error;
   const retryHeader=message.match(/retry-after-ms=(\d+)/i);
   const providerDelay=retryHeader?Number(retryHeader[1]):0;
   // Groq's token-per-minute limit can return 429 even below its request-per-
   // minute limit. Respect Retry-After; without it, back off for 15s minimum.
   const rateLimitDelay=/HTTP 429/i.test(message)?Math.max(providerDelay,15_000):providerDelay;
   const delay=Math.min(120_000,Math.max(retryBaseMs*2**attempt,rateLimitDelay));
   await new Promise(resolve=>setTimeout(resolve,delay));
  }
 }
 if(!usage)throw new Error('AI provider did not return a structured response.');
 let json:unknown;
 try{json=JSON.parse(usage.text);}catch{throw new Error('AI provider returned invalid JSON.');}
 const parsed=schema.safeParse(json);
 if(!parsed.success) throw new Error('AI provider returned an invalid structured response.');
 return {value:parsed.data,usage};
}
