-- Central job intelligence evaluation queue.
--
-- Select the next bounded batch across the complete active inventory. A
-- successful current-content central extraction is skipped permanently until
-- the description hash changes. Failed/in-progress attempts are retried only
-- after the same two-minute stale-claim window used by
-- ensureCentralJobIntelligence(). Source exclusions are supplied by the
-- server-side AI policy module, so blocked sources never enter an AI queue.

create or replace function public.get_central_job_evaluation_batch(
  p_limit integer default 15,
  p_cutoff timestamptz default null,
  p_excluded_sources text[] default array[]::text[]
)
returns table (
  id uuid,
  title text,
  company text,
  location text,
  source text,
  description text,
  discovered_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with current_inventory as (
    select
      j.id,
      j.title,
      j.company,
      j.location,
      j.source,
      j.description,
      j.discovered_at,
      encode(
        extensions.digest(
          pg_catalog.convert_to(
            pg_catalog.regexp_replace(
              pg_catalog.regexp_replace(
                coalesce(j.description, ''),
                '<[^>]*>',
                ' ',
                'g'
              ),
              '^[[:space:]]+|[[:space:]]+$',
              '',
              'g'
            ),
            'UTF8'
          ),
          'sha256'
        ),
        'hex'
      ) as current_content_hash
    from public.jobs j
    where j.active = true
      and (p_cutoff is null or j.discovered_at >= p_cutoff)
      and pg_catalog.char_length(
        pg_catalog.btrim(
          pg_catalog.regexp_replace(
            coalesce(j.description, ''),
            '<[^>]*>',
            ' ',
            'g'
          )
        )
      ) >= 40
      and not (
        coalesce(j.source, '') = any(
          coalesce(p_excluded_sources, array[]::text[])
        )
      )
  ),
  candidates as (
    select
      j.*,
      attempt.id as attempt_id,
      attempt.enriched_at as last_attempt_at,
      attempt.quality_ok,
      attempt.degraded,
      attempt.payload,
      case
        when attempt.id is not null
          and attempt.quality_ok = true
          and attempt.degraded = false
          and pg_catalog.jsonb_typeof(attempt.payload->'central_intelligence') = 'object'
          and pg_catalog.jsonb_typeof(attempt.payload->'central_intelligence'->'industry_tags') = 'array'
          and pg_catalog.jsonb_typeof(attempt.payload->'central_intelligence'->'skills') = 'array'
          and pg_catalog.jsonb_typeof(attempt.payload->'central_intelligence'->'requirements') = 'array'
          and pg_catalog.jsonb_typeof(attempt.payload->'central_intelligence'->'jobCoverageConfidence') = 'number'
          and pg_catalog.jsonb_typeof(attempt.payload->'central_intelligence'->'summary') = 'string'
          and pg_catalog.jsonb_typeof(attempt.payload->'central_intelligence'->'job_family') = 'string'
        then true
        else false
      end as has_current_central_result
    from current_inventory j
    left join lateral (
      select
        e.id,
        e.enriched_at,
        e.quality_ok,
        e.degraded,
        e.payload
      from public.job_enrichments e
      where e.job_id = j.id
        and e.content_hash = j.current_content_hash
      order by e.enriched_at desc
      limit 1
    ) attempt on true
  )
  select
    candidates.id,
    candidates.title,
    candidates.company,
    candidates.location,
    candidates.source,
    candidates.description,
    candidates.discovered_at
  from candidates
  where not candidates.has_current_central_result
    and (
      candidates.attempt_id is null
      or candidates.last_attempt_at <=
        pg_catalog.statement_timestamp() - interval '2 minutes'
    )
  order by
    (candidates.attempt_id is not null) asc,
    candidates.last_attempt_at asc nulls first,
    candidates.discovered_at desc nulls last,
    candidates.id asc
  limit least(greatest(coalesce(p_limit, 15), 1), 50);
$$;

revoke all on function public.get_central_job_evaluation_batch(integer, timestamptz, text[])
  from public, anon, authenticated;
grant execute on function public.get_central_job_evaluation_batch(integer, timestamptz, text[])
  to service_role;
