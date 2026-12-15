import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('database opportunity feed pagination migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261215210000_database_opportunity_feed_pagination.sql'),
    'utf8',
  );

  it('defines an authenticated, security-invoker, bounded-page RPC', () => {
    expect(sql).toMatch(/create or replace function public\.get_opportunity_feed_page/i);
    expect(sql).toMatch(/security invoker/i);
    expect(sql).toMatch(/if uid is null then[\s\S]*?raise exception 'Authentication required'/i);
    expect(sql).toMatch(/page_size integer := least\(greatest\(coalesce\(p_page_size, 12\), 1\), 50\)/i);
    expect(sql).toMatch(/limit page_size[\s\S]*?offset \(page_number - 1\) \* page_size/i);
    expect(sql).toMatch(/grant execute on function public\.get_opportunity_feed_page[\s\S]*?to authenticated/i);
  });

  it('withholds personal fit scores when profile or listing snapshots are stale', () => {
    expect(sql).toMatch(/jm\.profile_updated_at = pv\.updated_at/i);
    expect(sql).toMatch(/jm\.job_snapshot_hash = j\.listing_snapshot_hash/i);
    expect(sql).toMatch(/then jm\.eligibility[\s\S]*?else null/i);
  });

  it('keeps saved and applied states distinct and uses explicit eligibility buckets', () => {
    expect(sql).toMatch(/'applied','screening','assessment','interview','offer'/i);
    expect(sql).toMatch(/'saved','preparing','review_required','action_required','applying'/i);
    expect(sql).toMatch(/when 'best' then i\.fresh_eligibility->>'eligibility' = 'QUALIFIED'/i);
    expect(sql).toMatch(/when 'needs_review' then i\.fresh_eligibility->>'eligibility' = 'NEEDS_REVIEW'/i);
    expect(sql).toMatch(/when 'not_qualified' then i\.fresh_eligibility->>'eligibility' = 'NOT_QUALIFIED'/i);
  });
});
