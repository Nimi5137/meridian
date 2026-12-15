import {describe,it,expect,vi} from 'vitest';
import type {SupabaseClient} from '@supabase/supabase-js';
vi.mock('server-only',()=>({}));
import {trackedAdapter,trackedAiOperation} from '../src/lib/ai/usage';
import {generateStructured} from '../src/lib/ai/service';
import {z} from 'zod';
const caps={text:true,structured:true,streaming:false,tools:false,vision:false,embeddings:false};
function setup(generate=vi.fn().mockResolvedValue({text:'{"ok":true}',provider:'groq',model:'test-model',inputTokens:42,outputTokens:3})){const rpc=vi.fn().mockResolvedValueOnce({data:'usage-id',error:null}).mockResolvedValue({data:true,error:null});return {rpc,db:{rpc} as unknown as SupabaseClient,config:{adapter:{capabilities:caps,generate},provider:'groq' as const,model:'test-model'}};}
describe('AI usage observation',()=>{
 it('reserves once and records a successful provider response',async()=>{const {db,rpc,config}=setup();const adapter=await trackedAdapter(db,'matching',config);const result=await adapter.generate({system:'',prompt:'sensitive content'});expect(result.text).toContain('ok');expect(rpc).toHaveBeenNthCalledWith(1,'begin_ai_usage',{p_task:'matching',p_provider:'groq',p_model:'test-model'});expect(rpc).toHaveBeenNthCalledWith(2,'finish_ai_usage',{p_id:'usage-id',p_success:true,p_input:42,p_output:3});expect(JSON.stringify(rpc.mock.calls)).not.toContain('sensitive content');await expect(adapter.generate({system:'',prompt:''})).rejects.toThrow('already used');expect(config.adapter.generate).toHaveBeenCalledOnce();});
 it('records a provider failure without error details or token counts',async()=>{const {db,rpc,config}=setup(vi.fn().mockRejectedValue(new Error('sensitive error')));const adapter=await trackedAdapter(db,'cv',config);await expect(adapter.generate({system:'',prompt:''})).rejects.toThrow('sensitive error');expect(rpc).toHaveBeenLastCalledWith('finish_ai_usage',{p_id:'usage-id',p_success:false,p_input:null,p_output:null});expect(JSON.stringify(rpc.mock.calls)).not.toContain('sensitive error');});
 it('fails closed before calling the provider if usage reservation fails',async()=>{const {db,rpc,config}=setup();rpc.mockReset().mockResolvedValue({data:null,error:null});await expect(trackedAdapter(db,'cv',config)).rejects.toThrow('limit');expect(config.adapter.generate).not.toHaveBeenCalled();});
 it('records a provider response even when subsequent schema validation fails',async()=>{const {db,rpc,config}=setup();const adapter=await trackedAdapter(db,'matching',config);await expect(generateStructured(adapter,{system:'',prompt:''},z.object({ok:z.string()}))).rejects.toThrow('invalid structured response');expect(rpc).toHaveBeenLastCalledWith('finish_ai_usage',expect.objectContaining({p_success:true}));});
 it('withholds the provider result if completion recording is unavailable',async()=>{const {db,rpc,config}=setup();rpc.mockReset().mockResolvedValueOnce({data:'usage-id',error:null}).mockResolvedValueOnce({data:null,error:{message:'offline'}});const adapter=await trackedAdapter(db,'cv',config);await expect(adapter.generate({system:'',prompt:''})).rejects.toThrow('provider output has been withheld');});
 it('does not persist malformed provider token counts',async()=>{const {db,rpc,config}=setup(vi.fn().mockResolvedValue({text:'ok',provider:'groq',model:'test-model',inputTokens:-1,outputTokens:'4'}));const adapter=await trackedAdapter(db,'cv',config);await adapter.generate({system:'',prompt:''});expect(rpc).toHaveBeenLastCalledWith('finish_ai_usage',expect.objectContaining({p_input:null,p_output:null}));});

 it('requires an active non-zero model price before reserving retrieval usage',async()=>{
  const rpc=vi.fn();
  const query={select:()=>query,eq:()=>query,maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
  const db={rpc,from:vi.fn().mockReturnValue(query)} as unknown as SupabaseClient;
  const operation=vi.fn();
  await expect(trackedAiOperation(db,'matching',{provider:'openai',model:'Qwen/Qwen3-Embedding-4B'},operation))
   .rejects.toThrow('pricing is not configured');
  expect(rpc).not.toHaveBeenCalled();
  expect(operation).not.toHaveBeenCalled();
 });
 it('records metered retrieval usage after the operation and withholds output if finalisation fails',async()=>{
  const rpc=vi.fn()
   .mockResolvedValueOnce({data:'usage-id',error:null})
   .mockResolvedValueOnce({data:true,error:null});
  const query={select:()=>query,eq:()=>query,maybeSingle:vi.fn().mockResolvedValue({
   data:{input_usd_per_million:0.2,output_usd_per_million:0},error:null,
  })};
  const db={rpc,from:vi.fn().mockReturnValue(query)} as unknown as SupabaseClient;
  const operation=vi.fn().mockResolvedValue({value:[[1,0]],inputTokens:12,outputTokens:0});
  const value=await trackedAiOperation(db,'matching',{provider:'openai',model:'Qwen/Qwen3-Embedding-4B'},operation);
  expect(value).toEqual([[1,0]]);
  expect(rpc).toHaveBeenNthCalledWith(1,'begin_ai_usage',{
   p_task:'matching',p_provider:'openai',p_model:'Qwen/Qwen3-Embedding-4B',
  });
  expect(rpc).toHaveBeenNthCalledWith(2,'finish_ai_usage',{
   p_id:'usage-id',p_success:true,p_input:12,p_output:0,
  });
 });
});
