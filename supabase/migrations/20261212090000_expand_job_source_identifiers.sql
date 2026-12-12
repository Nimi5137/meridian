-- Expand the durable ingestion queue to support provider-neutral source IDs.
-- Provider IDs remain bounded, lowercase identifiers; no arbitrary URLs or
-- provider configuration can be supplied through the job_boards table.

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select conname
    from pg_constraint
    where conrelid = 'public.job_boards'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%source = any%'
  loop
    execute format('alter table public.job_boards drop constraint %I', constraint_name);
  end loop;
end
$$;

alter table public.job_boards
  add constraint job_boards_source_identifier_check
  check (source ~ '^[a-z][a-z0-9_]{0,63}$');

comment on constraint job_boards_source_identifier_check on public.job_boards is
  'Allows bounded provider adapter IDs; adapter registration and permissions remain server-side.';
