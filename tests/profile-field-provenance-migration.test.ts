import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('structured profile-field provenance migration', () => {
  it('replaces the original scalar-only field constraint with the full profile vocabulary', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261214200000_profile_field_provenance.sql'),
      'utf8',
    );
    expect(sql).toMatch(/drop constraint if exists profile_field_sources_field_check/i);
    expect(sql).toMatch(/add constraint profile_field_sources_field_check[\s\S]*?'languages'[\s\S]*?'licenses'[\s\S]*?'certifications'[\s\S]*?'work_authorization'/i);
    expect(sql).toMatch(/'employment_preferences'[\s\S]*?'salary_expectations'[\s\S]*?'career_goals'[\s\S]*?'additional_qualifications'/i);
  });

  it('keeps the existing source, review-state and verification constraints separate', () => {
    const sql = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261214200000_profile_field_provenance.sql'),
      'utf8',
    );
    expect(sql).toMatch(/profile_field_sources_source_check/);
    expect(sql).toMatch(/profile_field_sources_review_state_check/);
    expect(sql).toMatch(/profile_field_sources_verification_level_check/);
  });
});
