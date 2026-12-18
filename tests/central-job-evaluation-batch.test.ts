import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('central job evaluation batch selection', () => {
  const migration = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261218120000_central_job_evaluation_batches.sql'),
    'utf8',
  );
  const worker = readFileSync(
    join(process.cwd(), 'scripts/ingestion-worker.ts'),
    'utf8',
  );
  const central = readFileSync(
    join(process.cwd(), 'src/lib/jobs/central-job-intelligence.ts'),
    'utf8',
  );

  it('exposes one bounded service-role-only RPC over the active inventory', () => {
    expect(migration.split('create or replace function public.get_central_job_evaluation_batch').length - 1).toBe(1);
    expect(migration).toMatch(/where j\.active = true/i);
    expect(migration).toContain('p_excluded_sources text[] default array[]::text[]');
    expect(migration).toContain("coalesce(j.source, '') = any(");
    expect(migration).toMatch(/limit least\(greatest\(coalesce\(p_limit, 15\), 1\), 50\)/i);
    expect(migration).toMatch(/security invoker/i);
    expect(migration).toMatch(/revoke all on function public\.get_central_job_evaluation_batch[\s\S]*?from public, anon, authenticated/i);
    expect(migration).toMatch(/grant execute on function public\.get_central_job_evaluation_batch[\s\S]*?to service_role/i);
  });

  it('keys attempts to the normalized current description hash', () => {
    expect(migration).toContain("'<[^>]*>'");
    expect(migration).toContain("'sha256'");
    expect(migration).toContain('as current_content_hash');
    expect(migration).toContain('e.content_hash = j.current_content_hash');
    expect(central).toContain('contentHash(cleanDescription)');
  });

  it('skips valid current central results but retries failed attempts after the claim cooldown', () => {
    expect(migration).toMatch(/quality_ok = true[\s\S]*?degraded = false[\s\S]*?payload->'central_intelligence'[\s\S]*?as has_current_central_result/i);
    expect(migration).toMatch(/where not candidates\.has_current_central_result/i);
    expect(migration).toMatch(/candidates\.last_attempt_at <=[\s\S]*?interval '2 minutes'/i);
    expect(migration).toMatch(/candidates\.attempt_id is null[\s\S]*?or candidates\.last_attempt_at/i);
  });

  it('prioritizes never-attempted work, then the oldest retryable attempt', () => {
    expect(migration).toMatch(/order by[\s\S]*?\(candidates\.attempt_id is not null\) asc[\s\S]*?candidates\.last_attempt_at asc nulls first/i);
    expect(migration).not.toMatch(/offset\s+\(/i);
  });

  it('passes the current AI source restrictions and no longer truncates evaluation at 500 jobs', () => {
    expect(worker).toContain("db.rpc('get_central_job_evaluation_batch'");
    expect(worker).toContain('p_limit: batchLimit');
    expect(worker).toContain('p_cutoff: cutoff');
    expect(worker).toContain('p_excluded_sources: Array.from(AI_ENRICHMENT_BLOCKED_SOURCES)');
    expect(worker).not.toContain('.limit(500)');
    expect(worker).not.toContain('readCentralJobIntelligence');
    expect(worker).not.toContain('latestAttempt');
  });

  it('keeps processing sequential and rate-limited between provider requests', () => {
    expect(worker).toContain('const delayBetweenCallsMs = 40_000');
    expect(worker).toContain('for (let index = 0; index < pendingJobs.length; index += 1)');
    expect(worker).toContain('ensureCentralJobIntelligence(db, {');
  });
});
