-- Meridian Mission012 job schema: provenance links, enrichment, and the
-- canonical-board view used by the SupabaseRecordStore read path.
--
-- The ingestion worker's SupabaseRecordStore (src/lib/jobs/store-supabase.ts)
-- reads and writes three objects that have no migration:
--   1. job_source_links          — provenance links for canonical jobs
--   2. job_enrichments           — AI enrichment side table (keyed on
--                                   jobs.id + content_hash)
--   3. job_source_board_canonical — a DISTINCT view for source+board
--                                   paginated retrieval
--
-- The commit_ingestion_batch RPC writes only to `jobs`. The store's upsert
-- method writes to all three tables, but the worker uses the CollectingRecordStore
-- which buffers writes and commits them via the RPC. The store's READ methods
-- (getBySourceJobId, findBySourceBoard, loadEnrichment, findCandidates) query
-- these three objects directly. Without them, the ingestion worker's read path
-- fails at runtime.
--
-- All three objects are operational data (no personal data, no secrets).
-- The store uses the service-role client, so RLS is enabled as defense-in-depth.

-- 1. job_source_links: provenance links mapping source-specific job IDs to
--    the canonical jobs.id. Each row is one (source, source_job_id) pair that
--    has been observed for a canonical job. Multiple rows per job.id are
--    expected (cross-source duplicates).
create table public.job_source_links (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  source_id text not null check(length(source_id) between 1 and 64),
  source_job_id text not null check(length(source_job_id) between 1 and 4096),
  board text check(length(board) between 1 and 100),
  canonical_url text,
  original_url text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique(source_id, source_job_id)
);

create index on public.job_source_links (job_id);
create index on public.job_source_links (source_id, board);
create index on public.job_source_links (source_id, source_job_id);

-- 2. job_enrichments: AI enrichment side table. Each row is an enrichment
--    result for a specific (job_id, content_hash) pair. A job's current
--    enrichment is the row matching its current content_hash. Historical
--    enrollment rows for different content hashes are preserved.
create table public.job_enrichments (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id) on delete cascade,
  content_hash text not null check(length(content_hash) between 1 and 128),
  provider text check(length(provider) between 1 and 64),
  model text check(length(model) between 1 and 128),
  degraded boolean not null default false,
  quality_ok boolean not null default true,
  payload jsonb,
  enriched_at timestamptz not null default now(),
  unique(job_id, content_hash)
);

create index on public.job_enrichments (job_id);
create index on public.job_enrichments (content_hash);

-- 3. job_source_board_canonical: a DISTINCT view that collapses every
--    canonical job to a single (source_id, board, job_id) tuple at the
--    database level. The store's findBySourceBoard method pages this view
--    using keyset pagination on the unique canonical job_id. Each canonical
--    jobs.id is yielded at most once per source+board, even when the same
--    job has multiple source links (cross-source duplicates).
create or replace view public.job_source_board_canonical as
select distinct
  l.source_id,
  l.board,
  l.job_id
from public.job_source_links l
where l.board is not null;

-- Enable RLS on both tables (defense-in-depth; the store uses service-role).
alter table public.job_source_links enable row level security;
alter table public.job_enrichments enable row level security;

-- Read policies: authenticated users can read for observability. The tables
-- hold no personal data — only job listing provenance and enrichment metadata.
create policy job_source_links_read on public.job_source_links
  for select to authenticated using (true);

create policy job_enrichments_read on public.job_enrichments
  for select to authenticated using (true);

-- The view is read-only; no RLS needed on views (RLS on underlying tables
-- applies automatically).

-- Grants: service_role can read and write (the store uses service-role client).
grant select, insert, update, delete on public.job_source_links to service_role;
grant select, insert, update, delete on public.job_enrichments to service_role;
grant select on public.job_source_links to authenticated;
grant select on public.job_enrichments to authenticated;
grant select on public.job_source_board_canonical to authenticated;
grant select on public.job_source_board_canonical to service_role;
