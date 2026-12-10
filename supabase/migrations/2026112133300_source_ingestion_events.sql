-- Meridian source ingestion observability events.
--
-- The Mission012 ingestion worker records a source health event after each
-- claimed task completes or fails. These events are the authoritative source
-- for source-level metrics (discovered, fetched, failed, consecutive_failures,
-- last_successful_crawl) consumed by the observability module
-- (src/lib/jobs/observability.ts). Without this table the worker's
-- `record_source_ingestion_event` RPC call would fail at runtime, and source
-- metrics would fall back to inferred-only values.
--
-- This table is operational observability data — it contains no personal data
-- and no secrets. Each row is one ingestion run's outcome for a source/board
-- pair: event type, commit counts, and optional error message.
--
-- The RPC is SECURITY DEFINER and granted to service_role only, because the
-- worker runs under the service-role client (adminClient). It does not check
-- auth.uid() — the table is not user-scoped. Input validation prevents
-- malformed or excessively large values.

create table public.source_ingestion_events (
  id uuid primary key default gen_random_uuid(),
  source text not null check(length(source) between 1 and 64),
  board text not null check(length(board) between 1 and 100),
  event text not null check(event in ('fetch_success', 'fetch_failure', 'crawl_complete', 'crawl_partial')),
  fetched integer not null default 0 check(fetched >= 0),
  created integer not null default 0 check(created >= 0),
  merged integer not null default 0 check(merged >= 0),
  rejected integer not null default 0 check(rejected >= 0),
  error text check(length(error) <= 400),
  created_at timestamptz not null default now()
);

create index on public.source_ingestion_events (source, board, created_at);
create index on public.source_ingestion_events (event, created_at);

alter table public.source_ingestion_events enable row level security;

-- Read policy: authenticated users can read events for observability. The
-- table holds no personal data, but it is still an operational surface.
create policy source_ingestion_events_read on public.source_ingestion_events
  for select to authenticated using (true);

-- Record a source ingestion health event. SECURITY DEFINER so the worker
-- (running under the service-role client) can append without a direct table
-- grant. Input validation rejects null, out-of-range, or malformed values.
-- This is best-effort observability: a failed event write never affects the
-- ingestion pipeline itself (the worker wraps the call in try/catch).
create function public.record_source_ingestion_event(
  p_source text,
  p_board text,
  p_event text,
  p_fetched integer,
  p_created integer,
  p_merged integer,
  p_rejected integer,
  p_error text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Validate required text parameters.
  if p_source is null or length(p_source) = 0 or length(p_source) > 64 then
    return;
  end if;
  if p_board is null or length(p_board) = 0 or length(p_board) > 100 then
    return;
  end if;
  -- Validate event type against the allowed vocabulary.
  if p_event is null or p_event not in ('fetch_success', 'fetch_failure', 'crawl_complete', 'crawl_partial') then
    return;
  end if;
  -- Validate counts: default to 0 for null, reject negatives.
  if p_fetched is null or p_fetched < 0 then
    return;
  end if;
  if p_created is null or p_created < 0 then
    return;
  end if;
  if p_merged is null or p_merged < 0 then
    return;
  end if;
  if p_rejected is null or p_rejected < 0 then
    return;
  end if;
  -- Truncate error to the column's maximum length rather than rejecting.
  insert into public.source_ingestion_events(
    source, board, event, fetched, created, merged, rejected, error
  ) values (
    p_source, p_board, p_event, p_fetched, p_created, p_merged, p_rejected,
    left(coalesce(p_error, ''), 400)
  );
end $$;

-- Service-role only: the worker runs under the service-role client. No
-- client-side (browser) caller should record ingestion events.
revoke all on function public.record_source_ingestion_event(text, text, text, integer, integer, integer, integer, text) from public;
grant execute on function public.record_source_ingestion_event(text, text, text, integer, integer, integer, integer, text) to service_role;

grant select on public.source_ingestion_events to authenticated;
grant select on public.source_ingestion_events to service_role;
