import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function readMigration(name: string): string {
  return readFileSync(join(process.cwd(), 'supabase/migrations', name), 'utf8');
}

describe('profile evidence version invalidation', () => {
  it('touches the parent profile version when career entries are inserted, edited or removed', () => {
    const sql = readMigration('20261214190000_career_entry_provenance.sql');
    expect(sql).toMatch(/create or replace function public\.touch_profile_version_after_career_entry_change\(\)/i);
    expect(sql).toMatch(/after insert or update or delete on public\.career_entries/i);
    expect(sql).toMatch(/update public\.profiles\s+set updated_at = clock_timestamp\(\)/i);
    expect(sql).toMatch(/security definer[\s\S]*?set search_path = ''/i);
  });

  it('invalidates assessments after core or structured facts are explicitly confirmed', () => {
    const core = readMigration('20261214210000_confirm_core_profile_fields.sql');
    const structured = readMigration('20261214220000_confirm_structured_profile_sections.sql');
    expect(core).toMatch(/update public\.profiles set updated_at = clock_timestamp\(\) where user_id = uid/i);
    expect(structured).toMatch(/update public\.profiles set updated_at = clock_timestamp\(\) where user_id = uid/i);
  });
});
