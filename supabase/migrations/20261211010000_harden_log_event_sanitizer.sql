-- Recursively sanitize structured event details before they are persisted.
-- This fixes the previous EXIT-on-first-sensitive-key bug and prevents nested
-- sensitive fields and unbounded JSON payloads from entering app_logs.

create or replace function public._sanitize_log_detail(p_value jsonb, p_depth integer)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_type text;
  v_clean jsonb;
  v_key text;
  v_item jsonb;
  v_count integer := 0;
  v_sensitive constant text[] := array[
    'email','emailaddress','phone','phonenumber','ssn','address','dob',
    'birthdate','name','fullname','token','apikey','password',
    'authorization','accesstoken','refreshtoken','secret',
    'cv','cvcontent','resume','resumecontent','coverletter',
    'coverlettercontent','descriptiontext','prompt','input','output'
  ];
  v_normalized_key text;
begin
  if p_value is null then
    return 'null'::jsonb;
  end if;

  if p_depth is null or p_depth < 0 or p_depth > 5 then
    return to_jsonb('[depth limit]'::text);
  end if;

  -- Avoid recursively processing arbitrarily large values.
  if pg_catalog.octet_length(p_value::text) > 8192 then
    return pg_catalog.jsonb_build_object('_redacted', 'oversized');
  end if;

  v_type := pg_catalog.jsonb_typeof(p_value);

  if v_type = 'object' then
    v_clean := '{}'::jsonb;
    for v_key, v_item in
      select key, value
      from pg_catalog.jsonb_each(p_value)
      order by key
      limit 50
    loop
      v_count := v_count + 1;
      if pg_catalog.length(v_key) > 100 then
        continue;
      end if;

      v_normalized_key := pg_catalog.regexp_replace(
        pg_catalog.lower(v_key),
        '[^a-z0-9]',
        '',
        'g'
      );
      if v_normalized_key = any(v_sensitive) then
        continue;
      end if;

      v_clean := v_clean || pg_catalog.jsonb_build_object(
        v_key,
        public._sanitize_log_detail(v_item, p_depth + 1)
      );
    end loop;

    if (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(p_value)) > 50 then
      v_clean := v_clean || pg_catalog.jsonb_build_object('_truncated', true);
    end if;
    return v_clean;
  end if;

  if v_type = 'array' then
    v_clean := '[]'::jsonb;
    for v_item in
      select value
      from pg_catalog.jsonb_array_elements(p_value) with ordinality as a(value, ord)
      where ord <= 50
      order by ord
    loop
      v_clean := v_clean || pg_catalog.jsonb_build_array(
        public._sanitize_log_detail(v_item, p_depth + 1)
      );
    end loop;

    if (select pg_catalog.count(*) from pg_catalog.jsonb_array_elements(p_value)) > 50 then
      v_clean := v_clean || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('_truncated', true)
      );
    end if;
    return v_clean;
  end if;

  if v_type = 'string' and pg_catalog.length(p_value #>> '{}') > 1000 then
    return pg_catalog.to_jsonb(pg_catalog.left(p_value #>> '{}', 1000));
  end if;

  return p_value;
end;
$$;

-- The helper is an implementation detail called by the SECURITY DEFINER
-- logger. Client roles do not need to invoke it directly.
revoke all on function public._sanitize_log_detail(jsonb, integer) from public, anon, authenticated;

create or replace function public.log_event(
  p_level text,
  p_module text,
  p_event text,
  p_detail jsonb default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result uuid;
  uid uuid := auth.uid();
  clean jsonb := '{}'::jsonb;
begin
  if p_level is null or p_level not in ('debug','info','warn','error')
    or p_module is null or pg_catalog.length(p_module) not between 1 and 60
    or p_event is null or pg_catalog.length(p_event) not between 1 and 120 then
    return null;
  end if;

  if p_detail is not null and pg_catalog.jsonb_typeof(p_detail) = 'object' then
    clean := public._sanitize_log_detail(p_detail, 0);
  end if;

  insert into public.app_logs(user_id, level, module, event, detail)
  values (uid, p_level, p_module, p_event, clean)
  returning log_id into result;

  return result;
end;
$$;
