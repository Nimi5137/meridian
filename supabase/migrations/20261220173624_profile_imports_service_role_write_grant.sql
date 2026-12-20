-- The CV extraction action writes review proposals with the server-only
-- Supabase service-role client after the authenticated insert path is revoked.
-- Keep these privileges narrow; service_role bypasses RLS and must never be
-- exposed to browser clients.
grant insert, select on table public.profile_imports to service_role;
