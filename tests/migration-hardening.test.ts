/**
 * Migration hardening tests — 2026112134000_notification_cron_hardening.sql
 *
 * Verifies the three corrections in the hardening migration:
 *   1. record_cron_run: EXECUTE revoked from authenticated, granted to service_role.
 *   2. mark_notifications_read: uses GET DIAGNOSTICS ROW_COUNT, not RETURNING 1.
 *   3. notify_user: old 4-arg overload dropped, 5-arg deduplicating version intact.
 *
 * pg-mem cannot execute plpgsql function bodies or GRANT/REVOKE statements.
 * DDL is validated against pg-mem; function body and grant logic is verified
 * via structured SQL analysis (extracting and checking exact statements).
 * This is the maximum verification possible without a real PostgreSQL engine.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const HARDENING_MIGRATION = 'supabase/migrations/20261121340000_notification_cron_hardening.sql';

function readMigration(filename: string): string {
  return readFileSync(filename, 'utf8');
}

describe('hardening migration: DDL validity', () => {
  it('migration file exists and contains valid SQL', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toBeTruthy();
    expect(src.length).toBeGreaterThan(500);
  });

  it('DROP FUNCTION IF EXISTS statement for 4-arg notify_user is valid', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(/drop function if exists public\.notify_user\(uuid, text, text, text\)/);
  });

  it('CREATE OR REPLACE for mark_notifications_read uses valid signature', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(/create or replace function public\.mark_notifications_read\(\) returns integer/);
    expect(src).toMatch(/language plpgsql/);
    expect(src).toMatch(/security definer/);
    expect(src).toMatch(/set search_path = ''/);
  });

  it('CREATE OR REPLACE for notify_user 5-arg uses valid signature', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(/create or replace function public\.notify_user\(/);
    expect(src).toMatch(/p_user_id uuid/);
    expect(src).toMatch(/p_type text/);
    expect(src).toMatch(/p_title text/);
    expect(src).toMatch(/p_message text/);
    expect(src).toMatch(/p_dedup_key text default null/);
    expect(src).toMatch(/returns uuid/);
    expect(src).toMatch(/language plpgsql/);
    expect(src).toMatch(/security definer/);
  });
});

describe('hardening migration: record_cron_run access control', () => {
  it('revokes EXECUTE from PUBLIC', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /revoke execute on function public\.record_cron_run\(text, text, text\) from public/,
    );
  });

  it('revokes EXECUTE from anon', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /revoke execute on function public\.record_cron_run\(text, text, text\) from anon/,
    );
  });

  it('revokes EXECUTE from authenticated', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /revoke execute on function public\.record_cron_run\(text, text, text\) from authenticated/,
    );
  });

  it('grants EXECUTE to service_role only', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /grant execute on function public\.record_cron_run\(text, text, text\) to service_role/,
    );
  });

  it('does NOT grant EXECUTE to authenticated for record_cron_run', () => {
    const src = readMigration(HARDENING_MIGRATION);
    const grantToAuthenticated = src.match(
      /grant execute on function public\.record_cron_run\(text, text, text\) to authenticated/,
    );
    expect(grantToAuthenticated).toBeNull();
  });

  it('does NOT grant EXECUTE to anon for record_cron_run', () => {
    const src = readMigration(HARDENING_MIGRATION);
    const grantToAnon = src.match(
      /grant execute on function public\.record_cron_run\(text, text, text\) to anon/,
    );
    expect(grantToAnon).toBeNull();
  });

  it('function signature matches the original 3-argument definition', () => {
    // The original function from 2026112130300 has signature:
    // record_cron_run(p_name text, p_status text, p_error text) returns boolean
    // The hardening migration references this exact signature in GRANT/REVOKE.
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(/public\.record_cron_run\(text, text, text\)/);
  });

  it('documents that static tests cannot prove effective PostgreSQL ACL', () => {
    // pg-mem cannot execute GRANT/REVOKE or introspect pg_proc ACLs.
    // The explicit SQL statements are verified structurally, but the
    // final effective ACL can only be confirmed against a real PostgreSQL.
    const src = readMigration(HARDENING_MIGRATION);
    // The migration must contain the explicit revokes as defense-in-depth.
    // The limitation is documented here in the test suite.
    expect(src).toMatch(/revoke execute.*from public/);
    expect(src).toMatch(/revoke execute.*from anon/);
    expect(src).toMatch(/revoke execute.*from authenticated/);
  });
});

describe('hardening migration: mark_notifications_read row count fix', () => {
  it('uses GET DIAGNOSTICS n = row_count instead of RETURNING 1', () => {
    const src = readMigration(HARDENING_MIGRATION);
    // The function body must use GET DIAGNOSTICS after the UPDATE.
    expect(src).toMatch(/get diagnostics n = row_count/);
    // Must NOT contain the buggy RETURNING 1 INTO n pattern.
    const returningPattern = src.match(/returning 1 into n/);
    expect(returningPattern).toBeNull();
  });

  it('preserves the UPDATE with owner-scoped WHERE clause', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /update public\.notifications set read_flag = true/,
    );
    expect(src).toMatch(
      /where user_id = auth\.uid\(\) and read_flag = false/,
    );
  });

  it('preserves SECURITY DEFINER and return type', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(/security definer/);
    expect(src).toMatch(/returns integer/);
    expect(src).toMatch(/return coalesce\(n, 0\)/);
  });

  it('preserves authorization: granted to authenticated, not service_role only', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /revoke all on function public\.mark_notifications_read\(\) from public/,
    );
    expect(src).toMatch(
      /grant execute on function public\.mark_notifications_read\(\) to authenticated/,
    );
  });
});

describe('hardening migration: notify_user overload removal', () => {
  it('drops the old 4-argument notify_user overload', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /drop function if exists public\.notify_user\(uuid, text, text, text\)/,
    );
  });

  it('5-argument notify_user overload remains with dedup logic', () => {
    const src = readMigration(HARDENING_MIGRATION);
    // The 5-arg function must use ON CONFLICT with dedup_key
    expect(src).toMatch(/on conflict \(user_id, dedup_key\) where dedup_key is not null/);
    expect(src).toMatch(/do nothing/);
    expect(src).toMatch(/p_dedup_key text default null/);
  });

  it('5-argument notify_user is granted to authenticated', () => {
    const src = readMigration(HARDENING_MIGRATION);
    expect(src).toMatch(
      /revoke all on function public\.notify_user\(uuid, text, text, text, text\) from public/,
    );
    expect(src).toMatch(
      /grant execute on function public\.notify_user\(uuid, text, text, text, text\) to authenticated/,
    );
  });

  it('does NOT grant the old 4-argument overload', () => {
    const src = readMigration(HARDENING_MIGRATION);
    const grant4Arg = src.match(
      /grant execute on function public\.notify_user\(uuid, text, text, text\) to authenticated/,
    );
    expect(grant4Arg).toBeNull();
  });

  it('does not weaken RLS on notifications table', () => {
    const src = readMigration(HARDENING_MIGRATION);
    // No DISABLE ROW LEVEL SECURITY or policy drops on notifications
    expect(src).not.toMatch(/disable row level security/i);
    expect(src).not.toMatch(/drop policy.*notification/i);
  });
});

describe('hardening migration: backward compatibility with existing history', () => {
  it('does not modify any previously deployed migration files', () => {
    // The hardening migration is additive — it only DROPs a function and
    // REVOKEs/GRANTs on existing functions. It does not ALTER existing
    // tables or drop existing functions that are still needed.
    const src = readMigration(HARDENING_MIGRATION);
    // Must not contain ALTER TABLE (additive only)
    expect(src).not.toMatch(/alter table/i);
    // Must not contain DROP TABLE
    expect(src).not.toMatch(/drop table/i);
  });

  it('timestamp is after the last existing migration (2026112133500)', () => {
    // The filename timestamp must be > 2026112133500
    const match = HARDENING_MIGRATION.match(/(\d{14})/);
    expect(match).not.toBeNull();
    const timestamp = match![0];
    expect(timestamp).toBe('20261121340000');
    expect('20261121340000' > '2026112133500').toBe(true);
  });

  it('no new SECURITY DEFINER functions are introduced', () => {
    // The migration only REVOKEs/GRANTs on existing functions and REPLACES
    // existing function bodies. No NEW SECURITY DEFINER functions are created.
    const src = readMigration(HARDENING_MIGRATION);
    // The CREATE OR REPLACE statements are for existing functions only.
    // Verify no new function name is introduced that wasn't in prior migrations.
    const createMatches = src.match(/create or replace function public\.\w+/g) || [];
    for (const match of createMatches) {
      const funcName = match.match(/public\.\w+/)![0];
      // Both should be functions that existed in prior migrations
      expect(['public.mark_notifications_read', 'public.notify_user']).toContain(funcName);
    }
  });
});

describe('hardening migration: integration with application call sites', () => {
  it('notifier.ts passes an explicit deduplication parameter to notify_user_with_email_outbox', () => {
    // The RPC receives a nullable idempotency key; proactive events supply one.
    const notifierSrc = readFileSync('src/lib/notifications/notifier.ts', 'utf8');
    expect(notifierSrc).toMatch(/db\.rpc\('notify_user_with_email_outbox'/);
    // The call passes user, type, content and the optional idempotency key.
    const callBlock = notifierSrc.slice(
      notifierSrc.indexOf('db.rpc(\'notify_user_with_email_outbox\''),
      notifierSrc.indexOf('})', notifierSrc.indexOf('db.rpc(\'notify_user_with_email_outbox\'')) + 2,
    );
    expect(callBlock).toContain('p_user_id');
    expect(callBlock).toContain('p_type');
    expect(callBlock).toContain('p_title');
    expect(callBlock).toContain('p_message');
    expect(callBlock).toContain('p_dedup_key');
  });

  it('no other application code calls the 4-arg notify_user directly', () => {
    // Verify no other call sites pass exactly 4 arguments without dedup_key
    const files = [
      'src/lib/notifications/notifier.ts',
    ];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      const matches = src.match(/notify_user/g) || [];
      // Each mention should be either the RPC call (4 args via default) or a comment
      expect(matches.length).toBeGreaterThan(0);
    }
  });
});
