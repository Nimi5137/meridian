import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('opportunity keyword relevance ranking migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261227191939_opportunity_keyword_relevance_ordering.sql'),
    'utf8',
  );

  it('creates bounded, deterministic keyword token and score helpers', () => {
    expect(sql).toMatch(/create or replace function public\.opportunity_keyword_tokens\(p_text text\)/i);
    expect(sql).toMatch(/immutable[\s\S]*?set search_path = ''/i);
    expect(sql).toMatch(/normalize\(coalesce\(p_text, ''\), NFKD\)/i);
    expect(sql).toMatch(/pg_catalog\.translate\([\s\S]*?U&'/i);
    expect(sql).toMatch(/create or replace function public\.opportunity_keyword_score\([\s\S]*?p_candidate_skill_tokens text\[\][\s\S]*?p_candidate_role_tokens text\[\]/i);
    expect(sql).toMatch(/if cardinality\(candidate_skills\) = 0 then\s*return null/i);
    expect(sql).toMatch(/if total_skills = 0 then\s*return null/i);
    expect(sql).toContain('matching_tokens::numeric / cardinality(target_tokens) >= 0.6');
    expect(sql).toMatch(/foreach job_skill in array job_skill_values\[1:20\]/i);
  });

  it('weights job skill overlap more than role-family overlap and uses AI-extracted job signals', () => {
    expect(sql).toMatch(/ci\.value->'skills'[\s\S]*?ci\.value->'requirements'[\s\S]*?ci\.value->>'job_family'/i);
    expect(sql).toMatch(/skill_coverage \* 0\.85 \+ role_coverage \* 0\.15/i);
    expect(sql).toMatch(/return pg_catalog\.round\(100 \* skill_coverage\)::integer/i);
  });

  it('uses only candidate-confirmed profile skills, role fields and career titles', () => {
    expect(sql).toMatch(/s\.field = 'skills'[\s\S]*?s\.review_state = 'accepted'[\s\S]*?s\.verification_level in \('user_confirmed','independently_verified'\)/i);
    expect(sql).toMatch(/s\.field = 'desired_roles'[\s\S]*?s\.review_state = 'accepted'[\s\S]*?s\.verification_level in \('user_confirmed','independently_verified'\)/i);
    expect(sql).toMatch(/s\.field = 'headline'[\s\S]*?s\.review_state = 'accepted'[\s\S]*?s\.verification_level in \('user_confirmed','independently_verified'\)/i);
    expect(sql).toMatch(/entry\.review_state = 'accepted'[\s\S]*?entry\.verification_level in \('user_confirmed','independently_verified'\)/i);
  });

  it('computes keyword scores before pagination and sorts the entire filtered inventory', () => {
    expect(sql).toMatch(/keyword_relevance_score[\s\S]*?from public\.jobs j[\s\S]*?where j\.active = true/i);
    expect(sql).toMatch(/if coalesce\(p_sort, 'match'\) not in \('date','fit','match'\)/i);
    expect(sql).toMatch(/when p_sort = 'match' then keyword_relevance_score[\s\S]*?feed_created_at desc/i);
    expect(sql).toMatch(/order by[\s\S]*?limit page_size[\s\S]*?offset \(\(page_number::bigint - 1\) \* page_size\)/i);
    expect(sql).toMatch(/security invoker[\s\S]*?set search_path = ''/i);
  });

  it('keeps strict personal-fit sorting and the current RPC return schema separate', () => {
    expect(sql).toMatch(/when p_sort = 'fit' and \(fresh_eligibility->>'fitScore'\)/i);
    expect(sql).toMatch(/returns table \([\s\S]*?eligibility jsonb,[\s\S]*?total_count bigint,[\s\S]*?category_counts jsonb/i);
    expect(sql).not.toMatch(/drop function public\.get_opportunity_feed_page/i);
    expect(sql).toMatch(/grant execute on function public\.get_opportunity_feed_page[\s\S]*?to authenticated/i);
  });
});
