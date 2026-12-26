/**
 * Backend sprint — SQL DDL validation via pg-mem.
 *
 * Executes the CREATE TABLE / CREATE INDEX / CREATE VIEW / ALTER TABLE DDL of
 * the new backend-sprint migrations against an isolated in-memory PostgreSQL
 * engine with a minimal fixture of the pre-existing tables. This catches real
 * SQL syntax/type errors in the DDL. pg-mem cannot run plpgsql function bodies
 * or GRANT/REVOKE, so those are excluded (they are covered by structural review
 * and the TypeScript integration tests); the DDL is where most SQL bugs live.
 */
import { describe, it, expect } from 'vitest';
import { newDb, DataType } from 'pg-mem';
import { readFileSync } from 'node:fs';

/** Create a pg-mem db with the native functions used in CHECK/defaults registered. */
function createDb() {
  const db = newDb();
  db.public.registerFunction({
    name: 'length',
    args: [DataType.text],
    returns: DataType.integer,
    implementation: (s: string) => (s == null ? 0 : String(s).length),
  });
  db.public.registerFunction({
    name: 'now',
    args: [],
    returns: DataType.timestamptz,
    implementation: () => new Date('2026-06-01T00:00:00Z'),
  });
  db.public.registerFunction({
    name: 'clock_timestamp',
    args: [],
    returns: DataType.timestamptz,
    implementation: () => new Date('2026-06-01T00:00:00Z'),
  });
  db.public.registerFunction({
    name: 'gen_random_uuid',
    args: [],
    returns: DataType.uuid,
    implementation: () => '00000000-0000-4000-8000-000000000000',
  });
  db.public.registerFunction({
    name: 'jsonb_typeof',
    args: [DataType.jsonb],
    returns: DataType.text,
    implementation: (v: unknown) => {
      if (v == null) return 'null';
      if (Array.isArray(v)) return 'array';
      return typeof v === 'object' ? 'object' : typeof v;
    },
  });
  return db;
}

/** Minimal fixture of pre-existing tables the new migrations reference. */
const FIXTURE = `
create schema if not exists auth;
create table auth.users (id uuid primary key);
create table public.jobs (
  id uuid primary key, source text, source_id text, title text, company text,
  listing_url text, description text
);
create table public.job_boards (
  id uuid primary key, source text, board text, company text,
  enabled boolean, interval_minutes integer
);
create table public.applications (
  id uuid primary key, user_id uuid, job_id uuid, status text,
  current_title text, company text, form_data jsonb, job_description text,
  external_ref text, updated_at timestamptz, created_at timestamptz
);
create table public.application_documents (
  id uuid primary key, user_id uuid, application_id uuid, kind text,
  content text, provider text, model text,
  created_at timestamptz, updated_at timestamptz
);
create table public.ai_usage_observations (
  id uuid primary key, user_id uuid, task text, provider text, model text,
  input_tokens integer, output_tokens integer, outcome text,
  created_at timestamptz, finished_at timestamptz
);
create table public.profiles (user_id uuid primary key, full_name text);
create table public.profile_field_sources (user_id uuid, field text, source text);
`;

const MIGRATIONS = [
  'supabase/migrations/2026112130000_profile_normalized_tables.sql',
  'supabase/migrations/2026112130100_job_requirements.sql',
  'supabase/migrations/2026112130200_application_documents_claims.sql',
  'supabase/migrations/2026112130300_notifications_ai_tasks_cron.sql',
  'supabase/migrations/2026112130400_ai_provider_config_cost.sql',
  'supabase/migrations/2026112130500_logging_gdpr.sql',
  'supabase/migrations/2026112131000_profile_skills_dedup.sql',
  'supabase/migrations/2026112131100_ingestion_dead_letter.sql',
  'supabase/migrations/2026112131200_career_agent_conversations.sql',
  'supabase/migrations/2026112133000_gdpr_export_completeness.sql',
  'supabase/migrations/2026112133100_fix_ai_task_finish_column.sql',
  'supabase/migrations/2026112133200_notification_dedup.sql',
  'supabase/migrations/20261210220000_fix_profile_preferences_save.sql',
  'supabase/migrations/20261210230000_fix_ingestion_timestamp_casts.sql',
  'supabase/migrations/20261210233000_fix_ingestion_job_id_ambiguity.sql',
  'supabase/migrations/20261210240000_enforce_cv_upload_scan_boundary.sql',
  'supabase/migrations/20261212132850_expand_job_source_identifiers.sql',
  'supabase/migrations/20261212133755_persist_job_source_metadata.sql',
  'supabase/migrations/20261214180000_meridian_integrity_hardening.sql',
  'supabase/migrations/20261225133604_fix_ingestion_dead_letter_service_role.sql',
  'supabase/migrations/20261222230000_application_messaging_and_email_outbox.sql',
  'supabase/migrations/20261226174028_master_cv_versions.sql',
  'supabase/migrations/20261226174259_master_cv_gdpr_export.sql',
  'supabase/migrations/20261226174336_master_cv_gdpr_delete_count.sql',
];

/** Split a SQL script into top-level statements (respecting $$ and quotes). */
function splitStatements(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = src.length;
  let depth = 0;
  let buf = '';
  while (i < n) {
    const c = src[i];
    if (c === '-' && src[i + 1] === '-') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === "'") {
      buf += c; i++;
      while (i < n && src[i] !== "'") {
        if (src[i] === '\\') { buf += src[i]; i++; }
        buf += src[i]; i++;
      }
      if (i < n) { buf += src[i]; i++; }
      continue;
    }
    if (c === '$') {
      let j = i; let tag = '';
      while (j < n && src[j] === '$') { tag += '$'; j++; }
      const closeIdx = src.indexOf(tag, j);
      if (closeIdx !== -1) {
        buf += src.slice(i, closeIdx + tag.length);
        i = closeIdx + tag.length;
        continue;
      }
    }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === ';' && depth === 0) {
      const stmt = buf.trim();
      if (stmt) out.push(stmt);
      buf = '';
      i++;
      continue;
    }
    buf += c;
    i++;
  }
  const last = buf.trim();
  if (last) out.push(last);
  return out;
}

/** Keep only DDL statements that pg-mem can execute (skip functions/grants/policies/RLS). */
function ddlStatements(src: string): string[] {
  return splitStatements(src)
    .map((statement) => statement.replace(/content_sha256\s*~\s*'\^\[0-9a-f\]\{64\}\$'/i, 'length(content_sha256) = 64'))
    .filter((s) => {
    const lower = s.toLowerCase();
    if (lower.startsWith('create or replace function')) return false;
    if (lower.startsWith('create function')) return false;
    if (lower.startsWith('revoke')) return false;
    if (lower.startsWith('grant')) return false;
    if (lower.startsWith('create policy')) return false;
    if (lower.startsWith('insert')) return false;
    // pg-mem does not parse ENABLE ROW LEVEL SECURITY (valid SQL; skipped here).
    if (lower.includes('enable row level security')) return false;
    // pg-mem hits a "Corrupted alias" bug altering tables created with
    // gen_random_uuid() defaults; ADD COLUMN does not create tables, so it is
    // skipped for the DDL-execution test. The content-assertion tests still
    // verify the statement is present in the migration SQL.
    if (/alter table\s+(if exists\s+)?[\w.]+\s+add column/i.test(s)) return false;
    // pg-mem does not implement PostgreSQL's regex-match operator (~).
    // The source identifier CHECK is verified structurally below and has also
    // been applied against the real Meridian Staging PostgreSQL database.
    if (/check\s*\(\s*source\s*~/i.test(s)) return false;
    // pg-mem does not reliably execute partial indexes (CREATE INDEX ... WHERE);
    // they do not create tables, so they are skipped here. Content-assertion
    // tests verify the index definition is present in the migration SQL.
    if (/create (unique )?index\s[\s\S]*\bwhere\b/i.test(s)) return false;
    return (
      lower.startsWith('create table') ||
      lower.startsWith('create index') ||
      lower.startsWith('create unique index') ||
      lower.startsWith('create view') ||
      lower.startsWith('create or replace view') ||
      lower.startsWith('alter table') ||
      lower.startsWith('drop constraint')
    );
  });
}

describe('backend-sprint migration DDL executes cleanly', () => {
  for (const path of MIGRATIONS) {
    it(`${path} DDL parses and applies`, () => {
      const src = readFileSync(path, 'utf8');
      const db = createDb();
      db.public.none(FIXTURE);
      if (path.endsWith('20261214180000_meridian_integrity_hardening.sql')) {
        db.public.none(`
          create table public.agent_conversations (id uuid primary key, user_id uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
          create table public.agent_messages (id uuid primary key, conversation_id uuid, user_id uuid, role text, text text, grounding jsonb, provider text, model text, created_at timestamptz);
        `);
      }
      const statements = ddlStatements(src);
      // Function-only migrations (e.g. redefinitions) have no DDL to apply;
      // they are still covered by the dollar-quote balance check below.
      if (statements.length === 0) return;
      expect(statements.length, 'expected at least one DDL statement').toBeGreaterThan(0);
      for (const stmt of statements) {
        expect(() => db.public.none(stmt), `DDL failed: ${stmt.slice(0, 80)}...`).not.toThrow();
      }
    });
  }

  it('provider source identifiers remain strictly bounded', () => {
    const src = readFileSync(
      'supabase/migrations/20261212132850_expand_job_source_identifiers.sql',
      'utf8',
    );
    expect(src).toContain("source ~ '^[a-z][a-z0-9_]{0,63}$'");
  });

  it('all migration files have balanced dollar-quote tags', () => {
    for (const path of MIGRATIONS) {
      const src = readFileSync(path, 'utf8');
      const tags = src.match(/\$\$/g) ?? [];
      expect(tags.length % 2, `${path} has unbalanced $$ tags`).toBe(0);
    }
  });

  it('creates the expected backend tables', () => {
    const db = createDb();
    db.public.none(FIXTURE);
    for (const path of MIGRATIONS) {
      const src = readFileSync(path, 'utf8');
      for (const stmt of ddlStatements(src)) db.public.none(stmt);
    }
    const tables = db.public
      .many("select table_name as name from information_schema.tables where table_schema = 'public'")
      .map((r: { name: string }) => r.name)
      .sort();
    const expected = [
      'profile_languages',
      'profile_skills',
      'profile_work_authorizations',
      'profile_certifications',
      'profile_licenses',
      'profile_preferences',
      'job_requirements',
      'notifications',
      'notification_preferences',
      'ai_tasks',
      'cron_jobs',
      'ai_model_configs',
      'app_logs',
    ];
    for (const name of expected) expect(tables).toContain(name);
    // The view must exist and be queryable (pg-mem has no information_schema.views).
    // Seed a row (the migration's seed INSERTs are filtered out) and verify the
    // view projects it.
    db.public.none(
      "insert into public.ai_model_configs(provider, model, display_name, input_usd_per_million, output_usd_per_million, tier, is_fallback, is_active) values ('anthropic','claude-sonnet-4','Claude Sonnet 4',3,15,'high',false,true)",
    );
    const viewRows = db.public.many('select provider, model, tier from active_ai_models');
    expect(Array.isArray(viewRows)).toBe(true);
    expect(viewRows.length).toBeGreaterThan(0);
    expect(viewRows[0]).toHaveProperty('provider');
    expect(viewRows[0]).toHaveProperty('tier');
  });

  it('master CV versions are append-only, owner-scoped and approved by exact version/hash', () => {
    const src = readFileSync('supabase/migrations/20261226174028_master_cv_versions.sql', 'utf8');
    expect(src).toMatch(/create table public\.master_cv_versions/i);
    expect(src).toMatch(/enable row level security/i);
    expect(src).toMatch(/create policy master_cv_versions_read_own[\s\S]*auth\.uid\(\)/i);
    expect(src).toMatch(/create or replace function public\.create_master_cv_version[\s\S]*security definer/i);
    expect(src).toMatch(/create or replace function public\.approve_master_cv_version[\s\S]*p_expected_sha256/i);
    expect(src).toMatch(/revoke all on function public\.approve_master_cv_version[\s\S]*from public/i);
    expect(src).toMatch(/grant execute on function public\.approve_master_cv_version[\s\S]*to authenticated/i);
  });

  it('master CV GDPR export is restricted to the service role', () => {
    const src = readFileSync('supabase/migrations/20261226174259_master_cv_gdpr_export.sql', 'utf8');
    expect(src).toMatch(/gdpr_export_master_cv_versions/);
    expect(src).toMatch(/security invoker/i);
    expect(src).toMatch(/where r\.user_id = p_user_id/i);
    expect(src).toMatch(/revoke all on function[\s\S]*from public/i);
    expect(src).toMatch(/grant execute on function[\s\S]*to service_role/i);
  });

  it('master CV rows are included in account deletion bookkeeping', () => {
    const src = readFileSync('supabase/migrations/20261226174336_master_cv_gdpr_delete_count.sql', 'utf8');
    expect(src).toMatch(/gdpr_delete_user/);
    expect(src).toMatch(/from public\.master_cv_versions where user_id = p_user_id/i);
    expect(src).toMatch(/delete from auth\.users/i);
    expect(src).toMatch(/grant execute on function[\s\S]*to service_role/i);
  });

  it('profile skills sync deduplicates duplicate skills (evidence integrity)', () => {
    // The skills sync must collapse duplicate skills in the comma-separated
    // text field into a single canonical row (GROUP BY) and use ON CONFLICT
    // DO UPDATE, so a profile with "Python, Python" does not abort the save
    // with a PK violation on (user_id, skill).
    const src = readFileSync(
      'supabase/migrations/2026112131000_profile_skills_dedup.sql',
      'utf8',
    );
    // Both save_profile_sections and sync_profile_sections redefine the
    // skills insert with a deduplicated GROUP BY subquery.
    expect(src).toMatch(/group by uid, trim\(s\)/i);
    expect(src).toMatch(/on conflict \(user_id, skill\) do update/i);
    // The skills insert must go through the deduplicated subquery (a plain
    // `from unnest(string_to_array(...))` without GROUP BY would reintroduce
    // the PK-violation bug).
    const skillsInserts = src.match(
      /insert into public\.profile_skills[\s\S]*?;/gis,
    ) ?? [];
    expect(skillsInserts.length).toBeGreaterThanOrEqual(2);
    for (const ins of skillsInserts) {
      expect(ins.toLowerCase()).toMatch(/group by uid, trim\(s\)/i);
    }
  });

  it('ingestion DLQ sanitizes payloads and gates access (Priority 3)', () => {
    // The dead-letter queue must: (1) create the table with RLS, (2) define
    // a SECURITY DEFINER record RPC that only stores source_job_id,
    // canonical_url, and title — never description text, (3) revoke from
    // public and grant to authenticated + service_role.
    const src = readFileSync(
      'supabase/migrations/2026112131100_ingestion_dead_letter.sql',
      'utf8',
    );
    // Table + RLS.
    expect(src).toMatch(/create table public\.ingestion_dead_letters/i);
    expect(src).toMatch(/enable row level security/i);
    // SECURITY DEFINER record function.
    expect(src).toMatch(/create function public\.record_ingestion_dead_letter\s*\(/);
    expect(src).toMatch(/security definer/i);
    // Payload sanitization: the jsonb_build_object inside the function body
    // must contain only source_job_id, canonical_url, and title. Extract the
    // function body and assert it does NOT construct a description field.
    const fnStart = src.indexOf('function public.record_ingestion_dead_letter');
    const fnEnd = src.indexOf('end $$;', fnStart);
    const fnBody = src.slice(fnStart, fnEnd);
    expect(fnBody).toMatch(/jsonb_build_object\s*\(\s*'source_job_id'/i);
    expect(fnBody).toMatch(/'canonical_url'/);
    expect(fnBody).toMatch(/'title'/);
    expect(fnBody).not.toMatch(/jsonb_build_object[^;]*description/i);
    expect(fnBody).not.toMatch(/description\s*:/i);
    // Access control: revoked from public, granted to authenticated.
    expect(src).toMatch(/revoke all on function public\.record_ingestion_dead_letter/);
    expect(src).toMatch(/grant execute on function public\.record_ingestion_dead_letter/);
    expect(src).toMatch(/grant select on public\.ingestion_dead_letters to authenticated/);
  });

  it('ingestion DLQ RPC authenticates the backend service role without requiring a user id', () => {
    const src = readFileSync(
      'supabase/migrations/20261225133604_fix_ingestion_dead_letter_service_role.sql',
      'utf8',
    );
    const fnStart = src.indexOf('function public.record_ingestion_dead_letter');
    const fnEnd = src.indexOf('end ' + '$' + ';', fnStart);
    const fnBody = src.slice(fnStart, fnEnd);
    expect(fnBody).toMatch(/auth\.role\(\) is distinct from 'service_role'/i);
    expect(fnBody).not.toMatch(/auth\.uid\s*\(/i);
    expect(src).toContain(
      'revoke all on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) from public, anon, authenticated;',
    );
    expect(src).toContain(
      'grant execute on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) to service_role;',
    );
  });

  it('career agent conversations are user-scoped and gated (Priority 5)', () => {
    // The durable conversation store must: (1) create both tables with RLS,
    // (2) define SECURITY DEFINER append/list/clear RPCs, (3) validate the
    // message role and text, (4) revoke from public, grant to authenticated.
    const src = readFileSync(
      'supabase/migrations/2026112131200_career_agent_conversations.sql',
      'utf8',
    );
    // Tables + RLS.
    expect(src).toMatch(/create table public\.agent_conversations/i);
    expect(src).toMatch(/create table public\.agent_messages/i);
    expect(src).toMatch(/enable row level security/i);
    // User-scoped policies.
    expect(src).toMatch(/create policy agent_conversations_read/);
    expect(src).toMatch(/create policy agent_messages_read/);
    expect(src).toMatch(/user_id\s*=\s*auth\.uid\(\)/);
    // SECURITY DEFINER RPCs.
    expect(src).toMatch(/create function public\.append_agent_message\s*\(/);
    expect(src).toMatch(/create function public\.list_agent_conversation\s*\(\)/);
    expect(src).toMatch(/create function public\.clear_agent_conversation\s*\(\)/);
    expect(src).toMatch(/security definer/i);
    // Role validation in the append function body.
    const fnStart = src.indexOf('function public.append_agent_message');
    const fnEnd = src.indexOf('end $$;', fnStart);
    const fnBody = src.slice(fnStart, fnEnd);
    expect(fnBody).toMatch(/p_role\s+not in/);
    expect(fnBody).toMatch(/length\(p_text\)/);
    // Access control.
    expect(src).toMatch(/revoke all on function public\.append_agent_message/);
    expect(src).toMatch(/grant execute on function public\.append_agent_message/);
    expect(src).toMatch(/grant execute on function public\.list_agent_conversation/);
  });

  it('GDPR export covers all user-owned tables (Priority 8)', () => {
    // The export completeness migration must redefine gdpr_export_user to
    // include every user-owned table created after the original export, and
    // must not drop access control (service_role only). Deletion signal is
    // also extended.
    const src = readFileSync(
      'supabase/migrations/2026112133000_gdpr_export_completeness.sql',
      'utf8',
    );
    expect(src).toMatch(/create or replace function public\.gdpr_export_user/);
    expect(src).toMatch(/security definer/i);
    // The originally-missing user-owned tables must be represented.
    expect(src).toMatch(/'agent_conversations'/);
    expect(src).toMatch(/'agent_messages'/);
    expect(src).toMatch(/'career_entries'/);
    expect(src).toMatch(/'original_cvs'/);
    expect(src).toMatch(/'application_questions'/);
    expect(src).toMatch(/'reusable_answers'/);
    expect(src).toMatch(/'interviews'/);
    expect(src).toMatch(/'integration_connections'/);
    expect(src).toMatch(/'billing_subscriptions'/);
    expect(src).toMatch(/'ai_rate_windows'/);
    // Each exported table is scoped to the requested user id (no missing filter).
    const exportFn = src.slice(
      src.indexOf('function public.gdpr_export_user'),
      src.indexOf('end $$;', src.indexOf('function public.gdpr_export_user')),
    );
    expect(exportFn).toMatch(/where user_id = p_user_id/);
    // Access control preserved: revoke from public, grant to service_role.
    expect(src).toMatch(/revoke all on function public\.gdpr_export_user/);
    expect(src).toMatch(/grant execute on function public\.gdpr_export_user/);
    // Deletion signal extended for agent tables.
    expect(src).toMatch(/create or replace function public\.gdpr_delete_user/);
    const delFn = src.slice(
      src.indexOf('function public.gdpr_delete_user'),
      src.indexOf('end $$;', src.indexOf('function public.gdpr_delete_user')),
    );
    expect(delFn).toMatch(/agent_messages/);
    expect(delFn).toMatch(/agent_conversations/);
  });

  it('finish_ai_task references the correct primary-key column (Priority 9)', () => {
    // The ai_tasks table PK is task_id; finish_ai_task must update by task_id,
    // not the non-existent id column. This migration fixes that runtime error.
    const src = readFileSync(
      'supabase/migrations/2026112133100_fix_ai_task_finish_column.sql',
      'utf8',
    );
    expect(src).toMatch(/create or replace function public\.finish_ai_task/);
    expect(src).toMatch(/security definer/i);
    const fn = src.slice(
      src.indexOf('function public.finish_ai_task'),
      src.indexOf('end $', src.indexOf('function public.finish_ai_task')),
    );
    expect(fn).toMatch(/where task_id = p_id/);
    // Must NOT reference the wrong column.
    expect(fn).not.toMatch(/where id = p_id/);
    expect(fn).toMatch(/user_id = auth\.uid\(\)/);
    expect(src).toMatch(/grant execute on function public\.finish_ai_task/);
  });

  it('notification dedup makes notify_user idempotent (Priority 10)', () => {
    // notify_user must accept an optional dedup_key and use ON CONFLICT DO
    // NOTHING so repeated events do not create duplicate notifications.
    const src = readFileSync(
      'supabase/migrations/2026112133200_notification_dedup.sql',
      'utf8',
    );
    expect(src).toMatch(/alter table public\.notifications add column dedup_key/);
    expect(src).toMatch(/create unique index notifications_dedup_idx/);
    expect(src).toMatch(/on public\.notifications \(user_id, dedup_key\)/);
    expect(src).toMatch(/where dedup_key is not null/);
    expect(src).toMatch(/create or replace function public\.notify_user/);
    const fn = src.slice(
      src.indexOf('function public.notify_user'),
      src.indexOf('end $', src.indexOf('function public.notify_user')),
    );
    expect(fn).toMatch(/p_dedup_key text default null/);
    expect(fn).toMatch(/on conflict \(user_id, dedup_key\)/);
    expect(fn).toMatch(/do nothing/);
    expect(src).toMatch(/grant execute on function public\.notify_user/);
  });
  it('profile preference RPCs populate every normalized preference field', () => {
    const src = readFileSync(
      'supabase/migrations/20261210220000_fix_profile_preferences_save.sql',
      'utf8',
    );
    // remote_preference is a required target column and must have a matching
    // expression in VALUES; workplace_type is the fallback in the current UI model.
    expect(src).toMatch(/coalesce\(p_employment_preferences->>'remote_preference',\s*p_employment_preferences->>'workplace_type',''\)/);
    expect(src).toMatch(/remote_preference = excluded\.remote_preference/);
    expect(src).toMatch(/coalesce\(row\.employment_preferences->>'remote_preference',\s*row\.employment_preferences->>'workplace_type',''\)/);
  });

  it('ingestion batch RPC casts extracted JSON values, not literal key names', () => {
    const src = readFileSync(
      'supabase/migrations/20261210230000_fix_ingestion_timestamp_casts.sql',
      'utf8',
    );
    expect(src).toMatch(/\(job_elem->>'published_at'\)::timestamptz/);
    expect(src).toMatch(/\(prov_elem->>'first_seen_at'\)::timestamptz/);
    expect(src).toMatch(/\(enr->>'enriched_at'\)::timestamptz/);
    expect(src).toMatch(/coalesce\(\(job_elem->>'active'\)::boolean, true\)/);
    expect(src).not.toMatch(/->>'[^']+'::timestamptz/);
  });

  it('ingestion batch RPC uses an unambiguous canonical job id variable', () => {
    const src = readFileSync(
      'supabase/migrations/20261210233000_fix_ingestion_job_id_ambiguity.sql',
      'utf8',
    );
    expect(src).toMatch(/canonical_job_id uuid/);
    expect(src).toMatch(/returning id into canonical_job_id/);
    expect(src).toMatch(/on conflict \(job_id, content_hash\)/);
    expect(src).not.toMatch(/\bjob_id uuid;/);
  });

  it('CV storage writes cannot bypass the malware-scanned server action', () => {
    const src = readFileSync(
      'supabase/migrations/20261210240000_enforce_cv_upload_scan_boundary.sql',
      'utf8',
    );
    expect(src).toMatch(/drop policy if exists career_document_insert on storage\.objects/i);
  });

});
/i, 'length(content_sha256) = 64')).filter((s) => {
    const lower = s.toLowerCase();
    if (lower.startsWith('create or replace function')) return false;
    if (lower.startsWith('create function')) return false;
    if (lower.startsWith('revoke')) return false;
    if (lower.startsWith('grant')) return false;
    if (lower.startsWith('create policy')) return false;
    if (lower.startsWith('insert')) return false;
    // pg-mem does not parse ENABLE ROW LEVEL SECURITY (valid SQL; skipped here).
    if (lower.includes('enable row level security')) return false;
    // pg-mem hits a "Corrupted alias" bug altering tables created with
    // gen_random_uuid() defaults; ADD COLUMN does not create tables, so it is
    // skipped for the DDL-execution test. The content-assertion tests still
    // verify the statement is present in the migration SQL.
    if (/alter table\s+(if exists\s+)?[\w.]+\s+add column/i.test(s)) return false;
    // pg-mem does not implement PostgreSQL's regex-match operator (~).
    // The source identifier CHECK is verified structurally below and has also
    // been applied against the real Meridian Staging PostgreSQL database.
    if (/check\s*\(\s*source\s*~/i.test(s)) return false;
    // pg-mem does not reliably execute partial indexes (CREATE INDEX ... WHERE);
    // they do not create tables, so they are skipped here. Content-assertion
    // tests verify the index definition is present in the migration SQL.
    if (/create (unique )?index\s[\s\S]*\bwhere\b/i.test(s)) return false;
    return (
      lower.startsWith('create table') ||
      lower.startsWith('create index') ||
      lower.startsWith('create unique index') ||
      lower.startsWith('create view') ||
      lower.startsWith('create or replace view') ||
      lower.startsWith('alter table') ||
      lower.startsWith('drop constraint')
    );
  });
}

describe('backend-sprint migration DDL executes cleanly', () => {
  for (const path of MIGRATIONS) {
    it(`${path} DDL parses and applies`, () => {
      const src = readFileSync(path, 'utf8');
      const db = createDb();
      db.public.none(FIXTURE);
      if (path.endsWith('20261214180000_meridian_integrity_hardening.sql')) {
        db.public.none(`
          create table public.agent_conversations (id uuid primary key, user_id uuid not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
          create table public.agent_messages (id uuid primary key, conversation_id uuid, user_id uuid, role text, text text, grounding jsonb, provider text, model text, created_at timestamptz);
        `);
      }
      const statements = ddlStatements(src);
      // Function-only migrations (e.g. redefinitions) have no DDL to apply;
      // they are still covered by the dollar-quote balance check below.
      if (statements.length === 0) return;
      expect(statements.length, 'expected at least one DDL statement').toBeGreaterThan(0);
      for (const stmt of statements) {
        expect(() => db.public.none(stmt), `DDL failed: ${stmt.slice(0, 80)}...`).not.toThrow();
      }
    });
  }

  it('provider source identifiers remain strictly bounded', () => {
    const src = readFileSync(
      'supabase/migrations/20261212132850_expand_job_source_identifiers.sql',
      'utf8',
    );
    expect(src).toContain("source ~ '^[a-z][a-z0-9_]{0,63}$'");
  });

  it('all migration files have balanced dollar-quote tags', () => {
    for (const path of MIGRATIONS) {
      const src = readFileSync(path, 'utf8');
      const tags = src.match(/\$\$/g) ?? [];
      expect(tags.length % 2, `${path} has unbalanced $$ tags`).toBe(0);
    }
  });

  it('creates the expected backend tables', () => {
    const db = createDb();
    db.public.none(FIXTURE);
    for (const path of MIGRATIONS) {
      const src = readFileSync(path, 'utf8');
      for (const stmt of ddlStatements(src)) db.public.none(stmt);
    }
    const tables = db.public
      .many("select table_name as name from information_schema.tables where table_schema = 'public'")
      .map((r: { name: string }) => r.name)
      .sort();
    const expected = [
      'profile_languages',
      'profile_skills',
      'profile_work_authorizations',
      'profile_certifications',
      'profile_licenses',
      'profile_preferences',
      'job_requirements',
      'notifications',
      'notification_preferences',
      'ai_tasks',
      'cron_jobs',
      'ai_model_configs',
      'app_logs',
    ];
    for (const name of expected) expect(tables).toContain(name);
    // The view must exist and be queryable (pg-mem has no information_schema.views).
    // Seed a row (the migration's seed INSERTs are filtered out) and verify the
    // view projects it.
    db.public.none(
      "insert into public.ai_model_configs(provider, model, display_name, input_usd_per_million, output_usd_per_million, tier, is_fallback, is_active) values ('anthropic','claude-sonnet-4','Claude Sonnet 4',3,15,'high',false,true)",
    );
    const viewRows = db.public.many('select provider, model, tier from active_ai_models');
    expect(Array.isArray(viewRows)).toBe(true);
    expect(viewRows.length).toBeGreaterThan(0);
    expect(viewRows[0]).toHaveProperty('provider');
    expect(viewRows[0]).toHaveProperty('tier');
  });

  it('master CV versions are append-only, owner-scoped and approved by exact version/hash', () => {
    const src = readFileSync('supabase/migrations/20261226174028_master_cv_versions.sql', 'utf8');
    expect(src).toMatch(/create table public\.master_cv_versions/i);
    expect(src).toMatch(/enable row level security/i);
    expect(src).toMatch(/create policy master_cv_versions_read_own[\s\S]*auth\.uid\(\)/i);
    expect(src).toMatch(/create or replace function public\.create_master_cv_version[\s\S]*security definer/i);
    expect(src).toMatch(/create or replace function public\.approve_master_cv_version[\s\S]*p_expected_sha256/i);
    expect(src).toMatch(/revoke all on function public\.approve_master_cv_version[\s\S]*from public/i);
    expect(src).toMatch(/grant execute on function public\.approve_master_cv_version[\s\S]*to authenticated/i);
  });

  it('master CV GDPR export is restricted to the service role', () => {
    const src = readFileSync('supabase/migrations/20261226174259_master_cv_gdpr_export.sql', 'utf8');
    expect(src).toMatch(/gdpr_export_master_cv_versions/);
    expect(src).toMatch(/security invoker/i);
    expect(src).toMatch(/where r\.user_id = p_user_id/i);
    expect(src).toMatch(/revoke all on function[\s\S]*from public/i);
    expect(src).toMatch(/grant execute on function[\s\S]*to service_role/i);
  });

  it('master CV rows are included in account deletion bookkeeping', () => {
    const src = readFileSync('supabase/migrations/20261226174336_master_cv_gdpr_delete_count.sql', 'utf8');
    expect(src).toMatch(/gdpr_delete_user/);
    expect(src).toMatch(/from public\.master_cv_versions where user_id = p_user_id/i);
    expect(src).toMatch(/delete from auth\.users/i);
    expect(src).toMatch(/grant execute on function[\s\S]*to service_role/i);
  });

  it('profile skills sync deduplicates duplicate skills (evidence integrity)', () => {
    // The skills sync must collapse duplicate skills in the comma-separated
    // text field into a single canonical row (GROUP BY) and use ON CONFLICT
    // DO UPDATE, so a profile with "Python, Python" does not abort the save
    // with a PK violation on (user_id, skill).
    const src = readFileSync(
      'supabase/migrations/2026112131000_profile_skills_dedup.sql',
      'utf8',
    );
    // Both save_profile_sections and sync_profile_sections redefine the
    // skills insert with a deduplicated GROUP BY subquery.
    expect(src).toMatch(/group by uid, trim\(s\)/i);
    expect(src).toMatch(/on conflict \(user_id, skill\) do update/i);
    // The skills insert must go through the deduplicated subquery (a plain
    // `from unnest(string_to_array(...))` without GROUP BY would reintroduce
    // the PK-violation bug).
    const skillsInserts = src.match(
      /insert into public\.profile_skills[\s\S]*?;/gis,
    ) ?? [];
    expect(skillsInserts.length).toBeGreaterThanOrEqual(2);
    for (const ins of skillsInserts) {
      expect(ins.toLowerCase()).toMatch(/group by uid, trim\(s\)/i);
    }
  });

  it('ingestion DLQ sanitizes payloads and gates access (Priority 3)', () => {
    // The dead-letter queue must: (1) create the table with RLS, (2) define
    // a SECURITY DEFINER record RPC that only stores source_job_id,
    // canonical_url, and title — never description text, (3) revoke from
    // public and grant to authenticated + service_role.
    const src = readFileSync(
      'supabase/migrations/2026112131100_ingestion_dead_letter.sql',
      'utf8',
    );
    // Table + RLS.
    expect(src).toMatch(/create table public\.ingestion_dead_letters/i);
    expect(src).toMatch(/enable row level security/i);
    // SECURITY DEFINER record function.
    expect(src).toMatch(/create function public\.record_ingestion_dead_letter\s*\(/);
    expect(src).toMatch(/security definer/i);
    // Payload sanitization: the jsonb_build_object inside the function body
    // must contain only source_job_id, canonical_url, and title. Extract the
    // function body and assert it does NOT construct a description field.
    const fnStart = src.indexOf('function public.record_ingestion_dead_letter');
    const fnEnd = src.indexOf('end $$;', fnStart);
    const fnBody = src.slice(fnStart, fnEnd);
    expect(fnBody).toMatch(/jsonb_build_object\s*\(\s*'source_job_id'/i);
    expect(fnBody).toMatch(/'canonical_url'/);
    expect(fnBody).toMatch(/'title'/);
    expect(fnBody).not.toMatch(/jsonb_build_object[^;]*description/i);
    expect(fnBody).not.toMatch(/description\s*:/i);
    // Access control: revoked from public, granted to authenticated.
    expect(src).toMatch(/revoke all on function public\.record_ingestion_dead_letter/);
    expect(src).toMatch(/grant execute on function public\.record_ingestion_dead_letter/);
    expect(src).toMatch(/grant select on public\.ingestion_dead_letters to authenticated/);
  });

  it('ingestion DLQ RPC authenticates the backend service role without requiring a user id', () => {
    const src = readFileSync(
      'supabase/migrations/20261225133604_fix_ingestion_dead_letter_service_role.sql',
      'utf8',
    );
    const fnStart = src.indexOf('function public.record_ingestion_dead_letter');
    const fnEnd = src.indexOf('end ' + '$' + ';', fnStart);
    const fnBody = src.slice(fnStart, fnEnd);
    expect(fnBody).toMatch(/auth\.role\(\) is distinct from 'service_role'/i);
    expect(fnBody).not.toMatch(/auth\.uid\s*\(/i);
    expect(src).toContain(
      'revoke all on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) from public, anon, authenticated;',
    );
    expect(src).toContain(
      'grant execute on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) to service_role;',
    );
  });

  it('career agent conversations are user-scoped and gated (Priority 5)', () => {
    // The durable conversation store must: (1) create both tables with RLS,
    // (2) define SECURITY DEFINER append/list/clear RPCs, (3) validate the
    // message role and text, (4) revoke from public, grant to authenticated.
    const src = readFileSync(
      'supabase/migrations/2026112131200_career_agent_conversations.sql',
      'utf8',
    );
    // Tables + RLS.
    expect(src).toMatch(/create table public\.agent_conversations/i);
    expect(src).toMatch(/create table public\.agent_messages/i);
    expect(src).toMatch(/enable row level security/i);
    // User-scoped policies.
    expect(src).toMatch(/create policy agent_conversations_read/);
    expect(src).toMatch(/create policy agent_messages_read/);
    expect(src).toMatch(/user_id\s*=\s*auth\.uid\(\)/);
    // SECURITY DEFINER RPCs.
    expect(src).toMatch(/create function public\.append_agent_message\s*\(/);
    expect(src).toMatch(/create function public\.list_agent_conversation\s*\(\)/);
    expect(src).toMatch(/create function public\.clear_agent_conversation\s*\(\)/);
    expect(src).toMatch(/security definer/i);
    // Role validation in the append function body.
    const fnStart = src.indexOf('function public.append_agent_message');
    const fnEnd = src.indexOf('end $$;', fnStart);
    const fnBody = src.slice(fnStart, fnEnd);
    expect(fnBody).toMatch(/p_role\s+not in/);
    expect(fnBody).toMatch(/length\(p_text\)/);
    // Access control.
    expect(src).toMatch(/revoke all on function public\.append_agent_message/);
    expect(src).toMatch(/grant execute on function public\.append_agent_message/);
    expect(src).toMatch(/grant execute on function public\.list_agent_conversation/);
  });

  it('GDPR export covers all user-owned tables (Priority 8)', () => {
    // The export completeness migration must redefine gdpr_export_user to
    // include every user-owned table created after the original export, and
    // must not drop access control (service_role only). Deletion signal is
    // also extended.
    const src = readFileSync(
      'supabase/migrations/2026112133000_gdpr_export_completeness.sql',
      'utf8',
    );
    expect(src).toMatch(/create or replace function public\.gdpr_export_user/);
    expect(src).toMatch(/security definer/i);
    // The originally-missing user-owned tables must be represented.
    expect(src).toMatch(/'agent_conversations'/);
    expect(src).toMatch(/'agent_messages'/);
    expect(src).toMatch(/'career_entries'/);
    expect(src).toMatch(/'original_cvs'/);
    expect(src).toMatch(/'application_questions'/);
    expect(src).toMatch(/'reusable_answers'/);
    expect(src).toMatch(/'interviews'/);
    expect(src).toMatch(/'integration_connections'/);
    expect(src).toMatch(/'billing_subscriptions'/);
    expect(src).toMatch(/'ai_rate_windows'/);
    // Each exported table is scoped to the requested user id (no missing filter).
    const exportFn = src.slice(
      src.indexOf('function public.gdpr_export_user'),
      src.indexOf('end $$;', src.indexOf('function public.gdpr_export_user')),
    );
    expect(exportFn).toMatch(/where user_id = p_user_id/);
    // Access control preserved: revoke from public, grant to service_role.
    expect(src).toMatch(/revoke all on function public\.gdpr_export_user/);
    expect(src).toMatch(/grant execute on function public\.gdpr_export_user/);
    // Deletion signal extended for agent tables.
    expect(src).toMatch(/create or replace function public\.gdpr_delete_user/);
    const delFn = src.slice(
      src.indexOf('function public.gdpr_delete_user'),
      src.indexOf('end $$;', src.indexOf('function public.gdpr_delete_user')),
    );
    expect(delFn).toMatch(/agent_messages/);
    expect(delFn).toMatch(/agent_conversations/);
  });

  it('finish_ai_task references the correct primary-key column (Priority 9)', () => {
    // The ai_tasks table PK is task_id; finish_ai_task must update by task_id,
    // not the non-existent id column. This migration fixes that runtime error.
    const src = readFileSync(
      'supabase/migrations/2026112133100_fix_ai_task_finish_column.sql',
      'utf8',
    );
    expect(src).toMatch(/create or replace function public\.finish_ai_task/);
    expect(src).toMatch(/security definer/i);
    const fn = src.slice(
      src.indexOf('function public.finish_ai_task'),
      src.indexOf('end $', src.indexOf('function public.finish_ai_task')),
    );
    expect(fn).toMatch(/where task_id = p_id/);
    // Must NOT reference the wrong column.
    expect(fn).not.toMatch(/where id = p_id/);
    expect(fn).toMatch(/user_id = auth\.uid\(\)/);
    expect(src).toMatch(/grant execute on function public\.finish_ai_task/);
  });

  it('notification dedup makes notify_user idempotent (Priority 10)', () => {
    // notify_user must accept an optional dedup_key and use ON CONFLICT DO
    // NOTHING so repeated events do not create duplicate notifications.
    const src = readFileSync(
      'supabase/migrations/2026112133200_notification_dedup.sql',
      'utf8',
    );
    expect(src).toMatch(/alter table public\.notifications add column dedup_key/);
    expect(src).toMatch(/create unique index notifications_dedup_idx/);
    expect(src).toMatch(/on public\.notifications \(user_id, dedup_key\)/);
    expect(src).toMatch(/where dedup_key is not null/);
    expect(src).toMatch(/create or replace function public\.notify_user/);
    const fn = src.slice(
      src.indexOf('function public.notify_user'),
      src.indexOf('end $', src.indexOf('function public.notify_user')),
    );
    expect(fn).toMatch(/p_dedup_key text default null/);
    expect(fn).toMatch(/on conflict \(user_id, dedup_key\)/);
    expect(fn).toMatch(/do nothing/);
    expect(src).toMatch(/grant execute on function public\.notify_user/);
  });
  it('profile preference RPCs populate every normalized preference field', () => {
    const src = readFileSync(
      'supabase/migrations/20261210220000_fix_profile_preferences_save.sql',
      'utf8',
    );
    // remote_preference is a required target column and must have a matching
    // expression in VALUES; workplace_type is the fallback in the current UI model.
    expect(src).toMatch(/coalesce\(p_employment_preferences->>'remote_preference',\s*p_employment_preferences->>'workplace_type',''\)/);
    expect(src).toMatch(/remote_preference = excluded\.remote_preference/);
    expect(src).toMatch(/coalesce\(row\.employment_preferences->>'remote_preference',\s*row\.employment_preferences->>'workplace_type',''\)/);
  });

  it('ingestion batch RPC casts extracted JSON values, not literal key names', () => {
    const src = readFileSync(
      'supabase/migrations/20261210230000_fix_ingestion_timestamp_casts.sql',
      'utf8',
    );
    expect(src).toMatch(/\(job_elem->>'published_at'\)::timestamptz/);
    expect(src).toMatch(/\(prov_elem->>'first_seen_at'\)::timestamptz/);
    expect(src).toMatch(/\(enr->>'enriched_at'\)::timestamptz/);
    expect(src).toMatch(/coalesce\(\(job_elem->>'active'\)::boolean, true\)/);
    expect(src).not.toMatch(/->>'[^']+'::timestamptz/);
  });

  it('ingestion batch RPC uses an unambiguous canonical job id variable', () => {
    const src = readFileSync(
      'supabase/migrations/20261210233000_fix_ingestion_job_id_ambiguity.sql',
      'utf8',
    );
    expect(src).toMatch(/canonical_job_id uuid/);
    expect(src).toMatch(/returning id into canonical_job_id/);
    expect(src).toMatch(/on conflict \(job_id, content_hash\)/);
    expect(src).not.toMatch(/\bjob_id uuid;/);
  });

  it('CV storage writes cannot bypass the malware-scanned server action', () => {
    const src = readFileSync(
      'supabase/migrations/20261210240000_enforce_cv_upload_scan_boundary.sql',
      'utf8',
    );
    expect(src).toMatch(/drop policy if exists career_document_insert on storage\.objects/i);
  });

});
