-- The account export endpoint reads ai_rate_windows only after authentication,
-- through the server-only service-role client, with an explicit user_id filter.
-- Do not grant SELECT to authenticated: the rate-limit table intentionally has
-- no authenticated read policy.
grant select on table public.ai_rate_windows to service_role;
