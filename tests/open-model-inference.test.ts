import {describe,it,expect,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {resolveOpenAiCompatibleBaseUrl} from '../src/lib/ai/openai-compatible';
import {resolveOpenAiCompatibleRequestOptions,resolveConfig} from '../src/lib/ai/service';
import {providerChain} from '../src/lib/ai/failover';
import {resolveRetrievalModelConfig} from '../src/lib/ai/retrieval';

describe('OpenAI-compatible URL normalisation',()=>{
 it('preserves DeepInfra /v1/openai without adding another /v1',()=>expect(resolveOpenAiCompatibleBaseUrl('https://api.deepinfra.com/v1/openai')).toBe('https://api.deepinfra.com/v1/openai'));
 it('adds /v1 to a host-only URL',()=>expect(resolveOpenAiCompatibleBaseUrl('https://inference.example')).toBe('https://inference.example/v1'));
});
describe('Qwen4 request controls',()=>{
 it('uses high reasoning for Career Agent and low for extraction',()=>{
  expect(resolveOpenAiCompatibleRequestOptions('career','Qwen/Qwen4-35B-A3B').extraBody).toEqual({reasoning_effort:'high'});
  expect(resolveOpenAiCompatibleRequestOptions('extraction','Qwen/Qwen4-35B-A3B').extraBody).toEqual({reasoning_effort:'low'});
 });
 it('rejects protocol overrides in optional JSON body',()=>expect(()=>resolveOpenAiCompatibleRequestOptions('career','Qwen/Qwen4-35B-A3B',{AI_CAREER_EXTRA_BODY_JSON:'{"model":"bad"}'})).toThrow(/cannot override protocol field model/));
 it('enforces bounded timeouts',()=>{
  expect(resolveOpenAiCompatibleRequestOptions('career','Qwen/Qwen4-35B-A3B',{AI_CAREER_TIMEOUT_MS:'120000'}).timeoutMs).toBe(120000);
  expect(()=>resolveOpenAiCompatibleRequestOptions('career','Qwen/Qwen4-35B-A3B',{AI_CAREER_TIMEOUT_MS:'999999'})).toThrow(/between 10000 and 180000/);
 });
});
describe('Qwen opt-in guard',()=>{
 it('blocks Qwen text inference by default even when the key is present',()=>{
  expect(()=>resolveConfig('career',{AI_DEFAULT_PROVIDER:'groq',AI_CAREER_PROVIDER:'openai',AI_CAREER_MODEL:'Qwen/Qwen4-35B-A3B',AI_CAREER_BASE_URL:'https://api.deepinfra.com/v1/openai',DEEPINFRA_API_KEY:'dedicated-secret'})).toThrow(/Qwen inference is disabled/);
 });
});
describe('Dedicated DeepInfra credentials',()=>{
 it('uses DEEPINFRA_API_KEY for DeepInfra text routes, never requiring OPENAI_API_KEY',()=>{
  const config=resolveConfig('career',{AI_DEFAULT_PROVIDER:'groq',AI_CAREER_PROVIDER:'openai',AI_CAREER_MODEL:'Qwen/Qwen4-35B-A3B',AI_CAREER_BASE_URL:'https://api.deepinfra.com/v1/openai',DEEPINFRA_API_KEY:'dedicated-secret',AI_QWEN_ENABLED:'true'});
  expect(config.key).toBe('dedicated-secret');
  expect(()=>resolveConfig('career',{AI_DEFAULT_PROVIDER:'groq',AI_CAREER_PROVIDER:'openai',AI_CAREER_MODEL:'Qwen/Qwen4-35B-A3B',AI_CAREER_BASE_URL:'https://api.deepinfra.com/v1/openai',AI_QWEN_ENABLED:'true'})).toThrow(/not configured with a valid key/);
 });
});
describe('Task-scoped provider failover',()=>{
 it('skips Qwen and keeps Groq available when Qwen is disabled',()=>{
  const env={AI_DEFAULT_PROVIDER:'groq',AI_DEFAULT_MODEL:'openai/gpt-oss-20b',GROQ_API_KEY:'test-groq',GROQ_MODEL:'openai/gpt-oss-20b',DEEPINFRA_API_KEY:'test-deepinfra',AI_CAREER_HIGH_PROVIDER:'openai',AI_CAREER_HIGH_MODEL:'Qwen/Qwen4-35B-A3B',AI_CAREER_HIGH_BASE_URL:'https://api.deepinfra.com/v1/openai',AI_CAREER_MID_PROVIDER:'groq',AI_QWEN_ENABLED:'false'};
  expect(providerChain('career',env).map(x=>[x.provider,x.model])).toEqual([['groq','openai/gpt-oss-20b']]);
 });
 it('routes Career Agent to Qwen then Groq without changing other tasks',()=>{
  const env={AI_DEFAULT_PROVIDER:'groq',AI_DEFAULT_MODEL:'openai/gpt-oss-20b',GROQ_API_KEY:'test-groq',GROQ_MODEL:'openai/gpt-oss-20b',DEEPINFRA_API_KEY:'test-deepinfra',AI_CAREER_HIGH_PROVIDER:'openai',AI_CAREER_HIGH_MODEL:'Qwen/Qwen4-35B-A3B',AI_CAREER_HIGH_BASE_URL:'https://api.deepinfra.com/v1/openai',AI_CAREER_MID_PROVIDER:'groq',AI_QWEN_ENABLED:'true'};
  expect(providerChain('career',env).map(x=>[x.provider,x.model])).toEqual([['openai','Qwen/Qwen4-35B-A3B'],['groq','openai/gpt-oss-20b']]);
  expect(providerChain('extraction',env).map(x=>x.provider)).toEqual(['groq']);
 });
});
describe('DeepInfra reranker config',()=>{
 it('accepts the dedicated scores API endpoint',()=>{
  const config=resolveRetrievalModelConfig('reranker',{AI_QWEN_ENABLED:'true',AI_RERANKER_MODEL:'Qwen/Qwen3-Reranker-4B',AI_RERANKER_API_KEY:'test',AI_RERANKER_ENDPOINT_URL:'https://api.deepinfra.com/v1/inference/Qwen/Qwen3-Reranker-4B'});
  expect(config.endpointUrl).toBe('https://api.deepinfra.com/v1/inference/Qwen/Qwen3-Reranker-4B');
 });
 it('rejects non-HTTPS endpoint overrides',()=>expect(()=>resolveRetrievalModelConfig('reranker',{AI_QWEN_ENABLED:'true',AI_RERANKER_MODEL:'Qwen/Qwen3-Reranker-4B',AI_RERANKER_API_KEY:'test',AI_RERANKER_ENDPOINT_URL:'http://evil.example/rerank'})).toThrow(/must be HTTPS/));
});
