import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('atomic AI spend reservation migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261215220000_atomic_ai_spend_reservations.sql'),
    'utf8',
  );

  it('keeps spend policy server-managed and token reservations bounded', () => {
    expect(sql).toMatch(/create table if not exists public\.ai_spend_policy/i);
    expect(sql).toMatch(/monthly_cap_usd numeric\(12,6\) not null default 15/i);
    expect(sql).toMatch(/max_input_tokens_per_request integer not null default 100000/i);
    expect(sql).toMatch(/max_output_tokens_per_request integer not null default 8192/i);
    expect(sql).toMatch(/alter table public\.ai_spend_policy enable row level security/i);
    expect(sql).toMatch(/revoke all on public\.ai_spend_policy from public, anon, authenticated/i);
    expect(sql).not.toMatch(/grant .* on public\.ai_spend_policy to authenticated/i);
  });

  it('serializes each user reservation and counts in-flight cost against the monthly cap', () => {
    expect(sql).toMatch(/pg_advisory_xact_lock[\s\S]*?p_user_id::text/i);
    expect(sql).toMatch(/from public\\.active_ai_models[\\s\\S]*?where provider=p_provider and model=p_model/i);
    expect(sql).toMatch(/select count\\(\\*\\) into requests_last_hour[\\s\\S]*?created_at >= clock_timestamp\\(\\) - interval '1 hour'/i);
    expect(sql).toMatch(/outcome in \('pending','provider_failed'\)[\s\S]*?reservation_expires_at > clock_timestamp\(\)[\s\S]*?reserved_cost_usd/i);
    expect(sql).toMatch(/if used \+ reservation > policy_row\.monthly_cap_usd then[\s\S]*?return null/i);
    expect(sql).toMatch(/reservation_expires_at = null/i);
  });

  it('allows only service-role callers to supply token estimates for reservations', () => {
    expect(sql).toMatch(/create or replace function public\.reserve_ai_usage[\s\S]*?if auth\.role\(\) is distinct from 'service_role'/i);
    expect(sql).toMatch(/revoke all on function public\.reserve_ai_usage[\s\S]*?from public, anon, authenticated/i);
    expect(sql).toMatch(/grant execute on function public\.reserve_ai_usage[\s\S]*?to service_role/i);
    expect(sql).toMatch(/create or replace function public\.finish_ai_usage_for_user[\s\S]*?if auth\.role\(\) is distinct from 'service_role'/i);
  });

  it('does not trust token counts supplied to the legacy authenticated completion RPC', () => {
    expect(sql).toMatch(/create or replace function public\.finish_ai_usage\([\s\S]*?if p_success then[\s\S]*?policy_row\.max_input_tokens_per_request[\s\S]*?policy_row\.max_output_tokens_per_request/i);
    expect(sql).toMatch(/return public\._finish_ai_usage_for_user\(uid,p_id,true,[\s\S]*?policy_row\.max_input_tokens_per_request[\s\S]*?policy_row\.max_output_tokens_per_request/i);
  });

  it('retains failed-attempt reservations until expiry and includes them in quota reads', () => {
    expect(sql).toMatch(/set outcome='provider_failed'[\s\S]*?estimated_cost_usd=0[\s\S]*?finished_at=clock_timestamp\(\)/i);
    expect(sql).toMatch(/when outcome in \('pending','provider_failed'\)[\s\S]*?reservation_expires_at > clock_timestamp\(\) then reserved_cost_usd/i);
    expect(sql).toMatch(/create or replace function public\.user_ai_quota_status/i);
  });
});

describe('AI provider request bounds', () => {
  const source = readFileSync(join(process.cwd(), 'src/lib/ai/usage.ts'), 'utf8');

  it('bounds input and output before invoking the provider', () => {
    expect(source).toMatch(/MAX_INPUT_CHARACTERS = 100_000/);
    expect(source).toMatch(/MAX_OUTPUT_TOKENS = 8_192/);
    expect(source).toMatch(/Math\.min\(requestedOutput, MAX_OUTPUT_TOKENS\)/);
    expect(source).toMatch(/p_input_tokens_estimate: inputTokensEstimate/);
    expect(source).toMatch(/p_output_tokens_max: outputTokensMax/);
  });

  it('uses the service-role admin client and does not send prompt text to accounting RPCs', () => {
    expect(source).toMatch(/adminClient\(\)/);
    expect(source).toMatch(/reserve_ai_usage/);
    expect(source).not.toMatch(/p_prompt|p_system|p_input_text|p_prompt_text/);
  });
});
