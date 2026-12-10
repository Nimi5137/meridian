/**
 * Tests for the Mission012 job schema migration
 * (2026112133400_mission12_job_schema.sql).
 *
 * Verifies the migration defines the three objects that SupabaseRecordStore
 * depends on: job_source_links, job_enrichments, and the
 * job_source_board_canonical view.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATION = readFileSync(
  join('supabase', 'migrations', '2026112133400_mission12_job_schema.sql'),
  'utf8',
);

describe('mission12_job_schema migration', () => {
  it('creates the job_source_links table with correct columns', () => {
    expect(MIGRATION).toMatch(/create table public\.job_source_links/);
    const requiredCols = [
      'id uuid',
      'job_id uuid',
      'source_id text',
      'source_job_id text',
      'board text',
      'canonical_url text',
      'original_url text',
      'first_seen_at timestamptz',
      'last_seen_at timestamptz',
    ];
    for (const col of requiredCols) {
      expect(MIGRATION).toContain(col);
    }
  });

  it('job_source_links has a foreign key to jobs(id) with cascade delete', () => {
    expect(MIGRATION).toMatch(/job_id\s+uuid\s+not\s+null\s+references\s+public\.jobs\(id\)\s+on\s+delete\s+cascade/);
  });

  it('job_source_links has a unique constraint on (source_id, source_job_id)', () => {
    expect(MIGRATION).toMatch(/unique\(source_id, source_job_id\)/);
  });

  it('creates the job_enrichments table with correct columns', () => {
    expect(MIGRATION).toMatch(/create table public\.job_enrichments/);
    const requiredCols = [
      'id uuid',
      'job_id uuid',
      'content_hash text',
      'provider text',
      'model text',
      'degraded boolean',
      'quality_ok boolean',
      'payload jsonb',
      'enriched_at timestamptz',
    ];
    for (const col of requiredCols) {
      expect(MIGRATION).toContain(col);
    }
  });

  it('job_enrichments has a unique constraint on (job_id, content_hash)', () => {
    expect(MIGRATION).toMatch(/unique\(job_id, content_hash\)/);
  });

  it('job_enrichments has a foreign key to jobs(id) with cascade delete', () => {
    expect(MIGRATION).toMatch(/job_id\s+uuid\s+not\s+null\s+references\s+public\.jobs\(id\)\s+on\s+delete\s+cascade/);
  });

  it('creates the job_source_board_canonical view as a DISTINCT select', () => {
    expect(MIGRATION).toMatch(/create or replace view public\.job_source_board_canonical/);
    expect(MIGRATION).toMatch(/select distinct/);
    expect(MIGRATION).toContain('l.source_id');
    expect(MIGRATION).toContain('l.board');
    expect(MIGRATION).toContain('l.job_id');
    expect(MIGRATION).toMatch(/from public\.job_source_links/);
  });

  it('enables row level security on both tables', () => {
    expect(MIGRATION).toMatch(/alter table public\.job_source_links enable row level security/);
    expect(MIGRATION).toMatch(/alter table public\.job_enrichments enable row level security/);
  });

  it('grants service_role full access to both tables', () => {
    expect(MIGRATION).toMatch(/grant select, insert, update, delete on public\.job_source_links to service_role/);
    expect(MIGRATION).toMatch(/grant select, insert, update, delete on public\.job_enrichments to service_role/);
  });

  it('grants authenticated users read access', () => {
    expect(MIGRATION).toMatch(/grant select on public\.job_source_links to authenticated/);
    expect(MIGRATION).toMatch(/grant select on public\.job_enrichments to authenticated/);
    expect(MIGRATION).toMatch(/grant select on public\.job_source_board_canonical to authenticated/);
  });

  it('creates indexes for query performance', () => {
    expect(MIGRATION).toMatch(/create index on public\.job_source_links \(job_id\)/);
    expect(MIGRATION).toMatch(/create index on public\.job_source_links \(source_id, board\)/);
    expect(MIGRATION).toMatch(/create index on public\.job_source_links \(source_id, source_job_id\)/);
    expect(MIGRATION).toMatch(/create index on public\.job_enrichments \(job_id\)/);
    expect(MIGRATION).toMatch(/create index on public\.job_enrichments \(content_hash\)/);
  });

  it('contains no destructive operations', () => {
    expect(MIGRATION).not.toMatch(/drop table/i);
    expect(MIGRATION).not.toMatch(/drop column/i);
    expect(MIGRATION).not.toMatch(/truncate/i);
  });

  it('contains no security defineer typo', () => {
    expect(MIGRATION).not.toMatch(/security\s+defineer/i);
  });

  it('uses valid dollar-quote tags', () => {
    expect(MIGRATION).not.toMatch(/as\s+\$\s*\n/i);
    expect(MIGRATION).not.toMatch(/end\s+\$;/i);
  });
});
