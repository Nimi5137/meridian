-- Meridian notification and cron hardening.
--
-- Additive, backward-compatible migration that fixes three correctness and
-- security issues identified in the pre-deployment migration audit:
--
--   1. record_cron_run: The function was granted to `authenticated` but
--      updates `cron_jobs` by name with no ownership check. Any authenticated
--      user could spoof cron run results. Revoke EXECUTE from `authenticated`
--      and grant to `service_role` only — the scheduler runs under the
--      service-role client (adminClient).
--
--   2. mark_notifications_read: The function used `UPDATE ... RETURNING 1 INTO n`
--      which captured the literal value 1 (or NULL if no rows), not the count
--      of updated rows. Replace with `GET DIAGNOSTICS n = ROW_COUNT` after the
--      UPDATE. Signature, authorization, and return type are unchanged.
--
--   3. notify_user: Migration 2026112133200 added a 5-argument deduplicating
--      overload via CREATE OR REPLACE, which created a new function. The old
--      4-argument overload (non-deduplicating) still existed with its grant
--      to `authenticated`. The application's only call site
--      (src/lib/notifications/notifier.ts) uses 4 arguments, which the
--      5-argument overload satisfies via the default parameter. Drop the old
--      4-argument overload to remove the non-deduplicating bypass path.
--
-- No RLS policies are weakened. No new SECURITY DEFINER exposure is introduced.

-- --- 1. record_cron_run: restrict to service_role ---
--
-- The original migration (2026112130300) granted EXECUTE to authenticated
-- and revoked all from PUBLIC. Revoking from `authenticated` alone does NOT
-- remove privileges inherited through PUBLIC. Explicitly revoke from
-- PUBLIC and anon as well, then grant only to service_role.

revoke execute on function public.record_cron_run(text, text, text) from public;
revoke execute on function public.record_cron_run(text, text, text) from anon;
revoke execute on function public.record_cron_run(text, text, text) from authenticated;
grant execute on function public.record_cron_run(text, text, text) to service_role;

-- --- 2. mark_notifications_read: fix row count ---

create or replace function public.mark_notifications_read() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  update public.notifications set read_flag = true
  where user_id = auth.uid() and read_flag = false;
  get diagnostics n = row_count;
  return coalesce(n, 0);
end $$;

revoke all on function public.mark_notifications_read() from public;
grant execute on function public.mark_notifications_read() to authenticated;

-- --- 3. notify_user: drop the old 4-argument overload ---

-- The application calls notify_user with exactly 4 arguments
-- (p_user_id, p_type, p_title, p_message). The 5-argument overload
-- (created by 2026112133200_notification_dedup.sql) satisfies this call
-- via the default parameter p_dedup_key = null, preserving the
-- non-deduplicating behavior for existing callers while remaining idempotent
-- when a dedup_key is supplied.
--
-- The old 4-argument overload is a separate function that does NOT perform
-- deduplication. DROP it to remove the bypass path. If any caller still
-- needs a non-deduplicating notification, it can pass a null dedup_key
-- to the 5-argument function.

drop function if exists public.notify_user(uuid, text, text, text);

-- Verify the 5-argument overload is intact and correctly granted.
-- (CREATE OR REPLACE is idempotent; re-creating with the same body and
-- signature ensures the function exists with the correct definition.)
create or replace function public.notify_user(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_message text,
  p_dedup_key text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  result uuid;
begin
  if p_user_id is null or p_type is null or p_title is null or p_message is null then
    return null;
  end if;
  if p_type not in ('match_alert','subscription','security','system','application') then
    return null;
  end if;
  if p_dedup_key is not null and length(p_dedup_key) > 200 then
    return null;
  end if;
  insert into public.notifications(user_id, type, title, message, dedup_key)
  values (p_user_id, p_type, p_title, p_message, p_dedup_key)
  on conflict (user_id, dedup_key) where dedup_key is not null
  do nothing
  returning notif_id into result;
  return result;
end $$;

revoke all on function public.notify_user(uuid, text, text, text, text) from public;
grant execute on function public.notify_user(uuid, text, text, text, text) to authenticated;
