-- Database-paginated personalized opportunity feed.
-- Personal fit is read only from server-generated, version-matched snapshots.
-- This migration is additive and is not applied by this change.

-- Match results are trusted product data, not candidate-authored profile facts.
-- Existing rows are treated as legacy/unverified until recalculated through a
-- server-only matching path. New assessments explicitly carry the server tag.
alter table public.job_matches
  add column if not exists eligibility_origin text not null default 'legacy_unverified'
  check (eligibility_origin in ('legacy_unverified','server'));

-- Remove direct authenticated writes; server actions and the proactive worker
-- persist them with the server-only service client.
drop policy if exists job_match_insert on public.job_matches;
drop policy if exists job_match_update on public.job_matches;
revoke insert, update on public.job_matches from authenticated;
grant select, insert, update on public.job_matches to service_role;

-- Keep the common inventory ordering index aligned with the feed's date sort.
create index if not exists jobs_active_opportunity_published_idx
  on public.jobs (published_at desc nulls last, id asc)
  where active = true;

create index if not exists jobs_active_opportunity_discovered_idx
  on public.jobs (discovered_at desc, id asc)
  where active = true;

create or replace function public.get_opportunity_feed_page(
  p_category text default 'all',
  p_sort text default 'fit',
  p_page integer default 1,
  p_page_size integer default 12,
  p_query text default null,
  p_location text default null,
  p_company text default null,
  p_source text default null,
  p_role text default null,
  p_seniority text default null,
  p_workplace text default null,
  p_employment text default null,
  p_skill text default null,
  p_industry text default null,
  p_min_fit integer default null,
  p_max_fit integer default null,
  p_requirement_category text default null,
  p_requirement text default null,
  p_requirement_kind text default null
)
returns table (
  job_id uuid,
  match_created_at timestamptz,
  is_saved boolean,
  is_applied boolean,
  eligibility jsonb,
  total_count bigint,
  category_counts jsonb
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  page_number integer := least(greatest(coalesce(p_page, 1), 1), 100000);
  page_size integer := least(greatest(coalesce(p_page_size, 12), 1), 50);
  query_text text := nullif(left(btrim(coalesce(p_query, '')), 100), '');
  location_text text := nullif(left(btrim(coalesce(p_location, '')), 100), '');
  company_text text := nullif(left(btrim(coalesce(p_company, '')), 100), '');
  source_text text := nullif(left(btrim(coalesce(p_source, '')), 80), '');
  role_text text := nullif(left(btrim(coalesce(p_role, '')), 120), '');
  seniority_text text := nullif(left(btrim(coalesce(p_seniority, '')), 40), '');
  workplace_text text := nullif(left(btrim(coalesce(p_workplace, '')), 40), '');
  employment_text text := nullif(left(btrim(coalesce(p_employment, '')), 40), '');
  skill_text text := nullif(left(btrim(coalesce(p_skill, '')), 100), '');
  industry_text text := nullif(left(btrim(coalesce(p_industry, '')), 80), '');
  requirement_text text := nullif(left(btrim(coalesce(p_requirement, '')), 100), '');
begin
  if uid is null then
    raise exception 'Authentication required';
  end if;

  if coalesce(p_category, 'all') not in (
    'all','best','needs_review','not_qualified','recent','saved','applied'
  ) then
    raise exception 'Invalid opportunity category';
  end if;

  if coalesce(p_sort, 'fit') not in ('date','fit') then
    raise exception 'Invalid opportunity sort';
  end if;

  if p_min_fit is not null and p_min_fit not between 0 and 100 then
    raise exception 'Invalid minimum fit';
  end if;

  if p_max_fit is not null and p_max_fit not between 0 and 100 then
    raise exception 'Invalid maximum fit';
  end if;

  if p_requirement_category is not null and p_requirement_category not in (
    'skill','experience','responsibility','education','license','language','location',
    'work_preference','employment_type','compensation','industry','seniority','constraint','other'
  ) then
    raise exception 'Invalid requirement category';
  end if;

  if p_requirement_kind is not null and p_requirement_kind not in ('mandatory','preferred') then
    raise exception 'Invalid requirement kind';
  end if;

  return query
  with profile_version as (
    select p.updated_at
    from public.profiles p
    where p.user_id = uid
  ),
  inventory as (
    select
      j.id,
      j.title,
      j.company,
      j.location,
      j.source,
      j.description,
      j.title_company_location,
      j.published_at,
      j.discovered_at,
      j.last_verified_at,
      jm.created_at as saved_match_created_at,
      case
        when jm.id is not null
          and pv.updated_at is not null
          and jm.profile_updated_at = pv.updated_at
          and jm.job_snapshot_hash is not null
          and jm.job_snapshot_hash = j.listing_snapshot_hash
          and j.status = 'ACTIVE_VERIFIED'
          and j.last_verified_at is not null
          and jm.job_verified_at = j.last_verified_at
          and jm.eligibility_origin = 'server'
          and jsonb_typeof(jm.eligibility) = 'object'
          and jm.eligibility->>'scoringMethod' = 'central_ai_personal_v1'
          and jm.eligibility->'centralJobEvaluation'->>'contentHash' = ci.content_hash
          and (case
            when jsonb_typeof(ci.value->'requirements') = 'array'
            then jsonb_array_length(ci.value->'requirements') > 0
            else false
          end)
          and (case
            when jsonb_typeof(ci.value->'jobCoverageConfidence') = 'number'
            then (ci.value->>'jobCoverageConfidence')::numeric >= 0.85
            else false
          end)
          and (case
            when jm.eligibility->'centralJobEvaluation'->>'requirementCount' ~ '^[1-8]$'
              and jsonb_typeof(ci.value->'requirements') = 'array'
            then (jm.eligibility->'centralJobEvaluation'->>'requirementCount')::integer =
                 jsonb_array_length(ci.value->'requirements')
            else false
          end)
          and (case
            when jm.eligibility->'centralJobEvaluation'->>'confidence' ~ '^(0\.[0-9]+|1(\.0+)?)$'
              and jsonb_typeof(ci.value->'jobCoverageConfidence') = 'number'
            then (jm.eligibility->'centralJobEvaluation'->>'confidence')::numeric >= 0.85
              and (jm.eligibility->'centralJobEvaluation'->>'confidence')::numeric =
                  (ci.value->>'jobCoverageConfidence')::numeric
            else false
          end)
        then jm.eligibility
        else null
      end as fresh_eligibility,
      coalesce(app.is_saved, false) as saved,
      coalesce(app.is_applied, false) as applied,
      app.latest_created_at,
      ci.value as central_intelligence
    from public.jobs j
    left join profile_version pv on true
    left join public.job_matches jm
      on jm.user_id = uid and jm.job_id = j.id
    left join lateral (
      select
        bool_or(a.status in ('saved','preparing','review_required','action_required','applying')) as is_saved,
        bool_or(a.status in ('applied','screening','assessment','interview','offer')) as is_applied,
        max(a.created_at) as latest_created_at
      from public.applications a
      where a.user_id = uid and a.job_id = j.id
    ) app on true
    left join lateral (
      select e.payload->'central_intelligence' as value, e.content_hash
      from public.job_enrichments e
      where e.job_id = j.id
        and e.quality_ok = true
        and e.degraded = false
        and e.content_hash = encode(
          extensions.digest(
            convert_to(
              pg_catalog.regexp_replace(
                pg_catalog.regexp_replace(j.description, '<[^>]*>', ' ', 'g'),
                '^[[:space:]]+|[[:space:]]+$',
                '',
                'g'
              ),
              'UTF8'
            ),
            'sha256'
          ),
          'hex'
        )
        and jsonb_typeof(e.payload->'central_intelligence') = 'object'
      order by e.enriched_at desc
      limit 1
    ) ci on true
    where j.active = true
  ),
  filtered as (
    select
      i.*,
      coalesce(
        i.saved_match_created_at,
        i.latest_created_at,
        i.published_at,
        i.discovered_at
      ) as feed_created_at
    from inventory i
    where
      (query_text is null or (
        coalesce(i.title,'') ilike '%' || query_text || '%'
        or coalesce(i.company,'') ilike '%' || query_text || '%'
        or coalesce(i.location,'') ilike '%' || query_text || '%'
        or coalesce(i.source,'') ilike '%' || query_text || '%'
        or coalesce(i.description,'') ilike '%' || query_text || '%'
        or coalesce(i.title_company_location, ''::tsvector) @@ pg_catalog.websearch_to_tsquery('simple', query_text)
        or coalesce(i.central_intelligence->>'job_family','') ilike '%' || query_text || '%'
        or exists (
          select 1
          from jsonb_array_elements_text(
            case
              when jsonb_typeof(i.central_intelligence->'skills') = 'array'
              then i.central_intelligence->'skills'
              else '[]'::jsonb
            end
          ) s(value)
          where s.value ilike '%' || query_text || '%'
        )
        or exists (
          select 1
          from jsonb_array_elements(
            case
              when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
              then i.central_intelligence->'requirements'
              else '[]'::jsonb
            end
          ) r(value)
          where concat_ws(' ', r.value->>'text', r.value->>'context', r.value->>'quote')
            ilike '%' || query_text || '%'
        )
      ))
      and (location_text is null or i.location ilike '%' || location_text || '%')
      and (company_text is null or i.company ilike '%' || company_text || '%')
      and (source_text is null or i.source ilike '%' || source_text || '%')
      and (role_text is null or lower(coalesce(i.central_intelligence->>'job_family','')) = lower(role_text))
      and (seniority_text is null or lower(coalesce(i.central_intelligence->>'seniority','')) = lower(seniority_text))
      and (workplace_text is null or lower(coalesce(i.central_intelligence->>'workplace_arrangement','')) = lower(workplace_text))
      and (employment_text is null or lower(coalesce(i.central_intelligence->>'employment_type','')) = lower(employment_text))
      and (industry_text is null or exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(i.central_intelligence->'industry_tags') = 'array'
            then i.central_intelligence->'industry_tags'
            else '[]'::jsonb
          end
        ) industry(value)
        where lower(industry.value) = lower(industry_text)
      ))
      and (skill_text is null or exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(i.central_intelligence->'skills') = 'array'
            then i.central_intelligence->'skills'
            else '[]'::jsonb
          end
        ) skill(value)
        where skill.value ilike '%' || skill_text || '%'
      ) or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) requirement(value)
        where concat_ws(' ', requirement.value->>'text', requirement.value->>'quote')
          ilike '%' || skill_text || '%'
      ))
      and (p_requirement_category is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where r.value->>'category' = p_requirement_category
      ))
      and (requirement_text is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where concat_ws(' ', r.value->>'text', r.value->>'context', r.value->>'quote')
          ilike '%' || requirement_text || '%'
      ))
      and (p_requirement_kind is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where coalesce(r.value->>'mandatory','false') =
          case when p_requirement_kind = 'mandatory' then 'true' else 'false' end
      ))
      and (p_min_fit is null or case
        when (i.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (i.fresh_eligibility->>'fitScore')::integer >= p_min_fit
        else false
      end)
      and (p_max_fit is null or case
        when (i.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (i.fresh_eligibility->>'fitScore')::integer <= p_max_fit
        else false
      end)
  ),
  categorized as (
    select
      f.*,
      case
        when f.applied then 'applied'
        when f.saved then 'saved'
        when (case
          when jsonb_typeof(f.central_intelligence->'requirements') = 'array'
          then jsonb_array_length(f.central_intelligence->'requirements') > 0
          else false
        end)
          and (case
            when jsonb_typeof(f.central_intelligence->'jobCoverageConfidence') = 'number'
            then (f.central_intelligence->>'jobCoverageConfidence')::numeric >= 0.85
            else false
          end)
        then case f.fresh_eligibility->>'eligibility'
          when 'QUALIFIED' then 'best'
          when 'NEEDS_REVIEW' then 'needs_review'
          when 'NOT_QUALIFIED' then 'not_qualified'
          else 'recent'
        end
        else 'recent'
      end as feed_category
    from filtered f
  ),
  counted as (
    select
      count(*) filter (
        where coalesce(p_category, 'all') = 'all' or feed_category = p_category
      ) as total_count,
      jsonb_build_object(
        'all', count(*),
        'best', count(*) filter (where feed_category = 'best'),
        'needs_review', count(*) filter (where feed_category = 'needs_review'),
        'not_qualified', count(*) filter (where feed_category = 'not_qualified'),
        'recent', count(*) filter (where feed_category = 'recent'),
        'saved', count(*) filter (where feed_category = 'saved'),
        'applied', count(*) filter (where feed_category = 'applied')
      ) as category_counts
    from categorized
  ),
  page_rows as (
    select *
    from categorized
    where coalesce(p_category, 'all') = 'all' or feed_category = p_category
    order by
      case
        when p_sort = 'fit' and (fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (fresh_eligibility->>'fitScore')::numeric
      end desc nulls last,
      feed_created_at desc nulls last,
      id asc
    limit page_size
    offset ((page_number::bigint - 1) * page_size)
  )
  select
    page_rows.id,
    page_rows.feed_created_at,
    coalesce(page_rows.saved, false),
    coalesce(page_rows.applied, false),
    page_rows.fresh_eligibility,
    counted.total_count,
    counted.category_counts
  from counted
  left join page_rows on true
  order by
    case
      when p_sort = 'fit' and (page_rows.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
      then (page_rows.fresh_eligibility->>'fitScore')::numeric
    end desc nulls last,
    page_rows.feed_created_at desc nulls last,
    page_rows.id asc;
end;
$$;

revoke all on function public.get_opportunity_feed_page(
  text,text,integer,integer,text,text,text,text,text,text,text,text,text,text,integer,integer,text,text,text
) from public, anon;

grant execute on function public.get_opportunity_feed_page(
  text,text,integer,integer,text,text,text,text,text,text,text,text,text,text,integer,integer,text,text,text
) to authenticated;

            then (jm.eligibility->'centralJobEvaluation'->>'requirementCount')::integer > 0
            else false
          end)
          and (case
            when jm.eligibility->'centralJobEvaluation'->>'confidence' ~ '^(0\\.[0-9]+|1(\\.0+)?)
        else null
      end as fresh_eligibility,
      coalesce(app.is_saved, false) as saved,
      coalesce(app.is_applied, false) as applied,
      app.latest_created_at,
      ci.value as central_intelligence
    from public.jobs j
    left join profile_version pv on true
    left join public.job_matches jm
      on jm.user_id = uid and jm.job_id = j.id
    left join lateral (
      select
        bool_or(a.status in ('saved','preparing','review_required','action_required','applying')) as is_saved,
        bool_or(a.status in ('applied','screening','assessment','interview','offer')) as is_applied,
        max(a.created_at) as latest_created_at
      from public.applications a
      where a.user_id = uid and a.job_id = j.id
    ) app on true
    left join lateral (
      select e.payload->'central_intelligence' as value, e.content_hash
      from public.job_enrichments e
      where e.job_id = j.id
        and e.quality_ok = true
        and e.degraded = false
        and e.content_hash = encode(
          extensions.digest(
            convert_to(
              pg_catalog.regexp_replace(
                pg_catalog.regexp_replace(j.description, '<[^>]*>', ' ', 'g'),
                '^[[:space:]]+|[[:space:]]+$',
                '',
                'g'
              ),
              'UTF8'
            ),
            'sha256'
          ),
          'hex'
        )
        and jsonb_typeof(e.payload->'central_intelligence') = 'object'
      order by e.enriched_at desc
      limit 1
    ) ci on true
    where j.active = true
  ),
  filtered as (
    select
      i.*,
      coalesce(
        i.saved_match_created_at,
        i.latest_created_at,
        i.published_at,
        i.discovered_at
      ) as feed_created_at
    from inventory i
    where
      (query_text is null or (
        coalesce(i.title,'') ilike '%' || query_text || '%'
        or coalesce(i.company,'') ilike '%' || query_text || '%'
        or coalesce(i.location,'') ilike '%' || query_text || '%'
        or coalesce(i.source,'') ilike '%' || query_text || '%'
        or coalesce(i.description,'') ilike '%' || query_text || '%'
        or coalesce(i.title_company_location, ''::tsvector) @@ pg_catalog.websearch_to_tsquery('simple', query_text)
        or coalesce(i.central_intelligence->>'job_family','') ilike '%' || query_text || '%'
        or exists (
          select 1
          from jsonb_array_elements_text(
            case
              when jsonb_typeof(i.central_intelligence->'skills') = 'array'
              then i.central_intelligence->'skills'
              else '[]'::jsonb
            end
          ) s(value)
          where s.value ilike '%' || query_text || '%'
        )
        or exists (
          select 1
          from jsonb_array_elements(
            case
              when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
              then i.central_intelligence->'requirements'
              else '[]'::jsonb
            end
          ) r(value)
          where concat_ws(' ', r.value->>'text', r.value->>'context', r.value->>'quote')
            ilike '%' || query_text || '%'
        )
      ))
      and (location_text is null or i.location ilike '%' || location_text || '%')
      and (company_text is null or i.company ilike '%' || company_text || '%')
      and (source_text is null or i.source ilike '%' || source_text || '%')
      and (role_text is null or lower(coalesce(i.central_intelligence->>'job_family','')) = lower(role_text))
      and (seniority_text is null or lower(coalesce(i.central_intelligence->>'seniority','')) = lower(seniority_text))
      and (workplace_text is null or lower(coalesce(i.central_intelligence->>'workplace_arrangement','')) = lower(workplace_text))
      and (employment_text is null or lower(coalesce(i.central_intelligence->>'employment_type','')) = lower(employment_text))
      and (industry_text is null or exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(i.central_intelligence->'industry_tags') = 'array'
            then i.central_intelligence->'industry_tags'
            else '[]'::jsonb
          end
        ) industry(value)
        where lower(industry.value) = lower(industry_text)
      ))
      and (skill_text is null or exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(i.central_intelligence->'skills') = 'array'
            then i.central_intelligence->'skills'
            else '[]'::jsonb
          end
        ) skill(value)
        where skill.value ilike '%' || skill_text || '%'
      ) or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) requirement(value)
        where concat_ws(' ', requirement.value->>'text', requirement.value->>'quote')
          ilike '%' || skill_text || '%'
      ))
      and (p_requirement_category is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where r.value->>'category' = p_requirement_category
      ))
      and (requirement_text is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where concat_ws(' ', r.value->>'text', r.value->>'context', r.value->>'quote')
          ilike '%' || requirement_text || '%'
      ))
      and (p_requirement_kind is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where coalesce(r.value->>'mandatory','false') =
          case when p_requirement_kind = 'mandatory' then 'true' else 'false' end
      ))
      and (p_min_fit is null or case
        when (i.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (i.fresh_eligibility->>'fitScore')::integer >= p_min_fit
        else false
      end)
      and (p_max_fit is null or case
        when (i.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (i.fresh_eligibility->>'fitScore')::integer <= p_max_fit
        else false
      end)
  ),
  categorized as (
    select
      f.*,
      case
        when f.applied then 'applied'
        when f.saved then 'saved'
        when (case
          when jsonb_typeof(f.central_intelligence->'requirements') = 'array'
          then jsonb_array_length(f.central_intelligence->'requirements') > 0
          else false
        end)
          and (case
            when jsonb_typeof(f.central_intelligence->'jobCoverageConfidence') = 'number'
            then (f.central_intelligence->>'jobCoverageConfidence')::numeric >= 0.85
            else false
          end)
        then case f.fresh_eligibility->>'eligibility'
          when 'QUALIFIED' then 'best'
          when 'NEEDS_REVIEW' then 'needs_review'
          when 'NOT_QUALIFIED' then 'not_qualified'
          else 'recent'
        end
        else 'recent'
      end as feed_category
    from filtered f
  ),
  counted as (
    select
      count(*) filter (
        where coalesce(p_category, 'all') = 'all' or feed_category = p_category
      ) as total_count,
      jsonb_build_object(
        'all', count(*),
        'best', count(*) filter (where feed_category = 'best'),
        'needs_review', count(*) filter (where feed_category = 'needs_review'),
        'not_qualified', count(*) filter (where feed_category = 'not_qualified'),
        'recent', count(*) filter (where feed_category = 'recent'),
        'saved', count(*) filter (where feed_category = 'saved'),
        'applied', count(*) filter (where feed_category = 'applied')
      ) as category_counts
    from categorized
  ),
  page_rows as (
    select *
    from categorized
    where coalesce(p_category, 'all') = 'all' or feed_category = p_category
    order by
      case
        when p_sort = 'fit' and (fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (fresh_eligibility->>'fitScore')::numeric
      end desc nulls last,
      feed_created_at desc nulls last,
      id asc
    limit page_size
    offset ((page_number::bigint - 1) * page_size)
  )
  select
    page_rows.id,
    page_rows.feed_created_at,
    coalesce(page_rows.saved, false),
    coalesce(page_rows.applied, false),
    page_rows.fresh_eligibility,
    counted.total_count,
    counted.category_counts
  from counted
  left join page_rows on true
  order by
    case
      when p_sort = 'fit' and (page_rows.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
      then (page_rows.fresh_eligibility->>'fitScore')::numeric
    end desc nulls last,
    page_rows.feed_created_at desc nulls last,
    page_rows.id asc;
end;
$$;

revoke all on function public.get_opportunity_feed_page(
  text,text,integer,integer,text,text,text,text,text,text,text,text,text,text,integer,integer,text,text,text
) from public, anon;

grant execute on function public.get_opportunity_feed_page(
  text,text,integer,integer,text,text,text,text,text,text,text,text,text,text,integer,integer,text,text,text
) to authenticated;

            then (jm.eligibility->'centralJobEvaluation'->>'confidence')::numeric >= 0.85
            else false
          end)
        then jm.eligibility
        else null
      end as fresh_eligibility,
      coalesce(app.is_saved, false) as saved,
      coalesce(app.is_applied, false) as applied,
      app.latest_created_at,
      ci.value as central_intelligence
    from public.jobs j
    left join profile_version pv on true
    left join public.job_matches jm
      on jm.user_id = uid and jm.job_id = j.id
    left join lateral (
      select
        bool_or(a.status in ('saved','preparing','review_required','action_required','applying')) as is_saved,
        bool_or(a.status in ('applied','screening','assessment','interview','offer')) as is_applied,
        max(a.created_at) as latest_created_at
      from public.applications a
      where a.user_id = uid and a.job_id = j.id
    ) app on true
    left join lateral (
      select e.payload->'central_intelligence' as value, e.content_hash
      from public.job_enrichments e
      where e.job_id = j.id
        and e.quality_ok = true
        and e.degraded = false
        and e.content_hash = encode(
          extensions.digest(
            convert_to(
              pg_catalog.regexp_replace(
                pg_catalog.regexp_replace(j.description, '<[^>]*>', ' ', 'g'),
                '^[[:space:]]+|[[:space:]]+$',
                '',
                'g'
              ),
              'UTF8'
            ),
            'sha256'
          ),
          'hex'
        )
        and jsonb_typeof(e.payload->'central_intelligence') = 'object'
      order by e.enriched_at desc
      limit 1
    ) ci on true
    where j.active = true
  ),
  filtered as (
    select
      i.*,
      coalesce(
        i.saved_match_created_at,
        i.latest_created_at,
        i.published_at,
        i.discovered_at
      ) as feed_created_at
    from inventory i
    where
      (query_text is null or (
        coalesce(i.title,'') ilike '%' || query_text || '%'
        or coalesce(i.company,'') ilike '%' || query_text || '%'
        or coalesce(i.location,'') ilike '%' || query_text || '%'
        or coalesce(i.source,'') ilike '%' || query_text || '%'
        or coalesce(i.description,'') ilike '%' || query_text || '%'
        or coalesce(i.title_company_location, ''::tsvector) @@ pg_catalog.websearch_to_tsquery('simple', query_text)
        or coalesce(i.central_intelligence->>'job_family','') ilike '%' || query_text || '%'
        or exists (
          select 1
          from jsonb_array_elements_text(
            case
              when jsonb_typeof(i.central_intelligence->'skills') = 'array'
              then i.central_intelligence->'skills'
              else '[]'::jsonb
            end
          ) s(value)
          where s.value ilike '%' || query_text || '%'
        )
        or exists (
          select 1
          from jsonb_array_elements(
            case
              when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
              then i.central_intelligence->'requirements'
              else '[]'::jsonb
            end
          ) r(value)
          where concat_ws(' ', r.value->>'text', r.value->>'context', r.value->>'quote')
            ilike '%' || query_text || '%'
        )
      ))
      and (location_text is null or i.location ilike '%' || location_text || '%')
      and (company_text is null or i.company ilike '%' || company_text || '%')
      and (source_text is null or i.source ilike '%' || source_text || '%')
      and (role_text is null or lower(coalesce(i.central_intelligence->>'job_family','')) = lower(role_text))
      and (seniority_text is null or lower(coalesce(i.central_intelligence->>'seniority','')) = lower(seniority_text))
      and (workplace_text is null or lower(coalesce(i.central_intelligence->>'workplace_arrangement','')) = lower(workplace_text))
      and (employment_text is null or lower(coalesce(i.central_intelligence->>'employment_type','')) = lower(employment_text))
      and (industry_text is null or exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(i.central_intelligence->'industry_tags') = 'array'
            then i.central_intelligence->'industry_tags'
            else '[]'::jsonb
          end
        ) industry(value)
        where lower(industry.value) = lower(industry_text)
      ))
      and (skill_text is null or exists (
        select 1
        from jsonb_array_elements_text(
          case
            when jsonb_typeof(i.central_intelligence->'skills') = 'array'
            then i.central_intelligence->'skills'
            else '[]'::jsonb
          end
        ) skill(value)
        where skill.value ilike '%' || skill_text || '%'
      ) or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) requirement(value)
        where concat_ws(' ', requirement.value->>'text', requirement.value->>'quote')
          ilike '%' || skill_text || '%'
      ))
      and (p_requirement_category is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where r.value->>'category' = p_requirement_category
      ))
      and (requirement_text is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where concat_ws(' ', r.value->>'text', r.value->>'context', r.value->>'quote')
          ilike '%' || requirement_text || '%'
      ))
      and (p_requirement_kind is null or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(i.central_intelligence->'requirements') = 'array'
            then i.central_intelligence->'requirements'
            else '[]'::jsonb
          end
        ) r(value)
        where coalesce(r.value->>'mandatory','false') =
          case when p_requirement_kind = 'mandatory' then 'true' else 'false' end
      ))
      and (p_min_fit is null or case
        when (i.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (i.fresh_eligibility->>'fitScore')::integer >= p_min_fit
        else false
      end)
      and (p_max_fit is null or case
        when (i.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (i.fresh_eligibility->>'fitScore')::integer <= p_max_fit
        else false
      end)
  ),
  categorized as (
    select
      f.*,
      case
        when f.applied then 'applied'
        when f.saved then 'saved'
        when (case
          when jsonb_typeof(f.central_intelligence->'requirements') = 'array'
          then jsonb_array_length(f.central_intelligence->'requirements') > 0
          else false
        end)
          and (case
            when jsonb_typeof(f.central_intelligence->'jobCoverageConfidence') = 'number'
            then (f.central_intelligence->>'jobCoverageConfidence')::numeric >= 0.85
            else false
          end)
        then case f.fresh_eligibility->>'eligibility'
          when 'QUALIFIED' then 'best'
          when 'NEEDS_REVIEW' then 'needs_review'
          when 'NOT_QUALIFIED' then 'not_qualified'
          else 'recent'
        end
        else 'recent'
      end as feed_category
    from filtered f
  ),
  counted as (
    select
      count(*) filter (
        where coalesce(p_category, 'all') = 'all' or feed_category = p_category
      ) as total_count,
      jsonb_build_object(
        'all', count(*),
        'best', count(*) filter (where feed_category = 'best'),
        'needs_review', count(*) filter (where feed_category = 'needs_review'),
        'not_qualified', count(*) filter (where feed_category = 'not_qualified'),
        'recent', count(*) filter (where feed_category = 'recent'),
        'saved', count(*) filter (where feed_category = 'saved'),
        'applied', count(*) filter (where feed_category = 'applied')
      ) as category_counts
    from categorized
  ),
  page_rows as (
    select *
    from categorized
    where coalesce(p_category, 'all') = 'all' or feed_category = p_category
    order by
      case
        when p_sort = 'fit' and (fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (fresh_eligibility->>'fitScore')::numeric
      end desc nulls last,
      feed_created_at desc nulls last,
      id asc
    limit page_size
    offset ((page_number::bigint - 1) * page_size)
  )
  select
    page_rows.id,
    page_rows.feed_created_at,
    coalesce(page_rows.saved, false),
    coalesce(page_rows.applied, false),
    page_rows.fresh_eligibility,
    counted.total_count,
    counted.category_counts
  from counted
  left join page_rows on true
  order by
    case
      when p_sort = 'fit' and (page_rows.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
      then (page_rows.fresh_eligibility->>'fitScore')::numeric
    end desc nulls last,
    page_rows.feed_created_at desc nulls last,
    page_rows.id asc;
end;
$$;

revoke all on function public.get_opportunity_feed_page(
  text,text,integer,integer,text,text,text,text,text,text,text,text,text,text,integer,integer,text,text,text
) from public, anon;

grant execute on function public.get_opportunity_feed_page(
  text,text,integer,integer,text,text,text,text,text,text,text,text,text,text,integer,integer,text,text,text
) to authenticated;
