import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('database opportunity feed pagination migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261218110000_database_opportunity_feed_pagination.sql'),
    'utf8',
  );

  it('contains one complete RPC body and one permission grant', () => {
    const occurrences = (value: string) => sql.split(value).length - 1;

    expect(occurrences('create or replace function public.get_opportunity_feed_page')).toBe(1);
    expect(occurrences('with profile_version as')).toBe(1);
    expect(occurrences('inventory as (')).toBe(1);
    expect(occurrences('categorized as (')).toBe(1);
    expect(occurrences('end as fresh_eligibility')).toBe(1);
    expect(occurrences('grant execute on function public.get_opportunity_feed_page')).toBe(1);
    expect(sql.trimEnd().endsWith('to authenticated;')).toBe(true);
  });

  it('defines an authenticated, security-invoker, bounded-page RPC', () => {
    expect(sql).toMatch(/create or replace function public\.get_opportunity_feed_page/i);
    expect(sql).toMatch(/security invoker/i);
    expect(sql).toMatch(/if uid is null then[\s\S]*?raise exception 'Authentication required'/i);
    expect(sql).toMatch(/page_number integer := least\(greatest\(coalesce\(p_page, 1\), 1\), 100000\)/i);
    expect(sql).toMatch(/page_size integer := least\(greatest\(coalesce\(p_page_size, 12\), 1\), 50\)/i);
    expect(sql).toMatch(/limit page_size[\s\S]*?offset \(\(page_number::bigint - 1\) \* page_size\)/i);
    expect(sql).toMatch(/grant execute on function public\.get_opportunity_feed_page[\s\S]*?to authenticated/i);
  });

  it('trusts only server-generated match snapshots matching every source version', () => {
    expect(sql).toMatch(/eligibility_origin text not null default 'legacy_unverified'/i);
    expect(sql).toMatch(/revoke insert, update on public\.job_matches from authenticated/i);
    expect(sql).toMatch(/grant select, insert, update on public\.job_matches to service_role/i);
    expect(sql).toMatch(/jm\.profile_updated_at = pv\.updated_at/i);
    expect(sql).toMatch(/jm\.job_snapshot_hash = j\.listing_snapshot_hash/i);
    expect(sql).toMatch(/jm\.job_verified_at = j\.last_verified_at/i);
    expect(sql).toMatch(/j\.status = 'ACTIVE_VERIFIED'[\s\S]*?j\.last_verified_at is not null/i);
    expect(sql).toMatch(/jm\.eligibility_origin = 'server'/i);
    expect(sql).toMatch(/jm\.eligibility->>'scoringMethod' = 'central_ai_personal_v1'/i);
    expect(sql).toMatch(/jm\.eligibility->'centralJobEvaluation'->>'contentHash' = ci\.content_hash/i);
    expect(sql).toContain("when jsonb_typeof(ci.value->'requirements') = 'array'");
    expect(sql).toContain("then jsonb_array_length(ci.value->'requirements') > 0");
    expect(sql).toContain("then (jm.eligibility->'centralJobEvaluation'->>'requirementCount')::integer =");
    expect(sql).toContain("jsonb_array_length(ci.value->'requirements')");
    expect(sql).toContain("then (jm.eligibility->'centralJobEvaluation'->>'confidence')::numeric >= 0.85");
    expect(sql).toContain("= (ci.value->>'jobCoverageConfidence')::numeric");
    expect(sql).toMatch(/jsonb_typeof\(ci\.value->'requirements'\) = 'array'[\s\S]*?jsonb_array_length\(ci\.value->'requirements'\) > 0/i);
    expect(sql).toMatch(/jsonb_typeof\(ci\.value->'jobCoverageConfidence'\) = 'number'[\s\S]*?\)::numeric >= 0\.85/i);
    expect(sql).toMatch(/requirementCount'\) ~ '\^\[1-8\]\$'[\s\S]*?jsonb_array_length\(ci\.value->'requirements'\)/i);
    expect(sql).toMatch(/centralJobEvaluation'->>'confidence'[\s\S]*?jobCoverageConfidence'[\s\S]*?=\s*\(ci\.value->>'jobCoverageConfidence'\)::numeric/i);
  });

  it('keeps saved and applied states distinct from fit categories', () => {
    expect(sql).toMatch(/when f\.applied then 'applied'[\s\S]*?when f\.saved then 'saved'[\s\S]*?then case f\.fresh_eligibility->>'eligibility'/i);
    expect(sql).toMatch(/'best', count\(\*\) filter \(where feed_category = 'best'\)/i);
    expect(sql).toMatch(/'needs_review', count\(\*\) filter \(where feed_category = 'needs_review'\)/i);
    expect(sql).toMatch(/'not_qualified', count\(\*\) filter \(where feed_category = 'not_qualified'\)/i);
    expect(sql).toMatch(/'saved', count\(\*\) filter \(where feed_category = 'saved'\)/i);
    expect(sql).toMatch(/'applied', count\(\*\) filter \(where feed_category = 'applied'\)/i);
  });

  it('calculates all category counts in one RPC and returns only a bounded page', () => {
    expect(sql).toMatch(/category_counts jsonb/i);
    expect(sql).toMatch(/counted as \([\s\S]*?jsonb_build_object\([\s\S]*?'all'[\s\S]*?'recent'[\s\S]*?'applied'/i);
    expect(sql).toMatch(/left join page_rows on true/i);
    expect(sql).not.toMatch(/create or replace function public\.get_opportunity_feed_category_count/i);
  });

  it('guards JSON arrays and score casts before processing untrusted stored values', () => {
    expect(sql).toMatch(/case\s+when jsonb_typeof\(i\.central_intelligence->'skills'\) = 'array'[\s\S]*?else '\[\]'::jsonb[\s\S]*?end/i);
    expect(sql).toMatch(/case\s+when jsonb_typeof\(f\.central_intelligence->'requirements'\) = 'array'[\s\S]*?then jsonb_array_length/i);
    expect(sql).toContain("when (i.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'");
    expect(sql).toContain("then (i.fresh_eligibility->>'fitScore')::integer >= p_min_fit");
    expect(sql).toContain("then (i.fresh_eligibility->>'fitScore')::integer <= p_max_fit");
    expect(sql).toContain("when jsonb_typeof(f.central_intelligence->'jobCoverageConfidence') = 'number'");
    expect(sql).toContain("then (f.central_intelligence->>'jobCoverageConfidence')::numeric >= 0.85");
  });
});
