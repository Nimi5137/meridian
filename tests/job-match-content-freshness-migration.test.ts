import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('job match content freshness migration', () => {
  it('stores the listing content hash alongside the verified timestamp', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261214240000_job_match_content_freshness.sql'),
      'utf8',
    );
    expect(sql).toMatch(/alter table public\.job_matches/i);
    expect(sql).toMatch(/add column if not exists job_content_hash text/i);
  });
});
