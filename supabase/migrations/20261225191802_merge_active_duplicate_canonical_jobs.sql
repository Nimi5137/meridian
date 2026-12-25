-- Consolidate active job rows that share an exact canonical URL.
-- Staging read-only audit (2026-12-25): 152 groups / 174 excess rows,
-- 331 source links, 174 enrichment rows. No applications, matches, or
-- requirements referenced the duplicate rows at audit time. The migration
-- rechecks user-owned references and aborts if that changes before apply.

-- Serialize against ingestion, matching and application writes. Without these
-- locks, a new job_match could be inserted after the guard below and then be
-- silently cascade-deleted with a duplicate job. Parent-first lock ordering
-- also prevents an ingestion transaction from holding jobs while waiting on
-- one of its dependent provenance tables. SHARE ROW EXCLUSIVE allows reads
-- but blocks concurrent INSERT/UPDATE/DELETE until this migration commits.
LOCK TABLE
  public.jobs,
  public.job_source_links,
  public.job_enrichments,
  public.job_requirements,
  public.applications,
  public.job_matches
IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE meridian_active_job_canonical_merge_map
ON COMMIT DROP
AS
WITH ranked AS (
  SELECT
    id,
    first_value(id) OVER (
      PARTITION BY canonical_url
      ORDER BY
        last_verified_at DESC NULLS LAST,
        last_fetched_at DESC NULLS LAST,
        first_discovered_at ASC NULLS LAST,
        id ASC
    ) AS survivor_id,
    row_number() OVER (
      PARTITION BY canonical_url
      ORDER BY
        last_verified_at DESC NULLS LAST,
        last_fetched_at DESC NULLS LAST,
        first_discovered_at ASC NULLS LAST,
        id ASC
    ) AS position
  FROM public.jobs
  WHERE active = true
    AND canonical_url IS NOT NULL
    AND canonical_url <> ''
)
SELECT id AS duplicate_id, survivor_id
FROM ranked
WHERE position > 1;

CREATE UNIQUE INDEX meridian_active_job_canonical_merge_map_duplicate_idx
  ON meridian_active_job_canonical_merge_map (duplicate_id);

CREATE INDEX meridian_active_job_canonical_merge_map_survivor_idx
  ON meridian_active_job_canonical_merge_map (survivor_id);

DO $$
DECLARE
  duplicate_rows integer;
BEGIN
  SELECT count(*) INTO duplicate_rows
  FROM meridian_active_job_canonical_merge_map;

  IF duplicate_rows = 0 THEN
    RAISE NOTICE 'No active duplicate canonical job rows found; nothing to merge.';
    RETURN;
  END IF;

  -- These tables have user-owned uniqueness constraints. Never merge them
  -- automatically because two duplicate jobs may already have distinct
  -- application or matching histories.
  IF EXISTS (
    SELECT 1
    FROM public.applications a
    JOIN meridian_active_job_canonical_merge_map m ON m.duplicate_id = a.job_id
  ) THEN
    RAISE EXCEPTION
      'Canonical job merge aborted: an application references a duplicate job row.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.job_matches jm
    JOIN meridian_active_job_canonical_merge_map m ON m.duplicate_id = jm.job_id
  ) THEN
    RAISE EXCEPTION
      'Canonical job merge aborted: a job match references a duplicate job row.';
  END IF;
END $$;

-- Preserve the newest enrichment for each (survivor, content hash), including
-- enrichments already attached to the survivor. Conflicting historical
-- enrichments are resolved by enriched_at, then stable UUID order.
CREATE TEMP TABLE meridian_active_job_enrichment_merge
ON COMMIT DROP
AS
SELECT DISTINCT ON (target_job_id, content_hash)
  target_job_id,
  content_hash,
  provider,
  model,
  degraded,
  quality_ok,
  payload,
  enriched_at
FROM (
  SELECT
    COALESCE(m.survivor_id, e.job_id) AS target_job_id,
    e.id,
    e.content_hash,
    e.provider,
    e.model,
    e.degraded,
    e.quality_ok,
    e.payload,
    e.enriched_at
  FROM public.job_enrichments e
  LEFT JOIN meridian_active_job_canonical_merge_map m
    ON m.duplicate_id = e.job_id
  WHERE e.job_id IN (
    SELECT duplicate_id FROM meridian_active_job_canonical_merge_map
    UNION
    SELECT survivor_id FROM meridian_active_job_canonical_merge_map
  )
) affected
ORDER BY target_job_id, content_hash, enriched_at DESC, id DESC;

INSERT INTO public.job_enrichments (
  job_id,
  content_hash,
  provider,
  model,
  degraded,
  quality_ok,
  payload,
  enriched_at
)
SELECT
  target_job_id,
  content_hash,
  provider,
  model,
  degraded,
  quality_ok,
  payload,
  enriched_at
FROM meridian_active_job_enrichment_merge
ON CONFLICT (job_id, content_hash) DO UPDATE
SET
  provider = EXCLUDED.provider,
  model = EXCLUDED.model,
  degraded = EXCLUDED.degraded,
  quality_ok = EXCLUDED.quality_ok,
  payload = EXCLUDED.payload,
  enriched_at = EXCLUDED.enriched_at
WHERE EXCLUDED.enriched_at >= job_enrichments.enriched_at;

DELETE FROM public.job_enrichments e
USING meridian_active_job_canonical_merge_map m
WHERE e.job_id = m.duplicate_id;

-- Merge any colliding source links first, then move the remaining links.
UPDATE public.job_source_links survivor_link
SET
  first_seen_at = LEAST(survivor_link.first_seen_at, duplicate_link.first_seen_at),
  last_seen_at = GREATEST(survivor_link.last_seen_at, duplicate_link.last_seen_at),
  canonical_url = COALESCE(NULLIF(survivor_link.canonical_url, ''), duplicate_link.canonical_url),
  original_url = COALESCE(NULLIF(survivor_link.original_url, ''), duplicate_link.original_url)
FROM public.job_source_links duplicate_link
JOIN meridian_active_job_canonical_merge_map m
  ON m.duplicate_id = duplicate_link.job_id
WHERE survivor_link.job_id = m.survivor_id
  AND survivor_link.source_id = duplicate_link.source_id
  AND survivor_link.source_job_id = duplicate_link.source_job_id;

DELETE FROM public.job_source_links duplicate_link
USING meridian_active_job_canonical_merge_map m
WHERE duplicate_link.job_id = m.duplicate_id
  AND EXISTS (
    SELECT 1
    FROM public.job_source_links survivor_link
    WHERE survivor_link.job_id = m.survivor_id
      AND survivor_link.source_id = duplicate_link.source_id
      AND survivor_link.source_job_id = duplicate_link.source_job_id
  );

UPDATE public.job_source_links duplicate_link
SET job_id = m.survivor_id
FROM meridian_active_job_canonical_merge_map m
WHERE duplicate_link.job_id = m.duplicate_id;

-- Requirements are immutable source-derived facts; retain their IDs and move
-- them to the canonical survivor. The current Staging audit found none on
-- duplicate rows, but this keeps the migration safe if any appear meanwhile.
UPDATE public.job_requirements r
SET job_id = m.survivor_id
FROM meridian_active_job_canonical_merge_map m
WHERE r.job_id = m.duplicate_id;

-- Moving requirements from several duplicate job rows can otherwise
-- count the same fact more than once in every user's eligibility assessment.
-- Keep distinct facts and retain the strongest/most recent representative
-- when category, normalized text, obligation and qualification detail match.
WITH ranked_requirements AS (
  SELECT
    req_id,
    row_number() OVER (
      PARTITION BY
        job_id,
        category,
        lower(regexp_replace(btrim(text), '[[:space:]]+', ' ', 'g')),
        mandatory,
        min_years,
        COALESCE(lower(regexp_replace(btrim(proficiency_level), '[[:space:]]+', ' ', 'g')), '')
      ORDER BY
        extraction_confidence DESC,
        extracted_at DESC NULLS LAST,
        updated_at DESC NULLS LAST,
        req_id ASC
    ) AS position
  FROM public.job_requirements
  WHERE job_id IN (
    SELECT DISTINCT survivor_id
    FROM meridian_active_job_canonical_merge_map
  )
)
DELETE FROM public.job_requirements requirement
USING ranked_requirements ranked
WHERE requirement.req_id = ranked.req_id
  AND ranked.position > 1;

-- Preserve the oldest discovery, freshest verification/fetch schedule, and
-- all source metadata keys. For conflicting metadata keys, the most recently
-- fetched row wins; the survivor's canonical listing content remains intact.
WITH group_rows AS (
  SELECT
    m.survivor_id,
    j.id,
    j.source_meta,
    j.first_discovered_at,
    j.discovered_at,
    j.last_fetched_at,
    j.last_verified_at,
    j.last_changed_at,
    j.next_verification_at,
    j.source_updated_at,
    j.miss_count
  FROM public.jobs j
  JOIN meridian_active_job_canonical_merge_map m ON m.duplicate_id = j.id

  UNION ALL

  SELECT
    j.id AS survivor_id,
    j.id,
    j.source_meta,
    j.first_discovered_at,
    j.discovered_at,
    j.last_fetched_at,
    j.last_verified_at,
    j.last_changed_at,
    j.next_verification_at,
    j.source_updated_at,
    j.miss_count
  FROM public.jobs j
  WHERE j.id IN (
    SELECT DISTINCT survivor_id
    FROM meridian_active_job_canonical_merge_map
  )
),
source_meta_ranked AS (
  SELECT
    group_row.survivor_id,
    metadata.key,
    metadata.value,
    row_number() OVER (
      PARTITION BY group_row.survivor_id, metadata.key
      ORDER BY group_row.last_fetched_at DESC NULLS LAST, group_row.id ASC
    ) AS position
  FROM group_rows group_row
  CROSS JOIN LATERAL jsonb_each(
    CASE
      WHEN jsonb_typeof(group_row.source_meta) = 'object' THEN group_row.source_meta
      ELSE '{}'::jsonb
    END
  ) AS metadata(key, value)
),
source_meta_summary AS (
  SELECT
    survivor_id,
    jsonb_object_agg(key, value) AS source_meta
  FROM source_meta_ranked
  WHERE position = 1
  GROUP BY survivor_id
),
group_summary AS (
  SELECT
    survivor_id,
    min(first_discovered_at) AS first_discovered_at,
    min(discovered_at) AS discovered_at,
    max(last_fetched_at) AS last_fetched_at,
    max(last_verified_at) AS last_verified_at,
    max(last_changed_at) AS last_changed_at,
    min(next_verification_at) AS next_verification_at,
    max(source_updated_at) AS source_updated_at,
    min(miss_count) AS miss_count
  FROM group_rows
  GROUP BY survivor_id
)
UPDATE public.jobs survivor
SET
  first_discovered_at = summary.first_discovered_at,
  discovered_at = summary.discovered_at,
  last_fetched_at = summary.last_fetched_at,
  last_verified_at = summary.last_verified_at,
  last_changed_at = summary.last_changed_at,
  next_verification_at = summary.next_verification_at,
  source_updated_at = summary.source_updated_at,
  miss_count = summary.miss_count,
  source_meta = COALESCE(meta.source_meta, survivor.source_meta)
FROM group_summary summary
LEFT JOIN source_meta_summary meta ON meta.survivor_id = summary.survivor_id
WHERE survivor.id = summary.survivor_id;

-- All known foreign-key references have now been moved or explicitly guarded.
DELETE FROM public.jobs duplicate_job
USING meridian_active_job_canonical_merge_map m
WHERE duplicate_job.id = m.duplicate_id;

DO $$
DECLARE
  merged_rows integer;
BEGIN
  SELECT count(*) INTO merged_rows
  FROM meridian_active_job_canonical_merge_map;
  RAISE NOTICE 'Merged % duplicate active canonical job rows.', merged_rows;
END $$;
