-- Harden staging views, internal functions, and user-scoped RLS policies.
-- All changes preserve the existing intended authenticated read/write model.

alter view public.active_ai_models set (security_invoker = true);
alter view public.job_source_board_canonical set (security_invoker = true);

-- Trigger functions are internal-only; direct RPC execution is not required.
revoke execute on function public.guard_application_submission() from public, anon, authenticated;
revoke execute on function public.guard_career_storage_insert() from public, anon, authenticated;
revoke execute on function public.lock_application_for_document() from public, anon, authenticated;
revoke execute on function public.record_application_event() from public, anon, authenticated;
revoke execute on function public.touch_application_questions() from public, anon, authenticated;
revoke execute on function public.touch_profile_on_career_entry() from public, anon, authenticated;

-- These operations belong to the trusted ingestion/notification backend.
revoke execute on function public.notify_user(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.notify_user(uuid, text, text, text, text) to service_role;

revoke execute on function public.replace_job_requirements(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.replace_job_requirements(uuid, jsonb) to service_role;

revoke execute on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_ingestion_dead_letter(uuid, text, text, text, text, jsonb) to service_role;

revoke execute on function public.resolve_ingestion_dead_letter(uuid) from public, anon, authenticated;
grant execute on function public.resolve_ingestion_dead_letter(uuid) to service_role;

-- This helper is a pure transition predicate and does not need elevated rights.
alter function public.can_transition_application(text, text) security invoker;
revoke execute on function public.can_transition_application(text, text) from public, anon;
grant execute on function public.can_transition_application(text, text) to authenticated, service_role;

-- Cache auth.uid() once per statement in these user-scoped RLS predicates.
alter policy agent_conversations_read on public.agent_conversations
  using (user_id = (select auth.uid()));
alter policy agent_messages_read on public.agent_messages
  using (user_id = (select auth.uid()));

-- Merge equivalent permissive jobs policies into one explicit OR predicate.
drop policy saved_job_read on public.jobs;
alter policy job_read on public.jobs
  using (
    active = true
    or exists (
      select 1
      from public.applications a
      where a.job_id = jobs.id
        and a.user_id = (select auth.uid())
    )
  );
