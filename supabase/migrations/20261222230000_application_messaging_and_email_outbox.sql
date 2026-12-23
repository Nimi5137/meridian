-- Durable notification email delivery and owner-scoped employer conversations.
-- This migration is additive. Do not apply to a hosted database until the
-- migration-governance gate and staging schema verification are complete.

create table public.notification_email_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null unique references public.notifications(notif_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  recipient_email text not null check(length(recipient_email) between 3 and 320 and recipient_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  subject text not null check(length(subject) between 1 and 250),
  body text not null check(length(body) between 1 and 20000),
  status text not null default 'pending' check(status in ('pending','processing','sent','failed')),
  attempt_count integer not null default 0 check(attempt_count between 0 and 8),
  next_attempt_at timestamptz not null default clock_timestamp(),
  lease_token uuid,
  lease_until timestamptz,
  provider_message_id text check(length(provider_message_id)<=500),
  last_error_code text check(length(last_error_code)<=100),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  sent_at timestamptz,
  check((status='processing') = (lease_token is not null and lease_until is not null))
);
create index notification_email_outbox_due_idx
  on public.notification_email_outbox(status,next_attempt_at,created_at)
  where status in ('pending','processing');
alter table public.notification_email_outbox enable row level security;
revoke all on public.notification_email_outbox from anon,authenticated;
grant select,insert,update,delete on public.notification_email_outbox to service_role;

create or replace function public.claim_notification_email_outbox(
  p_lease uuid,
  p_limit integer default 25,
  p_lease_seconds integer default 90
)
returns table(
  id uuid,
  user_id uuid,
  notification_id uuid,
  recipient_email text,
  subject text,
  body text,
  attempt_count integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notification_email_outbox o
  set status='failed',lease_token=null,lease_until=null,last_error_code='worker_lease_exhausted',updated_at=clock_timestamp()
  where o.status='processing' and o.lease_until<clock_timestamp() and o.attempt_count>=8;

  if p_lease is null or p_limit is null or p_limit < 1 or p_limit > 100
     or p_lease_seconds is null or p_lease_seconds < 15 or p_lease_seconds > 600 then
    return;
  end if;

  return query
  with claimable as (
    select o.id
    from public.notification_email_outbox o
    where o.attempt_count < 8
      and (
        (o.status='pending' and o.next_attempt_at<=clock_timestamp())
        or (o.status='processing' and o.lease_until<clock_timestamp())
      )
    order by o.next_attempt_at,o.created_at
    for update skip locked
    limit p_limit
  )
  update public.notification_email_outbox o
  set status='processing',
      attempt_count=o.attempt_count+1,
      lease_token=p_lease,
      lease_until=clock_timestamp()+make_interval(secs=>p_lease_seconds),
      updated_at=clock_timestamp()
  from claimable c
  where o.id=c.id
  returning o.id,o.user_id,o.notification_id,o.recipient_email,o.subject,o.body,o.attempt_count;
end
$$;
revoke all on function public.claim_notification_email_outbox(uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.claim_notification_email_outbox(uuid,integer,integer) to service_role;

create or replace function public.finish_notification_email_outbox(
  p_id uuid,
  p_lease uuid,
  p_sent boolean,
  p_provider_message_id text default null,
  p_error_code text default null,
  p_retry_after_seconds integer default 300
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_attempt integer;
begin
  if p_id is null or p_lease is null or p_sent is null then return false; end if;
  select o.attempt_count into current_attempt
  from public.notification_email_outbox o
  where o.id=p_id and o.status='processing' and o.lease_token=p_lease
    and o.lease_until>clock_timestamp()
  for update;
  if not found then return false; end if;

  if p_sent then
    update public.notification_email_outbox
    set status='sent',sent_at=clock_timestamp(),
        provider_message_id=left(coalesce(p_provider_message_id,''),500),
        lease_token=null,lease_until=null,last_error_code=null,
        updated_at=clock_timestamp()
    where id=p_id and lease_token=p_lease;
  elsif current_attempt>=8 then
    update public.notification_email_outbox
    set status='failed',last_error_code=left(coalesce(p_error_code,'delivery_failed'),100),
        lease_token=null,lease_until=null,updated_at=clock_timestamp()
    where id=p_id and lease_token=p_lease;
  else
    update public.notification_email_outbox
    set status='pending',
        next_attempt_at=clock_timestamp()+make_interval(secs=>greatest(60,least(coalesce(p_retry_after_seconds,300),86400))),
        last_error_code=left(coalesce(p_error_code,'delivery_failed'),100),
        lease_token=null,lease_until=null,updated_at=clock_timestamp()
    where id=p_id and lease_token=p_lease;
  end if;
  return found;
end
$$;
revoke all on function public.finish_notification_email_outbox(uuid,uuid,boolean,text,text,integer) from public,anon,authenticated;
grant execute on function public.finish_notification_email_outbox(uuid,uuid,boolean,text,text,integer) to service_role;

create table public.application_email_threads (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check(provider in ('gmail','outlook')),
  employer_email text not null check(length(employer_email) between 3 and 320 and employer_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  employer_name text not null default '' check(length(employer_name)<=200),
  subject text not null check(length(subject) between 1 and 250),
  provider_thread_id text check(length(provider_thread_id)<=500),
  provider_conversation_id text check(length(provider_conversation_id)<=500),
  status text not null default 'open' check(status in ('open','closed')),
  last_message_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key(application_id,user_id) references public.applications(id,user_id) on delete cascade,
  unique(id,user_id)
);
create index application_email_threads_owner_idx
  on public.application_email_threads(user_id,application_id,updated_at desc);
create unique index application_email_threads_gmail_id_idx
  on public.application_email_threads(user_id,provider,provider_thread_id)
  where provider_thread_id is not null;
create unique index application_email_threads_outlook_id_idx
  on public.application_email_threads(user_id,provider,provider_conversation_id)
  where provider_conversation_id is not null;

create table public.application_email_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check(provider in ('gmail','outlook')),
  direction text not null check(direction in ('outbound','inbound')),
  status text not null check(status in ('draft','sending','sent','received','unknown','failed')),
  provider_message_id text check(length(provider_message_id)<=500),
  client_request_id uuid not null default gen_random_uuid(),
  rfc_message_id text check(length(rfc_message_id)<=500),
  from_email text not null check(length(from_email) between 3 and 320),
  to_email text not null check(length(to_email) between 3 and 320),
  subject text not null check(length(subject) between 1 and 250),
  body_text text not null check(length(body_text)<=20000),
  approved_at timestamptz,
  approved_body_sha256 text check(approved_body_sha256 is null or approved_body_sha256 ~ '^[a-f0-9]{64}$'),
  sent_at timestamptz,
  received_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  foreign key(thread_id,user_id) references public.application_email_threads(id,user_id) on delete cascade,
  check(
    (direction='inbound' and status='received' and received_at is not null)
    or
    (direction='outbound' and status in ('draft','sending','sent','unknown','failed'))
  ),
  check(status not in ('sending','sent','unknown') or (approved_at is not null and approved_body_sha256 is not null))
);
create unique index application_email_messages_request_idx
  on public.application_email_messages(user_id,client_request_id);
create index application_email_messages_thread_idx
  on public.application_email_messages(user_id,thread_id,created_at,id);
create unique index application_email_messages_provider_id_idx
  on public.application_email_messages(user_id,provider,provider_message_id)
  where provider_message_id is not null;

alter table public.application_email_threads enable row level security;
alter table public.application_email_messages enable row level security;
create policy application_email_threads_owner_read
  on public.application_email_threads for select to authenticated
  using(user_id=(select auth.uid()));
create policy application_email_messages_owner_read
  on public.application_email_messages for select to authenticated
  using(user_id=(select auth.uid()));
revoke all on public.application_email_threads,public.application_email_messages from anon,authenticated;
grant select on public.application_email_threads,public.application_email_messages to authenticated;
grant select,insert,update,delete on public.application_email_threads,public.application_email_messages to service_role;

-- Persist the in-app notice and its opted-in email outbox row atomically.
-- Authenticated callers may notify only themselves; the scheduled service
-- worker may notify any user. The email preference is read inside this
-- transaction so a concurrent preference change cannot be bypassed.
-- Keep SECURITY DEFINER implementation outside the exposed public API schema.
-- The public RPC below is an invoker wrapper with an explicit, narrow grant.
create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
grant usage on schema private to authenticated,service_role;

create or replace function private.notify_user_with_email_outbox_impl(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_message text,
  p_dedup_key text,
  p_email text,
  p_respect_preference_for_in_app boolean
)
returns table(notification_id uuid,email_queued boolean)
language plpgsql
security definer
set search_path = ''
as $notify$
declare
  v_notification_id uuid;
  v_existing_notification_id uuid;
  v_email_queued boolean := false;
  v_preference_key text;
  v_opted_in boolean := false;
begin
  if p_user_id is null or p_type is null or p_title is null or p_message is null
    or p_type not in ('match_alert','subscription','security','system','application')
    or length(p_title)>200 or length(p_message)>2000
    or (p_dedup_key is not null and length(p_dedup_key)>200) then
    return query select null::uuid,false;
    return;
  end if;

  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    if auth.uid() is distinct from p_user_id then
      return query select null::uuid,false;
      return;
    end if;
    -- Standard Supabase access tokens do not include an email_verified
    -- claim. Verify confirmation and address against auth.users server-side
    -- instead of relying on caller-supplied metadata or a custom JWT claim.
    if p_email is not null and not exists (
      select 1
      from auth.users u
      where u.id = p_user_id
        and u.email_confirmed_at is not null
        and lower(u.email) = lower(trim(p_email))
    ) then
      p_email := null;
    end if;
  end if;

  v_preference_key := case p_type
    when 'match_alert' then 'match_alerts'
    when 'subscription' then 'subscription_reminders'
    when 'security' then 'security_alerts'
    when 'application' then 'application_updates'
    else null
  end;

  if v_preference_key is not null then
    select case v_preference_key
      when 'match_alerts' then p.match_alerts
      when 'subscription_reminders' then p.subscription_reminders
      when 'security_alerts' then p.security_alerts
      when 'application_updates' then p.application_updates
      else false
    end into v_opted_in
    from public.notification_preferences p
    where p.user_id=p_user_id;
    v_opted_in := coalesce(v_opted_in,false);
  end if;

  if coalesce(p_respect_preference_for_in_app,false)
    and v_preference_key is not null and not v_opted_in then
    return query select null::uuid,false;
    return;
  end if;

  insert into public.notifications(user_id,type,title,message,dedup_key)
  values(p_user_id,p_type,p_title,p_message,p_dedup_key)
  on conflict(user_id,dedup_key) where dedup_key is not null
  do nothing
  returning notif_id into v_notification_id;

  -- A duplicate does not create another in-app notice. It may still complete
  -- a previously skipped email enqueue if the owner address/preference became
  -- available after the original event. The unique notification_id prevents
  -- duplicate outbox rows and SMTP delivery is still at-least-once.
  if v_notification_id is null and p_dedup_key is not null then
    select n.notif_id into v_existing_notification_id
    from public.notifications n
    where n.user_id=p_user_id and n.dedup_key=p_dedup_key;
  end if;
  if v_notification_id is null and v_existing_notification_id is null then
    return query select null::uuid,false;
    return;
  end if;

  if v_preference_key is not null and v_opted_in
    and p_email is not null
    and length(p_email) between 3 and 320
    and p_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    insert into public.notification_email_outbox(
      notification_id,user_id,recipient_email,subject,body
    ) values (
      coalesce(v_notification_id,v_existing_notification_id),p_user_id,p_email,p_title,p_message
    )
    on conflict(notification_id) do nothing;
    v_email_queued := found;
  end if;

  return query select v_notification_id,v_email_queued;
end
$notify$;

revoke all on function private.notify_user_with_email_outbox_impl(uuid,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function private.notify_user_with_email_outbox_impl(uuid,text,text,text,text,text,boolean) to authenticated,service_role;

create or replace function public.notify_user_with_email_outbox(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_message text,
  p_dedup_key text,
  p_email text,
  p_respect_preference_for_in_app boolean
)
returns table(notification_id uuid,email_queued boolean)
language sql
security invoker
set search_path = ''
as $wrapper$
  select *
  from private.notify_user_with_email_outbox_impl(
    p_user_id,p_type,p_title,p_message,p_dedup_key,p_email,p_respect_preference_for_in_app
  );
$wrapper$;

revoke all on function public.notify_user_with_email_outbox(uuid,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.notify_user_with_email_outbox(uuid,text,text,text,text,text,boolean) to authenticated,service_role;
