-- Proactive matching reads candidate-owned evidence through the service-role worker.
-- RLS remains enabled; service_role is granted only the SELECT privilege needed by
-- the worker's user-scoped queries. No write privileges are added to these tables.
grant select on table
  public.profiles,
  public.profile_field_sources,
  public.career_entries,
  public.notification_preferences
to service_role;
