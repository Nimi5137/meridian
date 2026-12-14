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

  it('allows explicit candidate review to accept a fact without changing its source', () => {
    const provenance = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261214230000_accept_language_profile_proposal.sql'),
      'utf8',
    );
    const core = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261214210000_confirm_core_profile_fields.sql'),
      'utf8',
    );
    const structured = readFileSync(
      join(process.cwd(), 'supabase/migrations/20261214220000_confirm_structured_profile_sections.sql'),
      'utf8',
    );
    expect(provenance).toMatch(/current_setting\('meridian\.allow_profile_field_confirmation', true\) = 'on'[\s\S]*?new\.review_state := 'accepted'[\s\S]*?new\.verification_level := 'user_confirmed'/i);
    for (const sql of [core, structured]) {
      expect(sql).toMatch(/set_config\('meridian\.allow_profile_field_confirmation', 'on', true\)/i);
      expect(sql).toMatch(/values \(\s*uid, field, 'unknown', null, clock_timestamp\(\)\s*\)/i);
      expect(sql).toMatch(/on conflict \(user_id, field\) do update\s+set recorded_at = excluded\.recorded_at/i);
      expect(sql).not.toMatch(/set source = 'manual'/i);
    }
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
