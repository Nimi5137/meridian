-- Seed the initial DeepInfra Qwen models used by Meridian's open-model stack.
-- Provider "openai" denotes the OpenAI-compatible transport, not the model publisher.
-- Standard rates checked against DeepInfra's public catalogue on 2026-12-15.
-- Insert-only: operator-managed prices are never overwritten on replay.
insert into public.ai_model_configs (
 provider,model,display_name,input_usd_per_million,output_usd_per_million,tier,is_fallback,is_active
) values
 ('openai','Qwen/Qwen4-35B-A3B','Qwen4 35B A3B via DeepInfra',0.060000,0.360000,'high',false,true),
 ('openai','Qwen/Qwen3-Embedding-4B','Qwen3 Embedding 4B via DeepInfra',0.020000,0.000000,'budget',false,true),
 ('openai','Qwen/Qwen3-Reranker-4B','Qwen3 Reranker 4B via DeepInfra',0.025000,0.000000,'budget',false,true)
on conflict (provider,model) do nothing;
