-- ============================================================================
-- MISSION012 PROPOSED MIGRATION — Global Job Discovery & Enrichment
-- ============================================================================
-- STATUS: PROPOSED — NOT APPLIED. This file is documentation only.
--
-- It is deliberately NOT placed under `supabase/migrations/` and must NOT be
-- applied to any hosted or local database as part of this mission. Reason: the
-- workspace's `supabase/migrations/` currently contains 40 files while the
-- historically approved baseline records 50 — an unresolved discrepancy. Editing
-- or adding files under `supabase/migrations/` would compound that discrepancy
-- and is explicitly out of scope.
--
-- This migration requires a SEPARATE, EXPLICIT governance review (schema change
-- approval, backup/rollback plan, and a reconciliation of the 40-vs-50 file
-- discrepancy) before it is ever applied. Application-side Mission012 code is
-- written against this proposed schema but is exercised only against safe local
-- fixtures and in-memory stores, never against the live database.
--
-- It is idempotent (uses IF NOT EXISTS / ON CONFLICT DO NOTHING) and additive;
-- it does not alter existing columns or drop anything.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Freshness / lifecycle columns on the existing `jobs` table.
--    The current `jobs` row already has `active` (boolean) and basic
--    timestamps. These columns extend it to the Mission012 lifecycle model
--    without removing the existing `active` flag, which Mission007 search
--    relies on (`eq('active', true)`).
-- ---------------------------------------------------------------------------
ALTER TABLE "jobs"
  ADD COLUMN IF NOT EXISTS "status" text NOT NULL DEFAULT 'ACTIVE_UNVERIFIED',
  ADD COLUMN IF NOT EXISTS "first_discovered_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_fetched_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_verified_active_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_changed_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "expires_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "next_verification_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "closure_evidence" text,
  ADD COLUMN IF NOT EXISTS "miss_count" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "source_updated_at" timestamptz;

-- Adaptive-verification index: cheap to scan for "what needs re-checking".
CREATE INDEX IF NOT EXISTS "jobs_next_verification_idx"
  ON "jobs" ("next_verification_at")
  WHERE "active" = true;

-- Staleness rollup index.
CREATE INDEX IF NOT EXISTS "jobs_status_active_idx"
  ON "jobs" ("status")
  WHERE "active" = true;

-- ---------------------------------------------------------------------------
-- 2. Deduplication identity + provenance.
--    `jobs.canonical_url` already exists from the foundation migration. We add
--    a `dedupe_key` for deterministic lookups and a `provenance` table for
--    multi-source traceability.
-- ---------------------------------------------------------------------------
ALTER TABLE "jobs"
  ADD COLUMN IF NOT EXISTS "dedupe_key" text,
  ADD COLUMN IF NOT EXISTS "content_hash" text;

CREATE UNIQUE INDEX IF NOT EXISTS "jobs_dedupe_key_idx"
  ON "jobs" ("dedupe_key")
  WHERE "dedupe_key" IS NOT NULL;

-- Provenance: one row per (job, source) representation. A vacancy aggregated
-- from N sources has N provenance rows pointing at one `jobs` row.
CREATE TABLE IF NOT EXISTS "job_source_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
  "source_id" text NOT NULL,
  "source_job_id" text NOT NULL,
  "canonical_url" text,
  "original_url" text,
  "first_seen_at" timestamptz NOT NULL DEFAULT now(),
  "last_seen_at" timestamptz NOT NULL DEFAULT now(),
  "fetched_at" timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS "job_source_links_identity_idx"
  ON "job_source_links" ("source_id", "source_job_id");

CREATE INDEX IF NOT EXISTS "job_source_links_job_idx"
  ON "job_source_links" ("job_id");

-- ---------------------------------------------------------------------------
-- 3. Source registry + per-source health.
--    Extends the existing `job_boards` table (durable ingestion migration) with
--    quality/health tracking. Additive only.
-- ---------------------------------------------------------------------------
ALTER TABLE "job_boards"
  ADD COLUMN IF NOT EXISTS "adapter_id" text,
  ADD COLUMN IF NOT EXISTS "last_successful_crawl_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_failure_at" timestamptz,
  ADD COLUMN IF NOT EXISTS "last_failure_reason" text,
  ADD COLUMN IF NOT EXISTS "consecutive_failures" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discovered_total" bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "new_total" bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "failed_total" bigint NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- 4. Enrichment artifacts.
--    Enriched structured fields live on a side table so the base `jobs` row
--    stays lean and enrichment can be re-run / versioned independently.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "job_enrichments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_id" uuid NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
  "content_hash" text NOT NULL,
  "model" text,
  "provider" text,
  "degraded" boolean NOT NULL DEFAULT false,
  "quality_ok" boolean,
  "enriched_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "job_enrichments_job_hash_idx"
  ON "job_enrichments" ("job_id", "content_hash");

-- JSONB column for the structured enrichment payload (skills, education,
-- salary, etc.). Kept as JSONB so schema can evolve without repeated ALTERs.
ALTER TABLE "job_enrichments"
  ADD COLUMN IF NOT EXISTS "payload" jsonb;

-- ---------------------------------------------------------------------------
-- 5. Observability: daily per-source snapshot (append-only).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "source_metrics_daily" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "source_id" text NOT NULL,
  "snapshot_date" date NOT NULL,
  "active_verified" integer NOT NULL DEFAULT 0,
  "active_unverified" integer NOT NULL DEFAULT 0,
  "stale" integer NOT NULL DEFAULT 0,
  "closed" integer NOT NULL DEFAULT 0,
  "expired" integer NOT NULL DEFAULT 0,
  "duplicate_rate" numeric(5,4),
  "enrichment_success_rate" numeric(5,4),
  "recorded_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("source_id", "snapshot_date")
);

-- ---------------------------------------------------------------------------
-- 6. Idempotent ingestion batch bookkeeping (extends the fenced-batch RPC).
--    Adds lifecycle-aware status to the existing `ingestion_tasks`.
-- ---------------------------------------------------------------------------
ALTER TABLE "ingestion_tasks"
  ADD COLUMN IF NOT EXISTS "listings_discovered" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "listings_created" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "listings_merged" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "listings_rejected" integer NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- 7. RLS: the existing `job_read` policy exposes rows where `active = true`.
--    Mission012 must keep closed/expired/rejected rows out of ordinary search
--    without changing the policy contract. No new policy is added here; the
--    application-side query layer excludes non-active statuses explicitly.
--    (Left unchanged — a new policy would require separate security review.)
-- ---------------------------------------------------------------------------

-- END OF PROPOSED MIGRATION — DO NOT APPLY WITHOUT GOVERNANCE REVIEW.
