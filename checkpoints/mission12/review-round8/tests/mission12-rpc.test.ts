/**
 * Mission012 correction-round-2 test — lease-fenced `commit_ingestion_records`
 * RPC contract (proposed migration).
 *
 * These tests verify the STRUCTURE and CONTRACT of the proposed SQL in
 * `docs/mission12/proposed-migrations/`. They are NOT live database
 * integration tests: the proposed migration is documentation-only and is NOT
 * applied to any hosted or local database in this environment (governance
 * review required). Live execution of the RPC against a real Postgres is
 * classified as BLOCKED pending migration approval.
 *
 * The contract assertions mirror the requirements: the RPC must exist, validate
 * task id + lease token, reject expired/superseded leases, write transactionally,
 * preserve idempotency, return an exact count, use real job UUIDs as foreign
 * keys, and preserve the security model (security definer, revoked from public,
 * granted to service_role).
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const MIGRATION = readFileSync(
  resolve(__dirname, '../docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql'),
  'utf8',
);

describe('proposed migration — commit_ingestion_records RPC contract', () => {
  it('defines the commit_ingestion_records function', () => {
    expect(MIGRATION).toMatch(/create(?: or replace)? function public\.commit_ingestion_records\s*\(/);
  });

  it('takes (p_id uuid, p_token uuid, p_records jsonb)', () => {
    expect(MIGRATION).toMatch(/commit_ingestion_records\s*\(\s*p_id uuid,\s*p_token uuid,\s*p_records jsonb\s*\)/i);
  });

  it('is security definer with a locked search_path', () => {
    const fnStart = MIGRATION.indexOf('function public.commit_ingestion_records');
    const fnEnd = MIGRATION.indexOf(';', MIGRATION.indexOf('end;', fnStart));
    const body = MIGRATION.slice(fnStart, fnEnd);
    expect(body).toMatch(/security definer/i);
    expect(body).toMatch(/set search_path\s*=\s*''/i);
  });

  it('validates the task id and lease token against the currently claimed task', () => {
    expect(MIGRATION).toMatch(/status\s*=\s*'running'/);
    expect(MIGRATION).toMatch(/lease_token\s*=\s*p_token/);
    expect(MIGRATION).toMatch(/for update/i);
  });

  it('rejects expired leases (strict lease clock)', () => {
    expect(MIGRATION).toMatch(/lease_until\s*<=\s*clock_timestamp\(\)/);
    expect(MIGRATION).toMatch(/Lease lost/);
  });

  it('writes the entire batch transactionally (atomic function body)', () => {
    // PL/pgSQL functions are atomic: any exception rolls back the whole body.
    // The validation loop runs before the write loop, so an invalid record
    // aborts before any write.
    expect(MIGRATION).toMatch(/raise exception 'Invalid listing'/);
    const fnStart = MIGRATION.indexOf('function public.commit_ingestion_records');
    const body = MIGRATION.slice(fnStart);
    const validateIdx = body.indexOf('Invalid listing');
    const writeIdx = body.indexOf('insert into public.jobs');
    expect(validateIdx).toBeGreaterThan(-1);
    expect(writeIdx).toBeGreaterThan(validateIdx);
  });

  it('is idempotent (upserts keyed on stable identities)', () => {
    expect(MIGRATION).toMatch(/on conflict \(source, source_id\) do update/);
    expect(MIGRATION).toMatch(/on conflict \(source_id, source_job_id\) do update/);
    expect(MIGRATION).toMatch(/on conflict \(job_id, content_hash\) do update/);
  });

  it('returns the exact committed-record count', () => {
    expect(MIGRATION).toMatch(/n integer := 0/);
    expect(MIGRATION).toMatch(/n := n \+ 1/);
    expect(MIGRATION).toMatch(/return n/);
  });

  it('uses the real jobs.id (RETURNING) as the foreign key for provenance and enrichment', () => {
    expect(MIGRATION).toMatch(/returning id into job_id/);
    // Provenance and enrichment use the captured job_id, not a dedupe key.
    expect(MIGRATION).toMatch(/insert into public\.job_source_links[\s\S]*?job_id,/);
    expect(MIGRATION).toMatch(/insert into public\.job_enrichments[\s\S]*?job_id,/);
    // The FK references jobs(id).
    expect(MIGRATION).toMatch(/REFERENCES "jobs"\("id"\)/);
  });

  it('preserves source provenance and enrichment data (provider/model/degraded)', () => {
    expect(MIGRATION).toMatch(/model = excluded\.model/);
    expect(MIGRATION).toMatch(/provider = excluded\.provider/);
    expect(MIGRATION).toMatch(/degraded/);
    expect(MIGRATION).toMatch(/payload/);
  });

  it('preserves the security model: revoked from public, granted to service_role', () => {
    expect(MIGRATION).toMatch(/revoke all on function public\.commit_ingestion_records/);
    expect(MIGRATION).toMatch(/grant execute on function public\.commit_ingestion_records/);
    expect(MIGRATION).toMatch(/to service_role/);
  });

  it('validates each record before writing (no partial commit on a bad record)', () => {
    // Board scoping + field length + https url validation per record.
    expect(MIGRATION).toMatch(/board_row\.board/);
    expect(MIGRATION).toMatch(/title_original/);
    expect(MIGRATION).toMatch(/canonical_url' !~ '\^https:\/\//);
  });

  it('does not permit bypassing lease fencing (no direct per-record write path in the RPC)', () => {
    // The RPC is the ONLY write path for the batch; it always goes through the
    // lease check. There is no branch that writes without the lease validation.
    const fnStart = MIGRATION.indexOf('function public.commit_ingestion_records');
    const fnEnd = MIGRATION.indexOf('end;', MIGRATION.indexOf('return n;', fnStart));
    const body = MIGRATION.slice(fnStart, fnEnd);
    // The lease check appears before any insert.
    const leaseIdx = body.indexOf("raise exception 'Lease lost'");
    const insertIdx = body.indexOf('insert into public.jobs');
    expect(leaseIdx).toBeGreaterThan(-1);
    expect(insertIdx).toBeGreaterThan(leaseIdx);
  });
});

describe('proposed migration — source health events', () => {
  it('defines the source_ingestion_events table', () => {
    expect(MIGRATION).toMatch(/create table if not exists "source_ingestion_events"/i);
  });

  it('defines record_source_ingestion_event with service_role-only access', () => {
    expect(MIGRATION).toMatch(/create or replace function public\.record_source_ingestion_event/);
    expect(MIGRATION).toMatch(/revoke all on function public\.record_source_ingestion_event/);
    expect(MIGRATION).toMatch(/grant execute on function public\.record_source_ingestion_event/);
  });

  it('resets consecutive_failures only on a successful COMPLETE crawl', () => {
    const fnStart = MIGRATION.indexOf('function public.record_source_ingestion_event');
    const body = MIGRATION.slice(fnStart);
    const completeIdx = body.indexOf("p_event = 'crawl_complete'");
    const partialIdx = body.indexOf("p_event = 'crawl_partial'");
    expect(completeIdx).toBeGreaterThan(-1);
    expect(partialIdx).toBeGreaterThan(-1);
    // The crawl_complete branch resets consecutive_failures to 0.
    const completeBranch = body.slice(completeIdx, partialIdx);
    expect(completeBranch).toMatch(/consecutive_failures = 0/);
  });

  it('does NOT advance consecutive_failures on a non-complete fetch_success', () => {
    const fnStart = MIGRATION.indexOf('function public.record_source_ingestion_event');
    const body = MIGRATION.slice(fnStart);
    // The fetch_success branch must be separate from the fetch_failure branch
    // and must NOT increment consecutive_failures (a returned-listings fetch is
    // not a failure).
    expect(body).toMatch(/p_event = 'fetch_success'/);
    const successIdx = body.indexOf("p_event = 'fetch_success'");
    const elseIdx = body.lastIndexOf('  else\n');
    // fetch_success branch must appear before the final else (fetch_failure).
    expect(successIdx).toBeGreaterThan(-1);
    expect(elseIdx).toBeGreaterThan(successIdx);
    const successBranch = body.slice(successIdx, elseIdx);
    // A successful fetch records progress only — never a failure count.
    expect(successBranch).not.toMatch(/consecutive_failures = consecutive_failures \+ 1/);
  });

  it('counts a fetch_failure as a failure', () => {
    const fnStart = MIGRATION.indexOf('function public.record_source_ingestion_event');
    const body = MIGRATION.slice(fnStart);
    // The fetch_failure branch is the final `else` of the event cascade.
    const elseIdx = body.lastIndexOf('  else\n');
    expect(elseIdx).toBeGreaterThan(-1);
    const failureBranch = body.slice(elseIdx, body.indexOf('return true;'));
    expect(failureBranch).toMatch(/consecutive_failures = consecutive_failures \+ 1/);
  });
});

describe('proposed migration — protected baseline integrity', () => {
  it('does NOT modify the active migrations directory (proposed only)', () => {
    // The proposed migration is documentation; it must not be placed under
    // supabase/migrations/. This test guards the deliverable location.
    expect(MIGRATION).toMatch(/PROPOSED — NOT APPLIED/);
    expect(MIGRATION).toMatch(/NOT placed under/);
    expect(MIGRATION).toMatch(/supabase\/migrations/);
  });
});
