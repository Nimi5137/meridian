-- Headcount job descriptions are employer-owned content, not licensed by
-- Headcount Labs. Keep source text transient and persist only the approved
-- facts + generated presentation. This is additive and intended for Staging
-- first; Production is not modified by this migration.

-- Remove any legacy raw description and legacy enrichment evidence for this
-- provider before installing the database-level guard. Reprocess current jobs
-- after the new workflow is enabled and separately approved.
delete from public.job_enrichments je
using public.jobs j
where je.job_id = j.id
  and j.source = 'headcountlabs';

update public.jobs
set description = '',
    content_hash = null
where source = 'headcountlabs'
  and (coalesce(description, '') <> '' or content_hash is not null);

create or replace function public.enforce_headcount_description_retention()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source = 'headcountlabs'
     and nullif(btrim(coalesce(new.description, '')), '') is not null then
    raise exception 'Headcount job descriptions must not be persisted in public.jobs';
  end if;

  if tg_op = 'UPDATE' then
    if old.source = 'headcountlabs'
       and new.source <> 'headcountlabs'
       and nullif(btrim(coalesce(new.description, '')), '') is not null then
      raise exception 'Headcount job descriptions must not be persisted in public.jobs';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_headcount_description_retention on public.jobs;
create trigger jobs_headcount_description_retention
before insert or update of source, description on public.jobs
for each row
execute function public.enforce_headcount_description_retention();

-- Keep only the current generated representation for a Headcount job. Older
-- hashes may carry obsolete derived material; no historical raw description
-- or stale extraction is retained after a source update.
create or replace function public.prune_headcount_enrichment_history()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.source = 'headcountlabs' and new.source <> 'headcountlabs' then
      -- Do not carry Headcount-derived content into a row after a source change.
      delete from public.job_enrichments where job_id = new.id;
    elsif new.source = 'headcountlabs' then
      delete from public.job_enrichments
      where job_id = new.id
        and (new.content_hash is null or content_hash <> new.content_hash);
    end if;
  elsif new.source = 'headcountlabs' then
    delete from public.job_enrichments
    where job_id = new.id
      and (new.content_hash is null or content_hash <> new.content_hash);
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_headcount_enrichment_retention on public.jobs;
create trigger jobs_headcount_enrichment_retention
after insert or update of source, content_hash on public.jobs
for each row
execute function public.prune_headcount_enrichment_history();

revoke all on function public.enforce_headcount_description_retention() from public, anon, authenticated;
revoke all on function public.prune_headcount_enrichment_history() from public, anon, authenticated;

comment on function public.enforce_headcount_description_retention() is
  'Prevents employer-owned Headcount job description text from being stored in public.jobs.';
comment on function public.prune_headcount_enrichment_history() is
  'Retains only the current derived Headcount job intelligence version; never stores source descriptions.';
