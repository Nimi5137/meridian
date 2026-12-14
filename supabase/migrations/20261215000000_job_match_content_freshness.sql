-- Persist the listing version used by each personal match assessment.
-- Some valid sources omit last_verified_at, so a deterministic snapshot hash
-- must cover the listing fields that affect matching and source identity.
alter table public.jobs
  add column if not exists listing_snapshot_hash text
  generated always as (
    md5(
      length(source)::text || ':' || source ||
      length(source_id)::text || ':' || source_id ||
      length(title)::text || ':' || title ||
      length(company)::text || ':' || company ||
      length(employer_name)::text || ':' || employer_name ||
      length(title_normalized)::text || ':' || title_normalized ||
      length(location_country)::text || ':' || location_country ||
      length(location)::text || ':' || location ||
      length(description)::text || ':' || description ||
      length(listing_url)::text || ':' || listing_url ||
      length(canonical_url)::text || ':' || canonical_url ||
      length(status)::text || ':' || status ||
      case when active then '1' else '0' end ||
      coalesce(length(content_hash)::text, '-1') || ':' || coalesce(content_hash, '')
    )
  ) stored;

alter table public.job_matches
  add column if not exists job_snapshot_hash text;
