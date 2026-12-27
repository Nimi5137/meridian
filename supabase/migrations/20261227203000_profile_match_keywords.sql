-- AI-suggested candidate match keywords with evidence and explicit user approval.
-- Suggestions are generated only on a user-initiated action from already
-- confirmed profile/career facts; they remain pending until individually accepted.
-- Each row is scoped to an exact source revision so edits automatically make
-- old suggestions ineligible for matching.

create table if not exists public.profile_match_keywords (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  keyword text not null check (length(btrim(keyword)) between 2 and 120),
  keyword_key text not null check (length(keyword_key) between 2 and 120),
  category text not null check (category in ('skill','tool','domain','responsibility','role')),
  source_ref text not null check (length(source_ref) between 1 and 120),
  evidence_quote text not null check (length(btrim(evidence_quote)) between 6 and 600),
  confidence numeric not null check (confidence between 0 and 1),
  provider text not null check (length(provider) between 1 and 40),
  model text not null check (length(model) between 1 and 160),
  profile_updated_at timestamptz not null,
  career_entries_updated_at timestamptz not null default 'epoch'::timestamptz,
  provenance_recorded_at timestamptz not null default 'epoch'::timestamptz,
  review_state text not null default 'pending' check (review_state in ('pending','accepted','rejected')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (
    user_id,
    profile_updated_at,
    career_entries_updated_at,
    provenance_recorded_at,
    keyword_key
  )
);

create index if not exists profile_match_keywords_current_idx
  on public.profile_match_keywords (
    user_id, review_state, profile_updated_at,
    career_entries_updated_at, provenance_recorded_at
  );

alter table public.profile_match_keywords enable row level security;
revoke all on public.profile_match_keywords from public, anon, authenticated;
grant select on public.profile_match_keywords to authenticated;
grant select, insert, update, delete on public.profile_match_keywords to service_role;

drop policy if exists profile_match_keywords_owner_read on public.profile_match_keywords;
create policy profile_match_keywords_owner_read
  on public.profile_match_keywords
  for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.review_profile_match_keyword(
  p_keyword_id uuid,
  p_accept boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  current_profile_updated_at timestamptz;
  current_entries_updated_at timestamptz;
  current_provenance_recorded_at timestamptz;
  keyword_row public.profile_match_keywords%rowtype;
begin
  if uid is null then
    raise exception 'Authentication required';
  end if;
  if p_keyword_id is null or p_accept is null then
    return 'invalid';
  end if;

  select p.updated_at
  into current_profile_updated_at
  from public.profiles p
  where p.user_id = uid;

  if not found then
    return 'profile_missing';
  end if;

  select coalesce(max(entry.updated_at), 'epoch'::timestamptz)
  into current_entries_updated_at
  from public.career_entries entry
  where entry.user_id = uid;

  select coalesce(max(source.recorded_at), 'epoch'::timestamptz)
  into current_provenance_recorded_at
  from public.profile_field_sources source
  where source.user_id = uid;

  select *
  into keyword_row
  from public.profile_match_keywords
  where id = p_keyword_id
    and user_id = uid
  for update;

  if not found then
    return 'not_found';
  end if;

  if keyword_row.profile_updated_at is distinct from current_profile_updated_at
    or keyword_row.career_entries_updated_at <> current_entries_updated_at
    or keyword_row.provenance_recorded_at <> current_provenance_recorded_at then
    return 'stale';
  end if;

  update public.profile_match_keywords
  set review_state = case when p_accept then 'accepted' else 'rejected' end,
      reviewed_at = clock_timestamp()
  where id = p_keyword_id
    and user_id = uid;

  return 'reviewed';
end;
$$;

revoke all on function public.review_profile_match_keyword(uuid,boolean) from public, anon;
grant execute on function public.review_profile_match_keyword(uuid,boolean) to authenticated;

-- Rank the full active opportunity inventory by confirmed-profile keyword relevance.
-- This score is a low-cost discovery signal, not an eligibility decision.
-- The central AI job extraction is shared; only candidate-confirmed profile fields
-- participate in the per-user keyword ranking.

create or replace function public.opportunity_keyword_tokens(p_text text)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(
    array_agg(distinct token order by token),
    array[]::text[]
  )
  from unnest(
    pg_catalog.regexp_split_to_array(
      pg_catalog.regexp_replace(
        pg_catalog.lower(
          pg_catalog.translate(
            normalize(coalesce(p_text, ''), NFKD),
            U&'\0300\0301\0302\0303\0304\0305\0306\0307\0308\0309\030a\030b\030c\030d\030e\030f\0310\0311\0312\0313\0314\0315\0316\0317\0318\0319\031a\031b\031c\031d\031e\031f\0320\0321\0322\0323\0324\0325\0326\0327\0328\0329\032a\032b\032c\032d\032e\032f\0330\0331\0332\0333\0334\0335\0336\0337\0338\0339\033a\033b\033c\033d\033e\033f\0340\0341\0342\0343\0344\0345\0346\0347\0348\0349\034a\034b\034c\034d\034e\034f\0350\0351\0352\0353\0354\0355\0356\0357\0358\0359\035a\035b\035c\035d\035e\035f\0360\0361\0362\0363\0364\0365\0366\0367\0368\0369\036a\036b\036c\036d\036e\036f',
            ''
          )
        ),
        '[^a-z0-9+#.]+',
        ' ',
        'g'
      ),
      '\s+'
    )
  ) as parts(token)
  where token <> ''
    and token <> all (array[
      'a','an','and','are','as','at','be','by','for','from','in','into','is','it',
      'of','on','or','our','the','to','with','you','your','ability','able','basic',
      'desired','experience','experienced','good','great','knowledge','level',
      'necessary','preferred','proficient','proven','required','requirements',
      'skill','skills','strong','working'
    ]::text[]);
$$;
revoke all on function public.opportunity_keyword_tokens(text) from public, anon;
grant execute on function public.opportunity_keyword_tokens(text) to authenticated, service_role;

create or replace function public.opportunity_keyword_score(
  p_job_skills jsonb,
  p_job_requirements jsonb,
  p_job_family text,
  p_candidate_skill_tokens text[],
  p_candidate_role_tokens text[]
)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  job_skill text;
  requirement jsonb;
  target_tokens text[];
  job_skill_values text[] := array[]::text[];
  seen_skills text[] := array[]::text[];
  total_skills integer := 0;
  matched_skills integer := 0;
  matching_tokens integer := 0;
  skill_coverage numeric := 0;
  job_role_tokens text[];
  matched_role_tokens integer := 0;
  role_coverage numeric := 0;
  candidate_skills text[] := coalesce(p_candidate_skill_tokens, array[]::text[]);
  candidate_roles text[] := coalesce(p_candidate_role_tokens, array[]::text[]);
begin
  -- Without confirmed candidate skills or extracted job skills, there is no
  -- meaningful keyword score. Do not manufacture a zero or a perfect score.
  if cardinality(candidate_skills) = 0 then
    return null;
  end if;

  -- Mirror scoreOpportunityKeywords(): skills first, then skill requirements,
  -- de-duplicate by normalized phrase, and cap at the first 20 job signals.
  if jsonb_typeof(p_job_skills) = 'array' then
    for job_skill in
      select value
      from jsonb_array_elements_text(p_job_skills) as item(value)
    loop
      job_skill := pg_catalog.btrim(job_skill);
      if job_skill <> '' and not (pg_catalog.lower(job_skill) = any(seen_skills)) then
        seen_skills := array_append(seen_skills, pg_catalog.lower(job_skill));
        job_skill_values := array_append(job_skill_values, job_skill);
      end if;
    end loop;
  end if;

  if jsonb_typeof(p_job_requirements) = 'array' then
    for requirement in
      select value
      from jsonb_array_elements(p_job_requirements) as item(value)
    loop
      if pg_catalog.lower(coalesce(requirement->>'category', '')) = 'skill' then
        job_skill := pg_catalog.btrim(coalesce(requirement->>'text', ''));
        if job_skill <> '' and not (pg_catalog.lower(job_skill) = any(seen_skills)) then
          seen_skills := array_append(seen_skills, pg_catalog.lower(job_skill));
          job_skill_values := array_append(job_skill_values, job_skill);
        end if;
      end if;
    end loop;
  end if;

  foreach job_skill in array job_skill_values[1:20]
  loop
    target_tokens := public.opportunity_keyword_tokens(job_skill);
    if cardinality(target_tokens) > 0 then
      total_skills := total_skills + 1;
      select count(*)::integer into matching_tokens
      from unnest(target_tokens) as target(token)
      where target.token = any(candidate_skills);
      if matching_tokens::numeric / cardinality(target_tokens) >= 0.6 then
        matched_skills := matched_skills + 1;
      end if;
    end if;
  end loop;

  if total_skills = 0 then
    return null;
  end if;

  skill_coverage := matched_skills::numeric / total_skills;
  job_role_tokens := public.opportunity_keyword_tokens(coalesce(p_job_family, ''));

  if cardinality(job_role_tokens) > 0 and cardinality(candidate_roles) > 0 then
    select count(*)::integer into matched_role_tokens
    from unnest(job_role_tokens) as role_token(token)
    where role_token.token = any(candidate_roles);
    role_coverage := matched_role_tokens::numeric / cardinality(job_role_tokens);
    return pg_catalog.round(100 * (skill_coverage * 0.85 + role_coverage * 0.15))::integer;
  end if;

  return pg_catalog.round(100 * skill_coverage)::integer;
end;
$$;
revoke all on function public.opportunity_keyword_score(jsonb, jsonb, text, text[], text[]) from public, anon;
grant execute on function public.opportunity_keyword_score(jsonb, jsonb, text, text[], text[]) to authenticated, service_role;

create or replace function public.get_opportunity_feed_page(
  p_category text default 'all',
  p_sort text default 'match',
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

  if coalesce(p_sort, 'match') not in ('date','fit','match') then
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
  with candidate_keyword_revision as (
    select
      (select p.updated_at from public.profiles p where p.user_id = uid) as profile_updated_at,
      coalesce(
        (select max(entry.updated_at) from public.career_entries entry where entry.user_id = uid),
        'epoch'::timestamptz
      ) as career_entries_updated_at,
      coalesce(
        (select max(source.recorded_at) from public.profile_field_sources source where source.user_id = uid),
        'epoch'::timestamptz
      ) as provenance_recorded_at
  ),
  candidate_keyword_context as (
    select
      coalesce((
        select array_agg(distinct term.token)
        from (
          select phrase.value
          from public.profiles p
          join public.profile_field_sources s
            on s.user_id = p.user_id
           and s.field = 'skills'
           and s.review_state = 'accepted'
           and s.verification_level in ('user_confirmed','independently_verified')
          cross join lateral unnest(
            pg_catalog.regexp_split_to_array(coalesce(p.skills, ''), '[,;\\n|•]+')
          ) as phrase(value)
          where p.user_id = uid
          union all
          select normalized.skill
          from public.profile_skills normalized
          where normalized.user_id = uid
            and normalized.verified = true
          union all
          select suggested.keyword
          from public.profile_match_keywords suggested
          cross join candidate_keyword_revision revision
          where suggested.user_id = uid
            and suggested.review_state = 'accepted'
            and suggested.category in ('skill','tool','domain','responsibility')
            and suggested.profile_updated_at is not distinct from revision.profile_updated_at
            and suggested.career_entries_updated_at = revision.career_entries_updated_at
            and suggested.provenance_recorded_at = revision.provenance_recorded_at
        ) skill_source
        cross join lateral unnest(public.opportunity_keyword_tokens(skill_source.value)) as term(token)
      ), array[]::text[]) as skill_tokens,
      coalesce((
        select array_agg(distinct term.token)
        from (
          select p.desired_roles as value
          from public.profiles p
          where p.user_id = uid
            and exists (
              select 1 from public.profile_field_sources s
              where s.user_id = p.user_id
                and s.field = 'desired_roles'
                and s.review_state = 'accepted'
                and s.verification_level in ('user_confirmed','independently_verified')
            )
          union all
          select p.headline as value
          from public.profiles p
          where p.user_id = uid
            and exists (
              select 1 from public.profile_field_sources s
              where s.user_id = p.user_id
                and s.field = 'headline'
                and s.review_state = 'accepted'
                and s.verification_level in ('user_confirmed','independently_verified')
            )
          union all
          select confirmed_entry.title as value
          from (
            select entry.title, entry.updated_at
            from public.career_entries entry
            where entry.user_id = uid
              and entry.review_state = 'accepted'
              and entry.verification_level in ('user_confirmed','independently_verified')
            order by entry.updated_at desc, entry.id
            limit 50
          ) confirmed_entry
          union all
          select suggested.keyword
          from public.profile_match_keywords suggested
          cross join candidate_keyword_revision revision
          where suggested.user_id = uid
            and suggested.review_state = 'accepted'
            and suggested.category = 'role'
            and suggested.profile_updated_at is not distinct from revision.profile_updated_at
            and suggested.career_entries_updated_at = revision.career_entries_updated_at
            and suggested.provenance_recorded_at = revision.provenance_recorded_at
        ) role_source
        cross join lateral unnest(
          pg_catalog.regexp_split_to_array(coalesce(role_source.value, ''), '[,;\\n|•]+')
        ) as phrase(value)
        cross join lateral unnest(public.opportunity_keyword_tokens(phrase.value)) as term(token)
      ), array[]::text[]) as role_tokens
  ),
  profile_version as (
    select profile_updated_at as updated_at
    from candidate_keyword_revision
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
      ci.value as central_intelligence,
      kw.keyword_relevance_score
    from public.jobs j
    cross join candidate_keyword_context ck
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
    left join lateral (
      select public.opportunity_keyword_score(
        ci.value->'skills',
        ci.value->'requirements',
        ci.value->>'job_family',
        ck.skill_tokens,
        ck.role_tokens
      ) as keyword_relevance_score
    ) kw on true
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
        when p_sort = 'match' then keyword_relevance_score
      end desc nulls last,
      case
        when p_sort = 'match' and (fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (fresh_eligibility->>'fitScore')::numeric
      end desc nulls last,
      case
        when p_sort = 'fit' and (fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
        then (fresh_eligibility->>'fitScore')::numeric
      end desc nulls last,
      case
        when p_sort = 'fit' then keyword_relevance_score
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
      when p_sort = 'match' then keyword_relevance_score
    end desc nulls last,
    case
      when p_sort = 'match' and (page_rows.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
      then (page_rows.fresh_eligibility->>'fitScore')::numeric
    end desc nulls last,
    case
      when p_sort = 'fit' and (page_rows.fresh_eligibility->>'fitScore') ~ '^(100|[0-9]{1,2})$'
      then (page_rows.fresh_eligibility->>'fitScore')::numeric
    end desc nulls last,
    case
      when p_sort = 'fit' then keyword_relevance_score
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


-- Include the new user-owned match keywords in the explicit GDPR export.
-- Keep the SECURITY DEFINER GDPR export RPC aligned with the affiliate
-- application profile column added in 20261227090000.
create or replace function public.gdpr_export_user(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  result jsonb;
begin
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id) then
    return null;
  end if;

  select jsonb_build_object(
    'exported_at', to_jsonb(now()),
    'profiles', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profiles where user_id = p_user_id) r)),
    'profile_skills', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_skills where user_id = p_user_id) r)),
    'profile_languages', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_languages where user_id = p_user_id) r)),
    'profile_work_authorizations', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_work_authorizations where user_id = p_user_id) r)),
    'profile_certifications', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_certifications where user_id = p_user_id) r)),
    'profile_licenses', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_licenses where user_id = p_user_id) r)),
    'profile_preferences', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_preferences where user_id = p_user_id) r)),
    'profile_field_sources', to_jsonb((select array_agg(row_to_json(r)) from (select * from public.profile_field_sources where user_id = p_user_id) r)),
    'profile_match_keywords', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,keyword,keyword_key,category,source_ref,evidence_quote,confidence,provider,model,profile_updated_at,career_entries_updated_at,provenance_recorded_at,review_state,reviewed_at,created_at from public.profile_match_keywords where user_id = p_user_id) r)),
    'career_entries', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,kind,title,organization,start_date,end_date,description,created_at,updated_at from public.career_entries where user_id = p_user_id) r)),
    'original_cvs', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,storage_path,filename,size_bytes,created_at from public.original_cvs where user_id = p_user_id) r)),
    'applications', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,status,notes,questions_version,created_at,updated_at from public.applications where user_id = p_user_id) r)),
    'application_documents', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,kind,content,provider,model,input_tokens,output_tokens,version_number,claims_json,approved_flag,approved_at,created_at from public.application_documents where user_id = p_user_id) r)),
    'application_questions', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,question,answer,sensitive,confirmed,created_at,updated_at from public.application_questions where user_id = p_user_id) r)),
    'reusable_answers', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,question,answer,sensitive,created_at,updated_at from public.reusable_answers where user_id = p_user_id) r)),
    'interviews', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,application_id,title,starts_at,timezone,location,notes,version,created_at,updated_at from public.interviews where user_id = p_user_id) r)),
    'agent_conversations', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,created_at,updated_at from public.agent_conversations where user_id = p_user_id) r)),
    'agent_messages', to_jsonb((select array_agg(row_to_json(r)) from (select id,conversation_id,user_id,role,text,grounding,provider,model,created_at from public.agent_messages where user_id = p_user_id) r)),
    'integration_connections', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,kind,account_email,connected_at from public.integration_connections where user_id = p_user_id) r)),
    'job_matches', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,job_id,analysis,provider,model,profile_updated_at,job_verified_at,created_at from public.job_matches where user_id = p_user_id) r)),
    'notifications', to_jsonb((select array_agg(row_to_json(r)) from (select notif_id,type,title,message,read_flag,created_at from public.notifications where user_id = p_user_id) r)),
    'ai_usage', to_jsonb((select array_agg(row_to_json(r)) from (select task,provider,model,input_tokens,output_tokens,estimated_cost_usd,outcome,created_at,finished_at from public.ai_usage_observations where user_id = p_user_id) r)),
    'ai_tasks', to_jsonb((select array_agg(row_to_json(r)) from (select task_id,type,status,model_used,provider,created_at,end_time from public.ai_tasks where user_id = p_user_id) r)),
    'ai_rate_windows', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,window_start,requests from public.ai_rate_windows where user_id = p_user_id) r)),
    'billing', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,stripe_customer_id,created_at from public.billing_customers where user_id = p_user_id) r)),
    'billing_subscriptions', to_jsonb((select array_agg(row_to_json(r)) from (select user_id,stripe_subscription_id,stripe_customer_id,status,price_id,current_period_end,updated_at from public.billing_subscriptions where user_id = p_user_id) r)),
    'affiliates', to_jsonb((select array_agg(row_to_json(r)) from (select id,user_id,referral_code,status,display_name,country_code,application_profile,terms_version,terms_settings_version,terms_accepted_at,verified_at,created_at from public.affiliates where user_id=p_user_id) r)),
    'affiliate_attributions', to_jsonb((select array_agg(row_to_json(r)) from (select id,referred_user_id,affiliate_id,click_id,attribution_method,attributed_at,first_paid_at,commission_expires_at,successful_payment_count,unlock_reached_at,locked_terms_version from public.affiliate_attributions where referred_user_id=p_user_id or affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_commissions', to_jsonb((select array_agg(row_to_json(r)) from (select c.id,c.invoice_id,c.settings_version,c.currency,c.eligible_revenue_minor,c.commission_minor,c.status,c.payable_at,c.created_at from public.affiliate_commissions c where c.referred_user_id=p_user_id or c.affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_invoice_events', to_jsonb((select array_agg(row_to_json(r)) from (select invoice_id,referred_user_id,affiliate_id,payment_number,paid_at,currency,eligible_revenue_minor,commission_minor,settings_version from public.affiliate_invoice_events where referred_user_id=p_user_id or affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_clicks', to_jsonb((select array_agg(row_to_json(r)) from (select c.id,c.affiliate_id,c.landing_path,c.referrer_host,c.clicked_at,c.expires_at from public.affiliate_clicks c join public.affiliates a on a.id=c.affiliate_id where a.user_id=p_user_id) r)),
    'affiliate_terms_versions', to_jsonb((select array_agg(row_to_json(r)) from (select version,commission_bps,commission_duration_months,attribution_window_days,payment_unlock_count,payout_minimum_minor,payout_currency,refund_hold_days,recruitment_open,geographic_scope,effective_at from public.affiliate_program_settings where version in (select terms_settings_version from public.affiliates where user_id=p_user_id)) r)),
    'affiliate_payouts', to_jsonb((select array_agg(row_to_json(r)) from (select p.id,p.provider,p.provider_reference,p.currency,p.amount_minor,p.status,p.requested_at,p.processed_at from public.affiliate_payouts p join public.affiliates a on a.id=p.affiliate_id where a.user_id=p_user_id) r)),
    'affiliate_payout_items', to_jsonb((select array_agg(row_to_json(r)) from (select i.payout_id,i.commission_id,i.amount_minor from public.affiliate_payout_items i join public.affiliate_payouts p on p.id=i.payout_id join public.affiliates a on a.id=p.affiliate_id where a.user_id=p_user_id) r)),
    'affiliate_commission_adjustments', to_jsonb((select array_agg(row_to_json(r)) from (select x.id,x.commission_id,x.invoice_id,x.currency,x.adjustment_minor,x.reason,x.created_at from public.affiliate_commission_adjustments x join public.affiliate_commissions c on c.id=x.commission_id where c.referred_user_id=p_user_id or c.affiliate_id in (select id from public.affiliates where user_id=p_user_id)) r))
  ) into result;

  return result;
end $function$;

revoke all on function public.gdpr_export_user(uuid) from public, anon, authenticated;
grant execute on function public.gdpr_export_user(uuid) to service_role;


-- Count the new rows in account deletion telemetry; actual removal remains
-- enforced by the auth.users foreign-key cascade.
create or replace function public.gdpr_delete_user(p_user_id uuid) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer := 0;
  n integer;
begin
  if p_user_id is null or not exists (select 1 from auth.users where id = p_user_id) then
    return 0;
  end if;
  select count(*) into n from public.applications where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.job_matches where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.notifications where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.ai_usage_observations where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.ai_tasks where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.app_logs where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.agent_messages where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.agent_conversations where user_id = p_user_id;
  removed := removed + n;
  select count(*) into n from public.profile_match_keywords where user_id = p_user_id;
  removed := removed + n;

  -- ON DELETE CASCADE removes the profile match keywords and every other
  -- auth-owned record. The count above keeps the export/delete response honest.
  delete from auth.users where id = p_user_id;
  return removed;
end $$;

revoke all on function public.gdpr_delete_user(uuid) from public;
grant execute on function public.gdpr_delete_user(uuid) to service_role;
