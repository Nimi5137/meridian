-- Meridian deterministic eligibility on stored job matches.
--
-- Additive migration: adds an `eligibility` JSONB column to job_matches
-- holding the deterministic EligibilityResult (eligibility status, fit
-- score components, per-requirement states, evidence, recommendation).
-- Existing rows keep NULL until a re-analysis runs; the column is
-- optional for all existing consumers of job_matches.

alter table public.job_matches
  add column if not exists eligibility jsonb;

-- Index on (user_id, eligibility status) to power feed category queries.
-- JSONB accessors vary by database; use a generated-safe expression index
-- on the extracted status string.
create index if not exists job_matches_eligibility_status_idx
  on public.job_matches (user_id, ((eligibility ->> 'eligibility')::text));
