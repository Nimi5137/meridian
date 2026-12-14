-- Persist the listing content version used by each personal match assessment.
-- Some valid job sources omit last_verified_at. Their content hash provides
-- the fallback freshness marker without treating a missing timestamp as current.
alter table public.job_matches
  add column if not exists job_content_hash text;
