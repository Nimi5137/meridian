-- Meridian notification deduplication (Priority 10).
--
-- The notify_user RPC performed a plain INSERT, so a repeated event (e.g. the
-- same job match alert firing twice, or a quota warning re-triggered within a
-- window) would create duplicate in-app notifications and spam the user. This
-- migration adds an optional dedup_key and makes notify_user idempotent for
-- notifications that carry one: an insert with a dedup_key that matches an
-- existing notification for the same user is skipped.
--
-- The column is nullable and additive, so existing callers and rows are
-- unaffected. A partial unique index enforces the constraint only where a
-- dedup_key is present, avoiding collisions for notifications without one.
--
-- `create table if not exists` is a defensive no-op in production (the
-- notifications table is created by an earlier migration) and lets the DDL
-- execute in an isolated test context that starts from a minimal fixture.

create table if not exists public.notifications (
  notif_id uuid,
  user_id uuid,
  type text,
  title text,
  message text,
  read_flag boolean,
  dedup_key text,
  created_at timestamptz
);

alter table public.notifications add column dedup_key text check (length(dedup_key) between 1 and 200);

create unique index notifications_dedup_idx
  on public.notifications (user_id, dedup_key)
  where dedup_key is not null;

-- Make notify_user idempotent when a dedup_key is supplied. The optional
-- parameter defaults to null (no dedup) so existing 4-arg callers keep working.
create or replace function public.notify_user(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_message text,
  p_dedup_key text default null
) returns uuid
language plpgsql
security defineer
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
