create or replace function public.gdpr_export_master_cv_versions(p_user_id uuid)
returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(to_jsonb(r) order by r.version_number),
    '[]'::jsonb
  )
  from public.master_cv_versions as r
  where r.user_id = p_user_id;
$$;
revoke all on function public.gdpr_export_master_cv_versions(uuid) from public;
grant execute on function public.gdpr_export_master_cv_versions(uuid) to service_role;
