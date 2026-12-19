-- Explicit, non-zero token pricing for the Groq model configured in staging.
-- Prices are USD per 1,000,000 tokens, based on Groq's published GPT-OSS 20B pricing.
insert into public.ai_model_configs (
  provider,
  model,
  display_name,
  input_usd_per_million,
  output_usd_per_million,
  tier,
  is_fallback,
  is_active,
  updated_at
)
values (
  'groq',
  'openai/gpt-oss-20b',
  'GPT-OSS 20B (Groq)',
  0.17,
  0.36,
  'budget',
  false,
  true,
  now()
)
on conflict (provider, model) do update
set
  display_name = excluded.display_name,
  input_usd_per_million = excluded.input_usd_per_million,
  output_usd_per_million = excluded.output_usd_per_million,
  tier = excluded.tier,
  is_fallback = false,
  is_active = true,
  updated_at = now();
