-- The ingestion DLQ is a backend-only write surface. The scheduled worker
-- authenticates with the Supabase service-role JWT, which intentionally has no
-- end-user auth.uid(). Gate on the actual service role instead of a user id.
-- Keep the existing payload allow-list and service_role-only EXECUTE grant.

create or replace function public.record_ingestion_dead_letter(
  p_task_id uuid,
  p_source text,
  p_board text,
  p_company text,
  p_reason text,
  p_payload jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result uuid;
begin
  if auth.role() is distinct from 'service_role' then
    return null;
  end if;
  if p_source is null or p_board is null or p_company is null or p_reason is null then
    return null;
  end if;
  if length(p_source) > 64 or length(p_board) > 100 or length(p_company) > 200 or length(p_reason) > 400 then
    return null;
  end if;

  insert into public.ingestion_dead_letters(
    task_id, source, board, company, reason, payload, resolved
  ) values (
    p_task_id, p_source, p_board, p_company, p_reason,
    jsonb_build_object(
      'source_job_id', coalesce(p_payload->>'source_job_id', ''),
      'canonical_url', coalesce(p_payload->>'canonical_url', ''),
      'title', coalesce(p_payload->>'title', '')
    ),
    false
  ) returning id into result;
  return result;
end $$;

revoke all on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) to service_role;
