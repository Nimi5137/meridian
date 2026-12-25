-- Repair the log_event sanitizer without changing its public RPC contract.
-- PostgreSQL jsonb_set requires a text[] path; the historical definition passed
-- a bare text key. Continue (rather than EXIT) when a sensitive key is skipped
-- so later non-sensitive keys remain available for structured diagnostics.
create or replace function public.log_event(
  p_level text, p_module text, p_event text, p_detail jsonb default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result uuid;
  uid uuid := auth.uid();
  key text;
  clean jsonb := '{}'::jsonb;
  sensitive text[] := ARRAY[
    'email','email_address','phone','ssn','address','dob','birthdate',
    'name','full_name','token','api_key','password','cv_content',
    'cover_letter_content','description_text'
  ];
begin
  if p_level is null or p_level not in ('debug','info','warn','error')
    or p_module is null or length(p_module) not between 1 and 60
    or p_event is null or length(p_event) not between 1 and 120 then
    return null;
  end if;

  if p_detail is not null and jsonb_typeof(p_detail) = 'object' then
    for key in select jsonb_object_keys(p_detail) loop
      if key = any(sensitive) then
        continue;
      end if;
      clean := jsonb_set(clean, ARRAY[key], p_detail -> key, true);
    end loop;
  end if;

  insert into public.app_logs(user_id, level, module, event, detail)
  values (uid, p_level, p_module, p_event, clean)
  returning log_id into result;
  return result;
end $$;

-- Preserve the existing SECURITY DEFINER boundary and exact grants.
revoke all on function public.log_event(text, text, text, jsonb) from public;
grant execute on function public.log_event(text, text, text, jsonb) to authenticated;
grant execute on function public.log_event(text, text, text, jsonb) to service_role;
