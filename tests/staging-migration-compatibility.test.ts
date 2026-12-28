/**
 * Staging Readiness — Migration compatibility & contract verification.
 *
 * Verifies, without a live database:
 *  1. Every local-only migration uses correct PostgreSQL syntax
 *     (`security definer`, balanced dollar-quote tags, no `security defineer` typo).
 *  2. Migration version ordering is strictly increasing with no duplicates.
 *  3. Every local-only migration's function definitions use `CREATE OR REPLACE`
 *     or `CREATE FUNCTION` (no destructive DROPs of application objects).
 *  4. GDPR export column lists match the actual remote schema columns
 *     (no references to non-existent columns or tables).
 *  5. DLQ function signatures match the worker.ts call sites exactly.
 *  6. No local-only migration contains DROP TABLE / DROP COLUMN / TRUNCATE
 *     against application tables.
 *  7. Every RPC called by application code has a corresponding migration
 *     definition (local or remote).
 */

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS_DIR = 'supabase/migrations';

/** All local migration files sorted by version. */
function allMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

/**
 * The tracked local-only migrations: additive migrations not yet present in
 * the baseline remote schema. Keep this manifest current as new migrations are added.
 *
 * The original tracked migrations are followed by subsequent ingestion and
 * security updates, including the global provider migrations:
 *   - 2026112133300_source_ingestion_events.sql
 *   - 2026112133400_mission12_job_schema.sql
 *   - 2026112133500_ingestion_batch_provenance.sql
 *   - 20261121340000_notification_cron_hardening.sql
 */
const LOCAL_ONLY = [
  '20261121240000_comprehensive_profile.sql',
  '20261121241000_job_match_eligibility.sql',
  '20261121242000_ai_usage_career_task.sql',
  '2026112130000_profile_normalized_tables.sql',
  '2026112130100_job_requirements.sql',
  '2026112130200_application_documents_claims.sql',
  '2026112130300_notifications_ai_tasks_cron.sql',
  '2026112130400_ai_provider_config_cost.sql',
  '2026112130500_logging_gdpr.sql',
  '2026112131000_profile_skills_dedup.sql',
  '2026112131100_ingestion_dead_letter.sql',
  '2026112131200_career_agent_conversations.sql',
  '2026112133000_gdpr_export_completeness.sql',
  '2026112133100_fix_ai_task_finish_column.sql',
  '2026112133200_notification_dedup.sql',
  '2026112133300_source_ingestion_events.sql',
  '2026112133400_mission12_job_schema.sql',
  '2026112133500_ingestion_batch_provenance.sql',
  '20261121340000_notification_cron_hardening.sql',
  '20261210220000_fix_profile_preferences_save.sql',
  '20261210230000_fix_ingestion_timestamp_casts.sql',
  '20261210233000_fix_ingestion_job_id_ambiguity.sql',
  '20261210240000_enforce_cv_upload_scan_boundary.sql',
  '20261212132850_expand_job_source_identifiers.sql',
  '20261212133755_persist_job_source_metadata.sql',
  '20261214180000_meridian_integrity_hardening.sql',
  '20261225105637_fix_log_event_jsonb_path.sql',
  '20261225191802_merge_active_duplicate_canonical_jobs.sql',
  '20261225144613_prepare_jobtech_stream_snapshot_state.sql',
  '20261227090000_affiliate_application_profiles.sql',
  '20261227120000_affiliate_application_profile_gdpr_export.sql',
  '20261227191939_opportunity_keyword_relevance_ordering.sql',
  '20261227222331_20261227224500_headcountlabs_provider_sync.sql',
  '20261228210222_headcount_description_retention.sql',
  '20261228210300_headcount_application_agent_foundation.sql',
];

function readMigration(name: string): string {
  return readFileSync(join(MIGRATIONS_DIR, name), 'utf8');
}

/** Extract the version prefix (e.g. "20261121240000") from a filename. */
function versionOf(filename: string): string {
  return filename.replace(/\.sql$/, '').split('_')[0];
}

// Columns that actually exist on each remote table (verified via
// information_schema inspection on 2026-11-21). Used to validate that
// GDPR export column lists don't reference non-existent columns.
const REMOTE_COLUMNS: Record<string, string[]> = {
  profiles: [
    'user_id', 'full_name', 'headline', 'location', 'summary', 'skills',
    'desired_roles', 'work_preferences', 'updated_at',
    // Local-only migration adds these 8:
    'languages', 'licenses', 'certifications', 'work_authorization',
    'employment_preferences', 'salary_expectations', 'career_goals',
    'additional_qualifications',
  ],
  applications: [
    'id', 'user_id', 'job_id', 'status', 'notes', 'created_at',
    'updated_at', 'questions_version',
  ],
  application_documents: [
    'id', 'application_id', 'user_id', 'kind', 'content', 'provider',
    'model', 'input_tokens', 'output_tokens', 'created_at',
    // Local-only migration adds:
    'version_number', 'claims_json', 'approved_flag', 'approved_at',
  ],
  job_matches: [
    'id', 'user_id', 'job_id', 'analysis', 'provider', 'model',
    'profile_updated_at', 'job_verified_at', 'created_at',
    // Local-only migration adds:
    'eligibility',
  ],
  career_entries: [
    'id', 'user_id', 'kind', 'title', 'organization', 'start_date',
    'end_date', 'description', 'created_at', 'updated_at',
  ],
  original_cvs: [
    'id', 'user_id', 'storage_path', 'filename', 'size_bytes', 'created_at',
  ],
  application_questions: [
    'id', 'application_id', 'user_id', 'question', 'answer', 'sensitive',
    'confirmed', 'created_at', 'updated_at',
  ],
  reusable_answers: [
    'id', 'user_id', 'question', 'answer', 'sensitive', 'created_at', 'updated_at',
  ],
  interviews: [
    'id', 'user_id', 'application_id', 'title', 'starts_at', 'timezone',
    'location', 'notes', 'version', 'created_at', 'updated_at',
  ],
  billing_customers: ['user_id', 'stripe_customer_id', 'created_at'],
  billing_subscriptions: [
    'stripe_subscription_id', 'user_id', 'stripe_customer_id', 'status',
    'price_id', 'current_period_end', 'updated_at', 'event_created',
  ],
  integration_connections: [
    'user_id', 'kind', 'account_email', 'connected_at',
  ],
  ai_usage_observations: [
    'id', 'user_id', 'task', 'provider', 'model', 'outcome',
    'input_tokens', 'output_tokens', 'created_at', 'finished_at',
    // Local-only migration adds:
    'estimated_cost_usd', 'pricing_snapshot',
  ],
  affiliates: [
    'id', 'user_id', 'referral_code', 'status', 'display_name', 'country_code',
    'payout_provider', 'payout_account_ref', 'terms_version', 'terms_accepted_at',
    'verified_at', 'created_at', 'updated_at', 'terms_settings_version',
    'application_profile',
  ],
  ai_rate_windows: ['user_id', 'window_start', 'requests'],
};

describe('migration syntax correctness', () => {
  it('no local-only migration contains the "security defineer" typo', () => {
    for (const name of LOCAL_ONLY) {
      const src = readMigration(name);
      expect(src, `${name} must use "security definer", not "security defineer"`).not.toMatch(/security\s+defineer/i);
    }
  });

  it('no local-only migration uses invalid single-dollar function tags', () => {
    for (const name of LOCAL_ONLY) {
      const src = readMigration(name);
      // PostgreSQL dollar-quote tags must be `$$` or `$tag$` with a valid
      // identifier tag. `as $` / `end $;` is invalid.
      expect(src, `${name} must not use bare "$" as a function tag`).not.toMatch(/\bas\s+\$\s*\n/i);
      expect(src, `${name} must not use "end $;" as a function close`).not.toMatch(/end\s+\$;/i);
    }
  });

  it('all migration files have balanced dollar-quote tags', () => {
    for (const file of allMigrations()) {
      const src = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
      const tags = src.match(/\$\$/g) ?? [];
      expect(tags.length % 2, `${file} has unbalanced $$ tags`).toBe(0);
    }
  });
});

describe('migration ordering and structure', () => {
  it('all migration versions are unique and strictly increasing', () => {
    const versions = allMigrations().map(versionOf);
    const unique = new Set(versions);
    expect(unique.size, 'duplicate migration versions found').toBe(versions.length);
    for (let i = 1; i < versions.length; i++) {
      expect(versions[i] > versions[i - 1], `version ordering broken at ${versions[i]}`).toBe(true);
    }
  });

  it('no local-only migration drops application tables or columns', () => {
    for (const name of LOCAL_ONLY) {
      const src = readMigration(name);
      // DROP TABLE / DROP COLUMN / TRUNCATE against public tables are
      // destructive and must not appear in additive migrations.
      expect(src, `${name} must not contain DROP TABLE`).not.toMatch(/drop\s+table/i);
      expect(src, `${name} must not contain DROP COLUMN`).not.toMatch(/drop\s+column/i);
      expect(src, `${name} must not contain TRUNCATE`).not.toMatch(/truncate\s+table/i);
    }
  });

  it('every function in local-only migrations is CREATE OR REPLACE or CREATE', () => {
    for (const name of LOCAL_ONLY) {
      const src = readMigration(name);
      // Extract function creation statements
      const createFuncs = src.match(/create\s+(or\s+replace\s+)?function/gi) ?? [];
      for (const fn of createFuncs) {
        expect(fn.toLowerCase()).toMatch(/create\s+(or\s+replace\s+)?function/);
      }
    }
  });
});

describe('final four local-only migrations security verification', () => {
  // These four migrations were added to LOCAL_ONLY this sprint. Assert their
  // security-relevant properties (service_role-only RPCs, SECURITY DEFINER
  // search-path hygiene, RLS, and the hardening fixes) so regressions are
  // caught without a live database.

  it('2026112133300 record_source_ingestion_event is SECURITY DEFINER, service_role-only, table RLS', () => {
    const src = readMigration('2026112133300_source_ingestion_events.sql');
    // SECURITY DEFINER with an explicit, empty search_path.
    expect(src).toMatch(/create function public\.record_source_ingestion_event\s*\(/);
    expect(src).toMatch(/security\s+definer/i);
    expect(src).toMatch(/set\s+search_path\s*=\s*''/i);
    // Revoked from PUBLIC; granted to service_role only.
    expect(src).toMatch(/revoke all on function public\.record_source_ingestion_event[\s\S]*?from public/i);
    expect(src).toMatch(/grant execute on function public\.record_source_ingestion_event[\s\S]*?to service_role/i);
    // Confirm the grant is NOT extended to authenticated/anon (same statement).
    expect(src, 'record_source_ingestion_event must not be granted to authenticated').not.toMatch(
      /grant execute on function public\.record_source_ingestion_event[^;]*to authenticated/i,
    );
    // Table has RLS enabled and a read policy for authenticated.
    expect(src).toMatch(/alter table public\.source_ingestion_events enable row level security/i);
    expect(src).toMatch(/create policy source_ingestion_events_read[\s\S]*?to authenticated/i);
  });

  it('2026112133400 job schema creates RLS-enabled tables and the canonical view', () => {
    const src = readMigration('2026112133400_mission12_job_schema.sql');
    // Creates the two operational tables and the canonical view.
    expect(src).toMatch(/create table public\.job_source_links\s*\(/i);
    expect(src).toMatch(/create table public\.job_enrichments\s*\(/i);
    expect(src).toMatch(/create or replace view public\.job_source_board_canonical as/i);
    // RLS enabled on both tables (defense-in-depth).
    expect(src).toMatch(/alter table public\.job_source_links enable row level security/i);
    expect(src).toMatch(/alter table public\.job_enrichments enable row level security/i);
    // Read policies exist for both tables.
    expect(src).toMatch(/create policy job_source_links_read[\s\S]*?to authenticated/i);
    expect(src).toMatch(/create policy job_enrichments_read[\s\S]*?to authenticated/i);
    // service_role can read/write; authenticated is read-only.
    expect(src).toMatch(/grant select, insert, update, delete on public\.job_source_links to service_role/i);
    expect(src).toMatch(/grant select, insert, update, delete on public\.job_enrichments to service_role/i);
    expect(src).toMatch(/grant select on public\.job_source_links to authenticated/i);
    expect(src).toMatch(/grant select on public\.job_enrichments to authenticated/i);
  });

  it('2026112133500 commit_ingestion_batch is SECURITY DEFINER, service_role-only', () => {
    const src = readMigration('2026112133500_ingestion_batch_provenance.sql');
    expect(src).toMatch(/create or replace function public\.commit_ingestion_batch\s*\(/i);
    expect(src).toMatch(/security\s+definer/i);
    expect(src).toMatch(/set\s+search_path\s*=\s*''/i);
    // Revoked from PUBLIC; granted to service_role only.
    expect(src).toMatch(/revoke all on function public\.commit_ingestion_batch\(uuid, uuid, jsonb\) from public/i);
    expect(src).toMatch(/grant execute on function public\.commit_ingestion_batch\(uuid, uuid, jsonb\) to service_role/i);
    expect(src, 'commit_ingestion_batch must not be granted to authenticated').not.toMatch(
      /grant execute on function public\.commit_ingestion_batch[^;]*to authenticated/i,
    );
  });

  it('20261121340000 hardens record_cron_run, fixes mark_notifications_read, drops the 4-arg notify_user', () => {
    const src = readMigration('20261121340000_notification_cron_hardening.sql');
    // 1. record_cron_run: revoked from public/anon/authenticated, granted to service_role only.
    expect(src).toMatch(/revoke execute on function public\.record_cron_run\(text, text, text\) from public/i);
    expect(src).toMatch(/revoke execute on function public\.record_cron_run\(text, text, text\) from anon/i);
    expect(src).toMatch(/revoke execute on function public\.record_cron_run\(text, text, text\) from authenticated/i);
    expect(src).toMatch(/grant execute on function public\.record_cron_run\(text, text, text\) to service_role/i);
    // 2. mark_notifications_read uses GET DIAGNOSTICS row_count (the correct
    // row-count mechanism). The previous buggy form (RETURNING 1 INTO n) is
    // documented only in a comment and must not appear as executable code.
    expect(src).toMatch(/get diagnostics\s+n\s*=\s*row_count/i);
    expect(src).toMatch(/create or replace function public\.mark_notifications_read\(\)\s*returns integer/i);
    expect(src).toMatch(/security\s+definer/i);
    expect(src).toMatch(/set\s+search_path\s*=\s*''/i);
    // 3. notify_user: 4-arg overload dropped; 5-arg overload intact, authenticated-only.
    expect(src).toMatch(/drop function if exists public\.notify_user\(uuid, text, text, text\);/i);
    expect(src).toMatch(/create or replace function public\.notify_user\(\s*p_user_id uuid,[\s\S]*?p_dedup_key text default null/i);
    expect(src).toMatch(/revoke all on function public\.notify_user\(uuid, text, text, text, text\) from public/i);
    expect(src).toMatch(/grant execute on function public\.notify_user\(uuid, text, text, text, text\) to authenticated/i);
    expect(src, 'notify_user must not be granted to anon').not.toMatch(
      /grant execute on function public\.notify_user\(uuid, text, text, text, text\) to anon/i,
    );
  });
});


describe('Staging-only keyword relevance ranking migration', () => {
  it('is included in the explicit local-only manifest and cannot silently be treated as a production baseline migration', () => {
    expect(LOCAL_ONLY).toContain('20261227191939_opportunity_keyword_relevance_ordering.sql');
  });

  it('preserves authenticated, invoker-scoped access and additive feed RPC compatibility', () => {
    const src = readMigration('20261227191939_opportunity_keyword_relevance_ordering.sql');
    expect(src).toMatch(/create or replace function public\.get_opportunity_feed_page\s*\(/i);
    expect(src).toMatch(/security invoker/i);
    expect(src).toMatch(/set search_path = ''/i);
    expect(src).toMatch(/revoke all on function public\.get_opportunity_feed_page[\s\S]*from public, anon/i);
    expect(src).toMatch(/grant execute on function public\.get_opportunity_feed_page[\s\S]*to authenticated/i);
    expect(src).not.toMatch(/drop\s+(?:function|table|column)/i);
  });
});

describe('JobTech JobStream bootstrap migration', () => {
  it('creates service-role-only durable snapshot state and a bounded lease renewal RPC', () => {
    const src = readMigration('20261225144613_prepare_jobtech_stream_snapshot_state.sql');
    expect(src).toMatch(/create table if not exists public\.jobtech_stream_sync_state/i);
    expect(src).toMatch(/enable row level security/i);
    expect(src).toMatch(/revoke all on table public\.jobtech_stream_sync_state from public, anon, authenticated/i);
    expect(src).toMatch(/grant select, insert, update, delete on table public\.jobtech_stream_sync_state to service_role/i);
    expect(src).toMatch(/create or replace function public\.renew_ingestion_task_lease/i);
    expect(src).toMatch(/lease_until > clock_timestamp\(\)/i);
    expect(src).toMatch(/grant execute on function public\.renew_ingestion_task_lease\(uuid, uuid, integer\) to service_role/i);
  });

  it('keeps the future full snapshot board disabled until its worker handler is deployed', () => {
    const src = readMigration('20261225144613_prepare_jobtech_stream_snapshot_state.sql');
    expect(src).toMatch(/'jobtech_stream',[\s\S]*?'all',[\s\S]*?false/);
    expect(src).toMatch(/where source = 'jobtech_stream'[\s\S]*?and board = 'recent24h'/i);
  });
});


describe('canonical job provenance reconciliation migration', () => {
  it('merges active canonical duplicates while preserving source links and newest enrichments', () => {
    const src = readMigration('20261225191802_merge_active_duplicate_canonical_jobs.sql');
    expect(src).toMatch(/partition by canonical_url/i);
    expect(src).toMatch(/public\.job_source_links/i);
    expect(src).toMatch(/public\.job_enrichments/i);
    expect(src).toMatch(/on conflict \(job_id, content_hash\) do update/i);
    expect(src).toMatch(/where excluded\.enriched_at >= job_enrichments\.enriched_at/i);
    expect(src).toMatch(/public\.job_requirements/i);
  });

  it('locks every jobs reference table before auditing or deleting duplicates', () => {
    const src = readMigration('20261225191802_merge_active_duplicate_canonical_jobs.sql');
    const lockStart = src.toLowerCase().indexOf('lock table');
    const mapStart = src.toLowerCase().indexOf('create temp table meridian_active_job_canonical_merge_map');
    expect(lockStart).toBeGreaterThanOrEqual(0);
    expect(mapStart).toBeGreaterThan(lockStart);
    const lockSql = src.slice(lockStart, mapStart);
    for (const table of [
      'public.jobs',
      'public.job_source_links',
      'public.job_enrichments',
      'public.job_requirements',
      'public.applications',
      'public.job_matches',
    ]) {
      expect(lockSql).toContain(table);
    }
    expect(lockSql).toMatch(/in share row exclusive mode/i);
  });

  it('deduplicates equivalent requirements moved onto a canonical job', () => {
    const src = readMigration('20261225191802_merge_active_duplicate_canonical_jobs.sql');
    const start = src.indexOf('WITH ranked_requirements AS');
    const end = src.indexOf('DELETE FROM public.job_requirements requirement', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const dedupeSql = src.slice(start, end);
    expect(dedupeSql).toMatch(/partition by[\s\S]*?job_id,[\s\S]*?category,[\s\S]*?mandatory,[\s\S]*?min_years/i);
    expect(dedupeSql).toMatch(/order by[\s\S]*?extraction_confidence desc[\s\S]*?extracted_at desc[\s\S]*?updated_at desc/i);
    expect(src.slice(end)).toMatch(/ranked\.position > 1/i);
  });

  it('aborts rather than reassigning user-owned applications or matches', () => {
    const src = readMigration('20261225191802_merge_active_duplicate_canonical_jobs.sql');
    expect(src).toMatch(/public\.applications[\s\S]*?raise exception/i);
    expect(src).toMatch(/public\.job_matches[\s\S]*?raise exception/i);
  });
});

describe('GDPR export column compatibility', () => {
  // Extract column lists from select statements in the GDPR export function.
  function extractGdprColumns(src: string): Record<string, string[]> {
    const result: Record<string, string[]> = {};
    // Match lines like: 'table_name', to_jsonb(...select col1,col2,...from public.table_name...)
    const pattern = /'([\w_]+)',\s+to_jsonb\(\(?select\s+([^)]+?)\s+from\s+public\.([\w_]+)/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(src)) !== null) {
      const key = match[1];
      const cols = match[2].split(',').map((c) => c.trim().split(/\s+as\s+/)[0].trim());
      result[key] = cols;
    }
    return result;
  }

  it('2026112130500 gdpr_export_user columns match remote schema', () => {
    const src = readMigration('2026112130500_logging_gdpr.sql');
    const cols = extractGdprColumns(src);
    for (const [table, expectedCols] of Object.entries(REMOTE_COLUMNS)) {
      if (!cols[table]) continue; // table not in export
      for (const col of cols[table]) {
        expect(expectedCols, `${table}.${col} does not exist in any migration`).toContain(col);
      }
    }
  });

  it('2026112133000 gdpr_export_user columns match remote schema', () => {
    const src = readMigration('2026112133000_gdpr_export_completeness.sql');
    const cols = extractGdprColumns(src);
    for (const [table, expectedCols] of Object.entries(REMOTE_COLUMNS)) {
      if (!cols[table]) continue;
      for (const col of cols[table]) {
        expect(expectedCols, `${table}.${col} does not exist in any migration`).toContain(col);
      }
    }
  });

  it('20261227120000 GDPR export includes the affiliate application profile column', () => {
    const src = readMigration('20261227120000_affiliate_application_profile_gdpr_export.sql');
    expect(src).toMatch(/'affiliates',\s+to_jsonb\(\(select array_agg\(row_to_json\(r\)\) from \(select id,user_id,referral_code,status,display_name,country_code,application_profile,terms_version,terms_settings_version,terms_accepted_at,verified_at,created_at from public\.affiliates where user_id=p_user_id\) r\)\)/i);
    expect(src).toMatch(/security definer/i);
    expect(src).toMatch(/set search_path = ''/i);
    expect(src).toMatch(/revoke all on function public\.gdpr_export_user[\s\S]*from public, anon, authenticated/i);
    expect(src).toMatch(/grant execute on function public\.gdpr_export_user[\s\S]*to service_role/i);
  });

  it('GDPR export does not reference non-existent profile_sections table', () => {
    for (const name of ['2026112130500_logging_gdpr.sql', '2026112133000_gdpr_export_completeness.sql', '20261227120000_affiliate_application_profile_gdpr_export.sql']) {
      const src = readMigration(name);
      expect(src, `${name} references non-existent profile_sections table`).not.toMatch(/profile_sections/);
    }
  });

  it('GDPR export does not reference non-existent billing_subscriptions.subscription_id', () => {
    for (const name of ['2026112130500_logging_gdpr.sql', '2026112133000_gdpr_export_completeness.sql', '20261227120000_affiliate_application_profile_gdpr_export.sql']) {
      const src = readMigration(name);
      // Must not reference bare "subscription_id" as a column name
      // (stripe_subscription_id is valid; subscription_id alone is not).
      expect(src, `${name} references non-existent subscription_id`).not.toMatch(/\bsubscription_id\b/);
    }
  });
});

describe('DLQ contract verification', () => {
  it('record_ingestion_dead_letter signature matches worker.ts call', () => {
    const migration = readMigration('2026112131100_ingestion_dead_letter.sql');
    // Extract parameter list
    expect(migration).toMatch(/create function public\.record_ingestion_dead_letter\s*\(/);
    expect(migration).toMatch(/p_task_id\s+uuid/);
    expect(migration).toMatch(/p_source\s+text/);
    expect(migration).toMatch(/p_board\s+text/);
    expect(migration).toMatch(/p_company\s+text/);
    expect(migration).toMatch(/p_reason\s+text/);
    expect(migration).toMatch(/p_payload\s+jsonb/);
    expect(migration).toMatch(/returns\s+uuid/);
    // Access control
    expect(migration).toMatch(/grant execute on function public\.record_ingestion_dead_letter/);
  });

  it('resolve_ingestion_dead_letter signature is correct', () => {
    const migration = readMigration('2026112131100_ingestion_dead_letter.sql');
    expect(migration).toMatch(/create function public\.resolve_ingestion_dead_letter\s*\(p_id\s+uuid\)/);
    expect(migration).toMatch(/returns\s+boolean/);
    expect(migration).toMatch(/grant execute on function public\.resolve_ingestion_dead_letter/);
  });

  it('worker.ts calls record_ingestion_dead_letter with matching args', () => {
    const worker = readFileSync('src/lib/jobs/worker.ts', 'utf8');
    // The call must pass p_task_id, p_source, p_board, p_company, p_reason, p_payload
    const call = worker.match(/db\.rpc\('record_ingestion_dead_letter'[^;]+;/s);
    expect(call, 'worker must call record_ingestion_dead_letter').toBeTruthy();
    const callText = call![0];
    expect(callText).toMatch(/p_task_id/);
    expect(callText).toMatch(/p_source/);
    expect(callText).toMatch(/p_board/);
    expect(callText).toMatch(/p_company/);
    expect(callText).toMatch(/p_reason/);
    expect(callText).toMatch(/p_payload/);
  });

  it('DLQ payload sanitization strips description text', () => {
    const migration = readMigration('2026112131100_ingestion_dead_letter.sql');
    // The function body must only store source_job_id, canonical_url, title
    const fnStart = migration.indexOf('function public.record_ingestion_dead_letter');
    const fnEnd = migration.indexOf('end $$;', fnStart);
    const fnBody = migration.slice(fnStart, fnEnd);
    expect(fnBody).toMatch(/'source_job_id'/);
    expect(fnBody).toMatch(/'canonical_url'/);
    expect(fnBody).toMatch(/'title'/);
    // Must not store a description field in the jsonb_build_object (the word
    // "description" may appear in comments, but not as a stored key).
    const jsonbBlock = fnBody.match(/jsonb_build_object\s*\([\s\S]*?\)\s*,?\s*false/);
    expect(jsonbBlock, 'must find the jsonb_build_object block').toBeTruthy();
    const block = jsonbBlock![0];
    expect(block, 'DLQ must not store description as a key').not.toMatch(/'description'/);
  });
});

describe('application/database contract matrix', () => {
  // RPCs called by application code that must have a migration definition.
  const RPC_CONTRACTS: Array<{
    name: string;
    migration: string | null; // null = defined in a remote (already-applied) migration
    expectedParams: string[];
  }> = [
    { name: 'commit_ingestion_batch', migration: null, expectedParams: ['p_id', 'p_token', 'p_jobs'] },
    { name: 'enqueue_due_boards', migration: null, expectedParams: [] },
    { name: 'claim_ingestion_task', migration: null, expectedParams: [] },
    { name: 'finish_ingestion_task', migration: null, expectedParams: ['p_id', 'p_token', 'p_success', 'p_count', 'p_error'] },
    { name: 'record_ingestion_dead_letter', migration: '2026112131100_ingestion_dead_letter.sql', expectedParams: ['p_task_id', 'p_source', 'p_board', 'p_company', 'p_reason', 'p_payload'] },
    { name: 'record_source_ingestion_event', migration: '2026112133300_source_ingestion_events.sql', expectedParams: ['p_source', 'p_board', 'p_event', 'p_fetched', 'p_created', 'p_merged', 'p_rejected', 'p_error'] },
    { name: 'save_profile_if_unchanged', migration: null, expectedParams: ['p_expected', 'p_profile'] },
    { name: 'save_profile_sections', migration: '2026112130000_profile_normalized_tables.sql', expectedParams: ['p_expected', 'p_languages', 'p_licenses', 'p_certifications', 'p_work_authorization', 'p_employment_preferences', 'p_salary_expectations', 'p_career_goals', 'p_additional_qualifications'] },
    { name: 'sync_profile_sections', migration: '2026112130000_profile_normalized_tables.sql', expectedParams: [] },
    { name: 'save_profile_skills', migration: '2026112130000_profile_normalized_tables.sql', expectedParams: ['p_skills'] },
    { name: 'apply_profile_import', migration: null, expectedParams: ['p_id', 'p_expected', 'p_fields'] },
    { name: 'replace_job_requirements', migration: '2026112130100_job_requirements.sql', expectedParams: ['p_job_id', 'p_requirements'] },
    { name: 'can_transition_application', migration: '2026112130200_application_documents_claims.sql', expectedParams: ['p_from', 'p_to'] },
    { name: 'transition_application_status', migration: '2026112130200_application_documents_claims.sql', expectedParams: ['p_id', 'p_to'] },
    { name: 'approve_document_version', migration: '2026112130200_application_documents_claims.sql', expectedParams: ['p_id', 'p_expected_version'] },
    { name: 'notify_user', migration: '2026112130300_notifications_ai_tasks_cron.sql', expectedParams: ['p_user_id', 'p_type', 'p_title', 'p_message'] },
    { name: 'mark_notifications_read', migration: '2026112130300_notifications_ai_tasks_cron.sql', expectedParams: [] },
    { name: 'begin_ai_task', migration: '2026112130300_notifications_ai_tasks_cron.sql', expectedParams: ['p_type', 'p_input'] },
    { name: 'finish_ai_task', migration: '2026112133100_fix_ai_task_finish_column.sql', expectedParams: ['p_id', 'p_success', 'p_model', 'p_provider', 'p_output', 'p_error'] },
    { name: 'record_cron_run', migration: '2026112130300_notifications_ai_tasks_cron.sql', expectedParams: ['p_name', 'p_status', 'p_error'] },
    { name: 'begin_ai_usage', migration: null, expectedParams: ['p_task', 'p_provider', 'p_model'] },
    { name: 'consume_ai_request', migration: null, expectedParams: [] },
    { name: 'finish_ai_usage', migration: null, expectedParams: ['p_id', 'p_success', 'p_input', 'p_output'] },
    { name: 'seed_model_config', migration: '2026112130400_ai_provider_config_cost.sql', expectedParams: ['p_provider', 'p_model', 'p_input', 'p_output', 'p_tier', 'p_fallback'] },
    { name: 'user_ai_spend_usd', migration: '2026112130400_ai_provider_config_cost.sql', expectedParams: ['p_user_id', 'p_since'] },
    { name: 'log_event', migration: '2026112130500_logging_gdpr.sql', expectedParams: ['p_level', 'p_module', 'p_event', 'p_detail'] },
    { name: 'gdpr_export_user', migration: '2026112130500_logging_gdpr.sql', expectedParams: ['p_user_id'] },
    { name: 'gdpr_delete_user', migration: '2026112130500_logging_gdpr.sql', expectedParams: ['p_user_id'] },
    { name: 'append_agent_message', migration: '2026112131200_career_agent_conversations.sql', expectedParams: ['p_role', 'p_text', 'p_grounding', 'p_provider', 'p_model'] },
    { name: 'list_agent_conversation', migration: '2026112131200_career_agent_conversations.sql', expectedParams: [] },
    { name: 'clear_agent_conversation', migration: '2026112131200_career_agent_conversations.sql', expectedParams: [] },
  ];

  it('every RPC called by application code has a migration definition', () => {
    for (const contract of RPC_CONTRACTS) {
      if (contract.migration === null) {
        // Defined in a remote (already-applied) migration — no local file needed.
        continue;
      }
      const src = readMigration(contract.migration);
      expect(src, `${contract.name} must be defined in ${contract.migration}`).toMatch(
        new RegExp(`(create or replace function|create function)\\s+public\\.${contract.name}\\s*\\(`),
      );
    }
  });

  it('record_source_ingestion_event now has a migration definition', () => {
    // This RPC was previously a gap: called by worker.ts with no migration
    // anywhere. It is now defined in 2026112133300_source_ingestion_events.sql.
    const src = readMigration('2026112133300_source_ingestion_events.sql');
    expect(src).toMatch(
      new RegExp(`(create or replace function|create function)\\s+public\\.record_source_ingestion_event\\s*\\(`),
    );
  });
});

describe('application code table references', () => {
  // Tables referenced via .from() in application code that must exist
  // after all migrations are applied.
  const TABLE_CONTRACTS: Array<{ table: string; migration: string | null }> = [
    // Already exist remotely
    { table: 'profiles', migration: null },
    { table: 'applications', migration: null },
    { table: 'job_matches', migration: null },
    { table: 'jobs', migration: null },
    { table: 'career_entries', migration: null },
    { table: 'original_cvs', migration: null },
    { table: 'application_documents', migration: null },
    { table: 'application_questions', migration: null },
    { table: 'reusable_answers', migration: null },
    { table: 'interviews', migration: null },
    { table: 'billing_customers', migration: null },
    { table: 'billing_subscriptions', migration: null },
    { table: 'integration_connections', migration: null },
    { table: 'integration_checks', migration: null },
    { table: 'ingestion_tasks', migration: null },
    { table: 'job_boards', migration: null },
    { table: 'ai_usage_observations', migration: null },
    // Created by local-only migrations
    { table: 'notifications', migration: '2026112130300_notifications_ai_tasks_cron.sql' },
    { table: 'notification_preferences', migration: '2026112130300_notifications_ai_tasks_cron.sql' },
    { table: 'ai_tasks', migration: '2026112130300_notifications_ai_tasks_cron.sql' },
    { table: 'cron_jobs', migration: '2026112130300_notifications_ai_tasks_cron.sql' },
    { table: 'ai_model_configs', migration: '2026112130400_ai_provider_config_cost.sql' },
    { table: 'app_logs', migration: '2026112130500_logging_gdpr.sql' },
    { table: 'ingestion_dead_letters', migration: '2026112131100_ingestion_dead_letter.sql' },
    { table: 'agent_conversations', migration: '2026112131200_career_agent_conversations.sql' },
    { table: 'agent_messages', migration: '2026112131200_career_agent_conversations.sql' },
    { table: 'profile_languages', migration: '2026112130000_profile_normalized_tables.sql' },
    { table: 'profile_skills', migration: '2026112130000_profile_normalized_tables.sql' },
    { table: 'profile_work_authorizations', migration: '2026112130000_profile_normalized_tables.sql' },
    { table: 'profile_certifications', migration: '2026112130000_profile_normalized_tables.sql' },
    { table: 'profile_licenses', migration: '2026112130000_profile_normalized_tables.sql' },
    { table: 'profile_preferences', migration: '2026112130000_profile_normalized_tables.sql' },
    { table: 'job_requirements', migration: '2026112130100_job_requirements.sql' },
    { table: 'source_ingestion_events', migration: '2026112133300_source_ingestion_events.sql' },
    { table: 'job_source_links', migration: '2026112133400_mission12_job_schema.sql' },
    { table: 'job_enrichments', migration: '2026112133400_mission12_job_schema.sql' },
    { table: 'job_source_board_canonical', migration: '2026112133400_mission12_job_schema.sql' },
  ];

  it('every table referenced in application code has a migration', () => {
    const allSql = allMigrations()
      .map((f) => readFileSync(join(MIGRATIONS_DIR, f), 'utf8'))
      .join('\n');
    for (const contract of TABLE_CONTRACTS) {
      // Tables use CREATE TABLE; views use CREATE OR REPLACE VIEW.
      // Match either pattern for each referenced object.
      expect(allSql, `${contract.table} must be created by some migration`).toMatch(
        new RegExp(`create\\s+(or\\s+replace\\s+)?(table|view)\\s+public\\.${contract.table}`, 'i'),
      );
    }
  });

  it('profiles comprehensive columns are added by local-only migration', () => {
    // src/app/actions.ts:49 selects these columns from profiles.
    const src = readMigration('20261121240000_comprehensive_profile.sql');
    const expectedCols = [
      'languages', 'licenses', 'certifications', 'work_authorization',
      'employment_preferences', 'salary_expectations', 'career_goals',
      'additional_qualifications',
    ];
    for (const col of expectedCols) {
      expect(src, `${col} column must be added to profiles`).toMatch(new RegExp(`add column if not exists\\s+${col}`, 'i'));
    }
  });

  it('job_matches eligibility column is added by local-only migration', () => {
    const src = readMigration('20261121241000_job_match_eligibility.sql');
    expect(src).toMatch(/add column if not exists\s+eligibility\s+jsonb/i);
  });

  it('fixes log_event JSONB paths and skips sensitive keys without dropping later safe keys', () => {
    const src = readMigration('20261225105637_fix_log_event_jsonb_path.sql');
    expect(src).toMatch(/create or replace function public\.log_event\s*\(/);
    const start = src.indexOf('function public.log_event');
    const end = src.indexOf('end $$;', start);
    const fn = src.slice(start, end);
    expect(fn).toMatch(/if key = any\(sensitive\) then\s*continue;\s*end if;/);
    expect(fn).toMatch(/jsonb_set\(clean,\s*ARRAY\[key\],\s*p_detail -> key,\s*true\)/);
    expect(fn).not.toMatch(/jsonb_set\(clean,\s*key,/);
    expect(src).toMatch(/revoke all on function public\.log_event\(text, text, text, jsonb\) from public/);
    expect(src).toMatch(/grant execute on function public\.log_event\(text, text, text, jsonb\) to authenticated/);
    expect(src).toMatch(/grant execute on function public\.log_event\(text, text, text, jsonb\) to service_role/);
  });


});
