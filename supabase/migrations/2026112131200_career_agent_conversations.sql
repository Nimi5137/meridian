-- Meridian Career Agent — durable conversation history.
--
-- Additive migration. The Career Agent conversation (askCareerAgent) currently
-- passes its turns client-side via the `previous` AgentState prop, so a page
-- refresh or navigation permanently discards the entire conversation. This
-- migration adds a durable conversation store: each user's Career Agent
-- conversation is persisted as a conversation row with ordered message rows,
-- so history survives page reloads and is available across sessions.
--
-- The table is user-scoped: RLS restricts every row to its owner. The
-- append_agent_message SECURITY DEFINER RPC writes a message for the current
-- auth.uid() (used by the server action, which runs under the user's auth
-- context), and a SECURITY DEFINER list_agent_conversation RPC reads the
-- conversation for the current user. Neither RPC is exposed to unauthenticated
-- clients (both are revoked from public, granted to authenticated).

create table public.agent_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agent_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.agent_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'agent')),
  text text not null check (length(text) between 1 and 20000),
  /** Deterministic grounding notes (JSON array of strings), agent messages only. */
  grounding jsonb not null default '[]'::jsonb,
  provider text check (length(provider) <= 64),
  model text check (length(model) <= 64),
  created_at timestamptz not null default now()
);

create index on public.agent_messages (conversation_id, created_at);
create index on public.agent_conversations (user_id, updated_at);

alter table public.agent_conversations enable row level security;
alter table public.agent_messages enable row level security;

-- Users can read their own conversations and messages.
create policy agent_conversations_read on public.agent_conversations
  for select to authenticated using (user_id = auth.uid());
create policy agent_messages_read on public.agent_messages
  for select to authenticated using (user_id = auth.uid());

-- Append a message to the user's (single) Career Agent conversation. The
-- conversation row is created on first use (idempotent). SECURITY DEFINER
-- so the server action can write under the caller's auth.uid(). The grounding
-- JSON is validated: it must be an array of strings.
create function public.append_agent_message(
  p_role text,
  p_text text,
  p_grounding jsonb,
  p_provider text,
  p_model text
) returns uuid
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  conv uuid;
  msg_id uuid;
begin
  if uid is null then
    return null;
  end if;
  if p_role is null or p_role not in ('user', 'agent') then
    return null;
  end if;
  if p_text is null or length(p_text) < 1 or length(p_text) > 20000 then
    return null;
  end if;
  -- Validate grounding is an array of strings.
  if p_grounding is not null and jsonb_typeof(p_grounding) is distinct from 'array' then
    p_grounding := '[]'::jsonb;
  end if;
  -- Ensure a conversation exists for this user (idempotent).
  select id into conv from public.agent_conversations where user_id = uid;
  if conv is null then
    insert into public.agent_conversations(user_id) values (uid) returning id into conv;
  end if;
  update public.agent_conversations set updated_at = now() where id = conv;
  insert into public.agent_messages(conversation_id, user_id, role, text, grounding, provider, model)
  values (conv, uid, p_role, p_text, coalesce(p_grounding, '[]'::jsonb), p_provider, p_model)
  returning id into msg_id;
  return msg_id;
end $$;

-- Load the user's Career Agent conversation as an ordered array of messages.
create function public.list_agent_conversation() returns jsonb
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  conv uuid;
  result jsonb;
begin
  if uid is null then
    return '[]'::jsonb;
  end if;
  select id into conv from public.agent_conversations where user_id = uid order by created_at limit 1;
  if conv is null then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(row_to_json(m) order by m.created_at asc), '[]'::jsonb) into result
  from public.agent_messages m where m.conversation_id = conv;
  return result;
end $$;

-- Reset the conversation (clear all messages) — user-initiated clear.
create function public.clear_agent_conversation() returns boolean
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  conv uuid;
begin
  if uid is null then return false; end if;
  select id into conv from public.agent_conversations where user_id = uid limit 1;
  if conv is not null then
    delete from public.agent_messages where conversation_id = conv;
    update public.agent_conversations set updated_at = now() where id = conv;
  end if;
  return true;
end $$;

revoke all on function public.append_agent_message(text, text, jsonb, text, text) from public;
grant execute on function public.append_agent_message(text, text, jsonb, text, text) to authenticated;

revoke all on function public.list_agent_conversation() from public;
grant execute on function public.list_agent_conversation() to authenticated;

revoke all on function public.clear_agent_conversation() from public;
grant execute on function public.clear_agent_conversation() to authenticated;

grant select on public.agent_conversations to authenticated;
grant select on public.agent_messages to authenticated;
grant insert on public.agent_conversations to authenticated;
grant insert on public.agent_messages to authenticated;
