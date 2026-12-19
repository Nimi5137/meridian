-- Accept one Career Agent language proposal without treating it as a generic manual edit.
-- The RPC is the only path that may persist an accepted conversation_proposal source.
-- Existing languages must already be candidate-confirmed; otherwise the candidate
-- must review the entire section first so one accepted item cannot promote older facts.

create or replace function public.guard_profile_field_source_provenance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if new.source = 'conversation_proposal'
      and new.field = 'languages'
      and current_setting('meridian.allow_language_proposal_acceptance', true) = 'on' then
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.confidence := null;
      new.evidence := null;
    elsif current_setting('meridian.allow_profile_field_confirmation', true) = 'on' then
      -- Explicit candidate review changes acceptance, not the original source.
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.confidence := null;
      new.evidence := null;
    else
      new.review_state := case
        when new.source in ('manual','cv_import') then 'accepted'
        else 'pending'
      end;
      new.verification_level := case
        when new.source in ('manual','cv_import') then 'user_confirmed'
        else 'unverified'
      end;
      new.confidence := null;
      new.evidence := null;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.accept_language_profile_proposal(
  p_expected timestamptz,
  p_language text,
  p_level text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  current_row public.profiles%rowtype;
  current_languages jsonb;
  next_languages jsonb;
  language_name text := nullif(btrim(p_language), '');
  language_level text := upper(btrim(coalesce(p_level, '')));
  languages_confirmed boolean := false;
  current_level_rank integer;
  proposed_level_rank integer;
begin
  if uid is null
    or language_name is null
    or length(language_name) > 80
    or language_name ~ '[[:cntrl:]]'
    or language_level not in ('A1','A2','B1','B2','C1','C2') then
    return 'invalid';
  end if;

  select * into current_row
  from public.profiles
  where user_id = uid
  for update;

  if not found then
    if p_expected is not null then
      return 'changed';
    end if;

    insert into public.profiles(user_id, languages, updated_at)
    values (uid, '[]'::jsonb, clock_timestamp())
    on conflict (user_id) do nothing
    returning * into current_row;

    if not found then
      return 'changed';
    end if;
  elsif current_row.updated_at is distinct from p_expected then
    return 'changed';
  end if;

  current_languages := coalesce(current_row.languages, '[]'::jsonb);
  if jsonb_typeof(current_languages) is distinct from 'array' then
    return 'invalid';
  end if;
  if jsonb_array_length(current_languages) > 200 then
    return 'invalid';
  end if;

  select exists (
    select 1
    from public.profile_field_sources s
    where s.user_id = uid
      and s.field = 'languages'
      and s.review_state = 'accepted'
      and s.verification_level in ('user_confirmed','independently_verified')
  ) into languages_confirmed;

  if jsonb_array_length(current_languages) > 0 and not languages_confirmed then
    return 'needs_review';
  end if;

  proposed_level_rank := array_position(array['A1','A2','B1','B2','C1','C2'], language_level);
  select max(array_position(array['A1','A2','B1','B2','C1','C2'], upper(item->>'level')))
  into current_level_rank
  from jsonb_array_elements(current_languages) item
  where lower(btrim(coalesce(item->>'language', ''))) = lower(language_name);

  if current_level_rank is not null and current_level_rank >= proposed_level_rank then
    return 'unchanged';
  end if;

  select coalesce(jsonb_agg(item order by ordinal), '[]'::jsonb)
  into next_languages
  from jsonb_array_elements(current_languages) with ordinality as existing(item, ordinal)
  where lower(btrim(coalesce(item->>'language', ''))) <> lower(language_name);

  next_languages := next_languages || jsonb_build_array(jsonb_build_object(
    'language', language_name,
    'level', language_level,
    'verified', true
  ));

  update public.profiles
  set languages = next_languages,
      updated_at = clock_timestamp()
  where user_id = uid;

  -- Keep the normalized language table synchronized with the JSONB source.
  delete from public.profile_languages where user_id = uid;
  insert into public.profile_languages(user_id, language, cefr_level, verified, source, updated_at)
  select uid, normalized.language, normalized.level,
         normalized.verified, 'user', clock_timestamp()
  from (
    select distinct on (lower(btrim(item->>'language')))
      btrim(item->>'language') as language,
      upper(item->>'level') as level,
      (item->>'verified' = 'true') as verified
    from jsonb_array_elements(next_languages) item
    where jsonb_typeof(item) = 'object'
      and length(btrim(coalesce(item->>'language', ''))) between 1 and 80
      and upper(coalesce(item->>'level', '')) in ('A1','A2','B1','B2','C1','C2')
    order by lower(btrim(item->>'language'))
  ) normalized;

  -- A transaction-local marker lets the provenance guard distinguish this
  -- explicit candidate action from any ordinary attempt to label a proposal accepted.
  perform pg_catalog.set_config('meridian.allow_language_proposal_acceptance', 'on', true);
  insert into public.profile_field_sources(user_id, field, source, import_id, recorded_at)
  values (uid, 'languages', 'conversation_proposal', null, clock_timestamp())
  on conflict (user_id, field) do update
    set source = 'conversation_proposal',
        import_id = null,
        recorded_at = excluded.recorded_at;
  perform pg_catalog.set_config('meridian.allow_language_proposal_acceptance', 'off', true);

  return 'saved';
end;
$$;

revoke all on function public.accept_language_profile_proposal(timestamptz, text, text) from public;
grant execute on function public.accept_language_profile_proposal(timestamptz, text, text) to authenticated;
