import {describe,it,expect,vi} from 'vitest';
import {z} from 'zod';
vi.mock('server-only',()=>({}));
import {HttpAdapter,resolveConfig,generateStructured,isAiTaskDisabled} from '../src/lib/ai/service';
describe('AI gateway',()=>{
 it('recognizes explicit disabled task providers without treating them as provider names',()=>{
  const env={AI_DEFAULT_PROVIDER:'groq',AI_EXTRACTION_PROVIDER:'disabled'};
  expect(isAiTaskDisabled('extraction',env)).toBe(true);
  expect(isAiTaskDisabled('cv',env)).toBe(false);
  expect(()=>resolveConfig('extraction',env)).toThrow('AI task extraction is disabled');
  expect(isAiTaskDisabled('matching',{AI_DEFAULT_PROVIDER:'disabled'})).toBe(true);
  expect(isAiTaskDisabled('matching',{AI_DEFAULT_PROVIDER:'groq'})).toBe(false);
 });
 it('routes task overrides and fails closed on missing credentials',()=>{expect(resolveConfig('cv',{AI_DEFAULT_PROVIDER:'groq',AI_CV_PROVIDER:'openai',OPENAI_API_KEY:'test',OPENAI_MODEL:'m'})).toEqual({provider:'openai',model:'m',key:'test'});expect(()=>resolveConfig('cv',{})).toThrow('not configured');});
 it.each(['groq','openai','anthropic','google'] as const)('sends to %s and extracts response',async(provider)=>{const body=provider==='anthropic'?{stop_reason:'end_turn',content:[{type:'text',text:'hello'}],usage:{input_tokens:2,output_tokens:1}}:provider==='google'?{candidates:[{finishReason:'STOP',content:{parts:[{text:'hello'}]}}],usageMetadata:{promptTokenCount:2,candidatesTokenCount:1}}:{choices:[{finish_reason:'stop',message:{content:'hello'}}],usage:{prompt_tokens:2,completion_tokens:1}};const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));const result=await new HttpAdapter({provider,model:'test-model',key:'secret'},fetcher).generate({system:'test',prompt:'test'});expect(result).toMatchObject({text:'hello',provider,inputTokens:2,outputTokens:1});expect(fetcher).toHaveBeenCalledOnce();});
 it('does not use a default model belonging to another provider for an override',()=>{const env={AI_DEFAULT_PROVIDER:'groq',AI_DEFAULT_MODEL:'groq-model',AI_CV_PROVIDER:'openai',OPENAI_API_KEY:'test'};expect(()=>resolveConfig('cv',env)).toThrow('not configured');expect(resolveConfig('cv',{...env,OPENAI_MODEL:'openai-model'}).model).toBe('openai-model');expect(resolveConfig('matching',{GROQ_API_KEY:' key ',AI_DEFAULT_MODEL:' groq-model '}).model).toBe('groq-model');expect(()=>resolveConfig('cv',{GROQ_API_KEY:'  ',GROQ_MODEL:'model'})).toThrow('not configured');});
 it('validates model names against the observation database constraint before any call',()=>{for(const model of ['bad model','invalid?query','a'.repeat(161)])expect(()=>resolveConfig('cv',{GROQ_API_KEY:'key',GROQ_MODEL:model})).toThrow('not configured');expect(resolveConfig('cv',{GROQ_API_KEY:'key',GROQ_MODEL:'vendor/model:v1'}).model).toBe('vendor/model:v1');});
 it.each([
  ['groq',{choices:[{finish_reason:'length',message:{content:'partial private content'}}]}],
  ['openai',{choices:[{finish_reason:'content_filter',message:{content:'partial private content'}}]}],
  ['anthropic',{stop_reason:'max_tokens',content:[{type:'text',text:'partial private content'}]}],
  ['google',{candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'partial private content'}]}}]}],
  ['groq',{choices:[{message:{content:'partial private content'}}]}],
 ] as const)('rejects incomplete or unconfirmed %s output without leaking the content',async(provider,body)=>{const adapter=new HttpAdapter({provider,model:'model',key:'secret'},vi.fn().mockResolvedValue(new Response(JSON.stringify(body))));try{await adapter.generate({system:'',prompt:''});throw new Error('unexpected success');}catch(error){expect(String(error)).toContain('did not return a complete response');expect(String(error)).not.toContain('partial private content');}});
 it('omits Gemini thought parts instead of storing them as user-facing output',async()=>{const body={candidates:[{finishReason:'STOP',content:{parts:[{text:'internal thought',thought:true},{text:'Final answer'},{text:' continued',thought:false}]}}]};const adapter=new HttpAdapter({provider:'google',model:'model',key:'secret'},vi.fn().mockResolvedValue(new Response(JSON.stringify(body))));expect((await adapter.generate({system:'',prompt:''})).text).toBe('Final answer continued');});
 it('does not report a failed provider as successful',async()=>{const adapter=new HttpAdapter({provider:'groq',model:'x',key:'x'},vi.fn().mockResolvedValue(new Response('',{status:503})));await expect(adapter.generate({system:'',prompt:''})).rejects.toThrow('503');});
 it('includes a bounded sanitized provider error message for invalid requests',async()=>{
  const body={error:{message:'Unsupported schema keyword minLength. gsk_secret_must_not_leak'}};
  const adapter=new HttpAdapter({provider:'groq',model:'openai/gpt-oss-20b',key:'secret'},vi.fn().mockResolvedValue(new Response(JSON.stringify(body),{status:400})));
  try{await adapter.generate({system:'',prompt:'',jsonSchema:{type:'object'}});throw new Error('unexpected success');}
  catch(error){
   expect(String(error)).toContain('HTTP 400');
   expect(String(error)).toContain('Unsupported schema keyword minLength');
   expect(String(error)).not.toContain('gsk_secret_must_not_leak');
  }
 });
 it('sends strict JSON Schema to supported Groq GPT-OSS models',async()=>{
  const body={choices:[{finish_reason:'stop',message:{content:'{"score":7}'}}]};
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify(body)));
  const adapter=new HttpAdapter({provider:'groq',model:'openai/gpt-oss-20b',key:'secret'},fetcher);
  await adapter.generate({system:'Extract data',prompt:'source',jsonSchema:{type:'object',properties:{score:{type:'number'}},required:['score'],additionalProperties:false},schemaName:'test_score'});
  const request=JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(request.response_format).toEqual({type:'json_schema',json_schema:{name:'test_score',strict:true,schema:{type:'object',properties:{score:{type:'number'}},required:['score'],additionalProperties:false}}});
  expect(request.reasoning_effort).toBe('low');
 });
 it('marks defaulted nested Zod keys required for Groq strict schemas',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({
   choices:[{finish_reason:'stop',message:{content:'{"summary":"","nested":{"inner":""}}'}}],
  })));
  const adapter=new HttpAdapter({provider:'groq',model:'openai/gpt-oss-20b',key:'secret'},fetcher);
  const schema=z.object({
   summary:z.string().default(''),
   nested:z.object({inner:z.string().default('')}).default({inner:''}),
  });
  await generateStructured(adapter,{system:'Return structured data',prompt:'source'},schema);
  const request=JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  const outputSchema=request.response_format.json_schema.schema;
  expect(outputSchema.required).toEqual(['summary','nested']);
  expect(outputSchema.additionalProperties).toBe(false);
  expect(outputSchema.properties.nested.required).toEqual(['inner']);
  expect(outputSchema.properties.nested.additionalProperties).toBe(false);
 });
 it('uses JSON object mode for Groq models without strict schema support',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"score":7}'}}]})));
  const adapter=new HttpAdapter({provider:'groq',model:'llama-3.3-70b-versatile',key:'secret'},fetcher);
  await adapter.generate({system:'Return JSON',prompt:'source',jsonSchema:{type:'object',properties:{score:{type:'number'}},required:['score'],additionalProperties:false}});
  const request=JSON.parse(String(fetcher.mock.calls[0][1]?.body));
  expect(request.response_format).toEqual({type:'json_object'});
 });
 it('passes a Zod-derived JSON schema into the provider for structured generation',async()=>{
  const adapter={capabilities:{text:true,structured:true,streaming:false,tools:false,vision:false,embeddings:false},generate:vi.fn().mockResolvedValue({text:'{"score":7}',provider:'groq',model:'openai/gpt-oss-20b'})};
  const result=await generateStructured(adapter,{system:'',prompt:''},z.object({score:z.number()}));
  expect(result.value).toEqual({score:7});
  expect(adapter.generate).toHaveBeenCalledWith(expect.objectContaining({
   schemaName:'meridian_structured_response',
   jsonSchema:expect.objectContaining({type:'object',properties:{score:{type:'number'}},required:['score'],additionalProperties:false}),
  }));
 });
 it('honours Groq Retry-After for shared structured evaluation',async()=>{
  vi.useFakeTimers();
  try {
   const adapter={capabilities:{text:true,structured:true,streaming:false,tools:false,vision:false,embeddings:false},generate:vi.fn()
    .mockRejectedValueOnce(new Error('AI provider groq returned HTTP 429: retry-after-ms=18000'))
    .mockResolvedValueOnce({text:'{"score":7}',provider:'groq',model:'openai/gpt-oss-20b'})};
   const pending=generateStructured(adapter,{system:'',prompt:'',retryBaseMs:1200},z.object({score:z.number()}));
   await vi.advanceTimersByTimeAsync(17_999);
   expect(adapter.generate).toHaveBeenCalledTimes(1);
   await vi.advanceTimersByTimeAsync(1);
   const result=await pending;
   expect(result.value).toEqual({score:7});
   expect(adapter.generate).toHaveBeenCalledTimes(2);
  } finally {
   vi.useRealTimers();
  }
 });
 it('validates structured output',async()=>{const adapter={capabilities:{text:true,structured:true,streaming:false,tools:false,vision:false,embeddings:false},generate:vi.fn().mockResolvedValue({text:'{"score":"bad"}',provider:'groq',model:'x'})};await expect(generateStructured(adapter,{system:'',prompt:''},z.object({score:z.number()}))).rejects.toThrow('invalid structured response');});
});

describe('AI transport safety',()=>{
 it('rejects redirects so provider credentials cannot be forwarded to another host',async()=>{const f=vi.fn().mockRejectedValue(new Error('redirect'));const adapter=new HttpAdapter({provider:'anthropic',model:'model',key:'secret'},f);await expect(adapter.generate({system:'',prompt:''})).rejects.toThrow('could not be reached');expect(f.mock.calls[0][1]).toMatchObject({redirect:'error'});});
 it('rejects oversized responses while streaming and cancels the body',async()=>{let cancelled=false;const stream=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(2*1024*1024));controller.enqueue(new Uint8Array(1));},cancel(){cancelled=true;}});const adapter=new HttpAdapter({provider:'groq',model:'model',key:'secret'},vi.fn().mockResolvedValue(new Response(stream)));await expect(adapter.generate({system:'',prompt:''})).rejects.toThrow('invalid or oversized');expect(cancelled).toBe(true);});
 it('does not expose provider body or credentials in malformed response errors',async()=>{const adapter=new HttpAdapter({provider:'groq',model:'model',key:'secret'},vi.fn().mockResolvedValue(new Response('{"choices":"private content"}')));await expect(adapter.generate({system:'',prompt:''})).rejects.toThrow('invalid response');try{await adapter.generate({system:'',prompt:''});}catch(error){expect(String(error)).not.toContain('private content');expect(String(error)).not.toContain('secret');}});
});
