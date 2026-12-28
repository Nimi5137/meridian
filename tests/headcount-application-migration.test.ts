import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const migration = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261228210300_headcount_application_agent_foundation.sql'),
  'utf8',
);

describe('Headcount application foundation migration', () => {
  it('adds URL constraints directly without a malformed conditional DO block', () => {
    expect(migration).toMatch(/ADD CONSTRAINT jobs_posting_url_https_check/i);
    expect(migration).toMatch(/ADD CONSTRAINT jobs_application_url_https_check/i);
    expect(migration).not.toMatch(/DO \$\s*BEGIN/i);
  });

  it('adds dedicated posting and application URLs with HTTPS validation', () => {
    expect(migration).toMatch(/add column if not exists posting_url text/i);
    expect(migration).toMatch(/add column if not exists application_url text/i);
    expect(migration).toMatch(/jobs_posting_url_https_check/i);
    expect(migration).toMatch(/jobs_application_url_https_check/i);
  });

  it('keeps browser pairing records bound to an application and owner', () => {
    expect(migration).toMatch(/foreign key \(application_id, user_id\)\s+references public\.applications\(id, user_id\)/i);
    expect(migration).toMatch(/alter table public\.application_agent_pairings enable row level security/i);
    expect(migration).toMatch(/revoke all on public\.application_agent_pairings from public, anon, authenticated/i);
  });

  it('keeps the pairing-consumption RPC server-only', () => {
    expect(migration).toMatch(/security definer/i);
    expect(migration).toMatch(/revoke all on function public\.consume_application_agent_pairing\(text\) from public, anon, authenticated/i);
    expect(migration).toMatch(/grant execute on function public\.consume_application_agent_pairing\(text\) to service_role/i);
  });
});
