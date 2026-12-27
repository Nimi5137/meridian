import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('profile match keyword migration', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/20261227203000_profile_match_keywords.sql'),
    'utf8',
  );

  it('stores bounded evidence-linked suggestions with an explicit pending review state', () => {
    expect(sql).toMatch(/create table if not exists public\.profile_match_keywords/i);
    expect(sql).toMatch(/keyword text not null[\s\S]*?keyword_key text not null/i);
    expect(sql).toMatch(/category in \('skill','tool','domain','responsibility','role'\)/i);
    expect(sql).toMatch(/source_ref text not null[\s\S]*?evidence_quote text not null/i);
    expect(sql).toMatch(/review_state text not null default 'pending'[\s\S]*?accepted[\s\S]*?rejected/i);
    expect(sql).toMatch(/confidence numeric not null check \(confidence between 0 and 1\)/i);
  });

  it('keeps suggestion writes server-only and lets an authenticated user read only their own rows', () => {
    expect(sql).toMatch(/alter table public\.profile_match_keywords enable row level security/i);
    expect(sql).toMatch(/revoke all on public\.profile_match_keywords from public, anon, authenticated/i);
    expect(sql).toMatch(/grant select on public\.profile_match_keywords to authenticated/i);
    expect(sql).toMatch(/grant select, insert, update, delete on public\.profile_match_keywords to service_role/i);
    expect(sql).toMatch(/using \(user_id = \(select auth\.uid\(\)\)\)/i);
  });

  it('accepts a keyword only when its saved profile, career and provenance revisions remain current', () => {
    expect(sql).toMatch(/create or replace function public\.review_profile_match_keyword/i);
    expect(sql).toMatch(/security definer[\s\S]*?set search_path = ''/i);
    expect(sql).toMatch(/keyword_row\.profile_updated_at is distinct from current_profile_updated_at/i);
    expect(sql).toMatch(/keyword_row\.career_entries_updated_at <> current_entries_updated_at/i);
    expect(sql).toMatch(/keyword_row\.provenance_recorded_at <> current_provenance_recorded_at/i);
    expect(sql).toMatch(/return 'stale'/i);
    expect(sql).toMatch(/grant execute on function public\.review_profile_match_keyword\(uuid,boolean\) to authenticated/i);
  });

  it('uses only user-accepted, current-revision suggestions in candidate skill and role token sets', () => {
    expect(sql).toMatch(/suggested\.review_state = 'accepted'/i);
    expect(sql).toMatch(/suggested\.category in \('skill','tool','domain','responsibility'\)/i);
    expect(sql).toMatch(/suggested\.category = 'role'/i);
    expect(sql).toMatch(/suggested\.profile_updated_at is not distinct from revision\.profile_updated_at/i);
    expect(sql).toMatch(/suggested\.career_entries_updated_at = revision\.career_entries_updated_at/i);
    expect(sql).toMatch(/suggested\.provenance_recorded_at = revision\.provenance_recorded_at/i);
    expect(sql).toMatch(/security invoker[\s\S]*?set search_path = ''/i);
  });
});
