-- Canonical provenance for structured career entries.
-- Existing career_entries are user-entered through the authenticated profile UI;
-- backfill them as user-confirmed, never independently verified.
alter table public.career_entries
  add column if not exists provenance_source text not null default 'manual',
  add column if not exists review_state text not null default 'accepted',
  add column if not exists verification_level text not null default 'user_confirmed',
  add column if not exists provenance_confidence numeric,
  add column if not exists provenance_evidence jsonb;

alter table public.career_entries
  add constraint career_entries_provenance_source_check
    check (provenance_source in ('manual','cv_import','conversation_proposal','external_source','inferred','unknown')),
  add constraint career_entries_review_state_check
    check (review_state in ('pending','accepted','rejected')),
  add constraint career_entries_verification_level_check
    check (verification_level in ('unverified','user_confirmed','independently_verified')),
  add constraint career_entries_provenance_confidence_check
    check (provenance_confidence is null or (provenance_confidence >= 0 and provenance_confidence <= 1)),
  add constraint career_entries_provenance_evidence_object_check
    check (provenance_evidence is null or jsonb_typeof(provenance_evidence) = 'object');

-- The table previously only accepted manually-created entries. Preserve that
-- meaning, but make the level explicit. No existing fact is upgraded to
-- independent verification.
update public.career_entries
set provenance_source = 'manual',
    review_state = 'accepted',
    verification_level = 'user_confirmed'
where provenance_source = 'manual'
  and review_state = 'accepted'
  and verification_level = 'user_confirmed';

create or replace function public.guard_career_entry_provenance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      -- Authenticated users may add their own assertions, but cannot label
      -- them as externally sourced or independently verified.
      new.provenance_source := 'manual';
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.provenance_confidence := null;
      new.provenance_evidence := null;
    elsif
      new.kind is distinct from old.kind
      or new.title is distinct from old.title
      or new.organization is distinct from old.organization
      or new.start_date is distinct from old.start_date
      or new.end_date is distinct from old.end_date
      or new.description is distinct from old.description
    then
      -- Editing a fact is an explicit user confirmation of the edited value.
      new.provenance_source := 'manual';
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.provenance_confidence := null;
      new.provenance_evidence := null;
    else
      -- Provenance cannot be forged through an ordinary authenticated update.
      new.provenance_source := old.provenance_source;
      new.review_state := old.review_state;
      new.verification_level := old.verification_level;
      new.provenance_confidence := old.provenance_confidence;
      new.provenance_evidence := old.provenance_evidence;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists career_entry_provenance_guard on public.career_entries;
create trigger career_entry_provenance_guard
before insert or update on public.career_entries
for each row execute function public.guard_career_entry_provenance();

create index if not exists career_entries_user_review_idx
  on public.career_entries(user_id, review_state, verification_level);
