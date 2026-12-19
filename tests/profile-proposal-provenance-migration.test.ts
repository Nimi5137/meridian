import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261214230000_accept_language_profile_proposal.sql'),
  'utf8',
);

describe('Career Agent language proposal provenance migration', () => {
  it('limits accepted conversation provenance to the explicit, transaction-local acceptance path', () => {
    expect(migration).toMatch(/current_setting\('meridian\.allow_language_proposal_acceptance', true\) = 'on'/i);
    expect(migration).toMatch(/new\.source = 'conversation_proposal'[\s\S]*?new\.field = 'languages'/i);
    expect(migration).toMatch(/new\.review_state := 'accepted'/i);
    expect(migration).toMatch(/new\.verification_level := 'user_confirmed'/i);
    expect(migration).toMatch(/perform pg_catalog\.set_config\('meridian\.allow_language_proposal_acceptance', 'on', true\)/i);
  });

  it('requires an already-confirmed language section before merging into existing facts', () => {
    expect(migration).toMatch(/if jsonb_array_length\(current_languages\) > 0 and not languages_confirmed then\s+return 'needs_review'/i);
    expect(migration).toMatch(/if jsonb_typeof\(current_languages\) is distinct from 'array' then\s+return 'invalid';\s+end if;\s+if jsonb_array_length\(current_languages\) > 200 then/i);
    expect(migration).toMatch(/s\.review_state = 'accepted'/i);
    expect(migration).toMatch(/s\.verification_level in \('user_confirmed','independently_verified'\)/i);
  });

  it('keeps the profile version check and normalized language store in sync', () => {
    expect(migration).toMatch(/for update/i);
    expect(migration).toMatch(/current_row\.updated_at is distinct from p_expected/i);
    expect(migration).toMatch(/delete from public\.profile_languages/i);
    expect(migration).toMatch(/insert into public\.profile_languages/i);
    expect(migration).toMatch(/revoke all on function public\.accept_language_profile_proposal/i);
    expect(migration).toMatch(/grant execute on function public\.accept_language_profile_proposal\(timestamptz, text, text\) to authenticated/i);
  });
});
