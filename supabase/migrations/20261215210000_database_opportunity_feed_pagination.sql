-- Database-side opportunity pagination. Only the requested page is returned;
-- fit/eligibility filters operate on current, versioned personal match snapshots.
create or replace function public.get_opportunity_feed_page(
  p_category text default 'all',
  p_sort text default 'date',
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
  central_intelligence jsonb,
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  page_number integer := greatest(coalesce(p_page, 1), 1);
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
  if coalesce(p_category, 'all') not in ('all','best','needs_review','not_qualified','recent','saved','applied') then
    raise exception 'Invalid opportunity category';
  end if;
  if coalesce(p_sort, 'date') not in ('date','fit') then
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
      jm.created_at as saved_match_created_at,
      case
        when jm.id is not null
          and pv.updated_at is not null
          and jm.profile_updated_at = pv.updated_at
          and jm.job_snapshot_hash is not null
          and jm.job_snapshot_hash = j.listing_snapshot_hash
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
      select e.payload->'central_intelligence' as value
      from public.job_enrichments e
      where e.job_id = j.id
        and e.quality_ok = true
        and e.degraded = false
        and e.content_hash = encode(
          extensions.digest(
            convert_to(
              pg_catalog.btrim(pg_catalog.regexp_replace(j.description, '<[^>]*>', ' ', 'g')),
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
        or coalesce(i.title_company_location, ''::tsvector) @@ pg_catalog.websearch_to_tsquery('simple', query_text)
        or coalesce(i.central_intelligence->>'job_family','') ilike '%' || query_text || '%'
        or exists (
          select 1
          from jsonb_array_elements_text(coalesce(i.central_intelligence->'skills','[]'::jsonb)) s(value)
          where s.value ilike '%' || query_text || '%'
        )
        or exists (
          select 1
          from jsonb_array_elements(coalesce(i.central_intelligence->'requirements','[]'::jsonb)) r(value)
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
        select 1 from jsonb_array_elements_text(coalesce(i.central_intelligence->'industry_tags','[]'::jsonb)) industry(value)
        where lower(industry.value) = lower(industry_text)
      ))
      and (skill_text is null or exists (
        select 1
        from jsonb_array_elements_text(coalesce(i.central_intelligence->'skills','[]'::jsonb)) skill(value)
        where skill.value ilike '%' || skill_text || '%'
      ) or exists (
        select 1
        from jsonb_array_elements(coalesce(i.central_intelligence->'requirements','[]'::jsonb)) requirement(value)
        where concat_ws(' ', requirement.value->>'text', requirement.value->>'quote')
          ilike '%' || skill_text || '%'
      ))
      and (p_requirement_category is null or exists (
        select 1 from jsonb_array_elements(coalesce(i.central_intelligence->'requirements','[]'::jsonb)) r(value)
        where r.value->>'category' = p_requirement_category
      ))
      and (requirement_text is null or exists (
        select 1 from jsonb_array_elements(coalesce(i.central_intelligence->'requirements','[]'::jsonb)) r(value)
        where concat_ws(' ', r.value->>'text', r.value->>'context', r.value->>'quote')
          ilike '%' || requirement_text || '%'
      ))
      and (p_requirement_kind is null or exists (
        select 1 from jsonb_array_elements(coalesce(i.central_intelligence->'requirements','[]'::jsonb)) r(value)
        where coalesce((r.value->>'mandatory')::boolean, false) = (p_requirement_kind = 'mandatory')
      ))
      and (p_min_fit is null or (
        i.fresh_eligibility is not null
        and (i.fresh_eligibility->>'fitScore')::integer >= p_min_fit
      ))
      and (p_max_fit is null or (
        i.fresh_eligibility is not null
        and (i.fresh_eligibility->>'fitScore')::integer <= p_max_fit
      ))
      and case coalesce(p_category,'all')
        when 'all' then true
        when 'best' then i.fresh_eligibility->>'eligibility' = 'QUALIFIED'
        when 'needs_review' then i.fresh_eligibility->>'eligibility' = 'NEEDS_REVIEW'
        when 'not_qualified' then i.fresh_eligibility->>'eligibility' = 'NOT_QUALIFIED'
        when 'saved' then i.saved and not i.applied
        when 'applied' then i.applied
        when 'recent' then i.fresh_eligibility is null and not i.saved and not i.applied
        else false
      end
  ),
  counted as (
    select count(*)::bigint as total_count from filtered
  ),
  page_rows as (
    select *
    from filtered
    order by
      case when p_sort = 'fit' then (fresh_eligibility->>'fitScore')::numeric end desc nulls last,
      feed_created_at desc nulls last,
      id asc
    limit page_size
    offset (page_number - 1) * page_size
  )
  select
    page_rows.id,
    page_rows.feed_created_at,
    page_rows.saved,
    page_rows.applied,
    page_rows.fresh_eligibility,
    page_rows.central_intelligence,
    counted.total_count
  from counted
  left join page_rows on true
  order by
    case when p_sort = 'fit' then (page_rows.fresh_eligibility->>'fitScore')::numeric end desc nulls last,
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
