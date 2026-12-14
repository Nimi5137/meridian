import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('job match listing snapshot migration', () => {
  it('stores a generated listing snapshot and persists it with personal assessments', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261214240000_job_match_content_freshness.sql'),
      'utf8',
    );
    expect(sql).toMatch(/alter table public\.job_matches/i);
    expect(sql).toMatch(/add column if not exists listing_snapshot_hash text[\s\S]*?generated always as/i);
    expect(sql).toMatch(/md5\([\s\S]*?description[\s\S]*?listing_url[\s\S]*?active[\s\S]*?\) stored/i);
    expect(sql).toMatch(/add column if not exists job_snapshot_hash text/i);
  });
});
