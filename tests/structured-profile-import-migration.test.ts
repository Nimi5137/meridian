import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('structured profile import review migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261215200000_structured_profile_import_items.sql'),
    'utf8',
  );

  it('stores per-item evidence and review state with user ownership', () => {
    expect(sql).toMatch(/create table if not exists public\.profile_import_items/i);
    expect(sql).toMatch(/evidence_excerpt text not null/i);
    expect(sql).toMatch(/confidence numeric not null/i);
    expect(sql).toMatch(/review_state text not null default 'pending'/i);
    expect(sql).toMatch(/alter table public\.profile_import_items enable row level security/i);
    expect(sql).toMatch(/using \(user_id = \(select auth\.uid\(\)\)\)/i);
    expect(sql).toMatch(/grant select on public\.profile_import_items to authenticated/i);
    expect(sql).not.toMatch(/grant select, insert on public\.profile_import_items to authenticated/i);
  });

  it('uses a version-guarded review RPC and preserves edited facts as manual', () => {
    expect(sql).toMatch(/create or replace function public\.apply_profile_import_item\([\s\S]*?p_expected timestamptz[\s\S]*?p_action text/i);
    expect(sql).toMatch(/profile_row\.updated_at is distinct from p_expected/i);
    expect(sql).toMatch(/case when fact_edited then 'manual' else 'cv_import' end/i);
    expect(sql).toMatch(/case when fact_edited then null else source_evidence end/i);
    expect(sql).toContain("set review_state = 'rejected'");
    expect(sql).toContain("set review_state = 'duplicate'");
  });

  it('keeps normalized profile evidence synchronized without claiming independent verification', () => {
    expect(sql).toMatch(/insert into public\.profile_languages[\s\S]*?false[\s\S]*?'cv_import'/i);
    expect(sql).toMatch(/insert into public\.profile_licenses[\s\S]*?false[\s\S]*?'cv_import'/i);
    expect(sql).toMatch(/insert into public\.profile_certifications[\s\S]*?false[\s\S]*?'cv_import'/i);
    expect(sql).toMatch(/insert into public\.profile_skills[\s\S]*?false[\s\S]*?'cv_import'/i);
    expect(sql).not.toMatch(/'level',fact_level,'verified',true/i);
  });

  it('does not complete an import while structured items remain pending', () => {
    expect(sql).toMatch(/create or replace function public\.guard_profile_import_completion/i);
    expect(sql).toMatch(/where i\.import_id = new\.id and i\.review_state = 'pending'/i);
    expect(sql).toMatch(/refresh_profile_import_completion/i);
  });
});
