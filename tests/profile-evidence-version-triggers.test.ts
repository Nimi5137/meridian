import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function readMigration(name: string): string {
  return readFileSync(join(process.cwd(), 'supabase/migrations', name), 'utf8');
}

describe('profile evidence version invalidation', () => {
  it('touches the parent profile version when career entries are inserted, edited or removed', () => {
    const sql = readMigration('20261121161620_career_entries.sql');
    expect(sql).toMatch(/create function public\.touch_profile_on_career_entry\(\)/i);
    expect(sql).toMatch(/create trigger career_entry_profile_version after insert or update or delete on public\.career_entries/i);
    expect(sql).toMatch(/on conflict\(user_id\) do update set updated_at=clock_timestamp\(\)/i);
  });

  it('invalidates assessments after core or structured facts are explicitly confirmed', () => {
    const core = readMigration('20261214210000_confirm_core_profile_fields.sql');
    const structured = readMigration('20261214220000_confirm_structured_profile_sections.sql');
    expect(core).toMatch(/update public\.profiles set updated_at = clock_timestamp\(\) where user_id = uid/i);
    expect(structured).toMatch(/update public\.profiles set updated_at = clock_timestamp\(\) where user_id = uid/i);
  });
});
