-- Extend field-level provenance to the complete canonical vocabulary.
-- Existing unknown sources stay explicitly unverified; manual edits and
-- deliberately reviewed CV imports are candidate-confirmed, not independently
-- verified.
alter table public.profile_field_sources
  add column if not exists review_state text not null default 'pending',
  add column if not exists verification_level text not null default 'unverified',
  add column if not exists confidence numeric,
  add column if not exists evidence jsonb;

-- The original foundation migration restricted this column to seven scalar
-- fields. Structured confirmation and Career Agent proposals also record
-- provenance for JSONB sections, so expand the field whitelist before those
-- RPCs run.
alter table public.profile_field_sources
  drop constraint if exists profile_field_sources_field_check;
alter table public.profile_field_sources
  add constraint profile_field_sources_field_check
  check (field in (
    'full_name','headline','location','summary','skills','desired_roles','work_preferences',
    'languages','licenses','certifications','work_authorization',
    'employment_preferences','salary_expectations','career_goals','additional_qualifications'
  ));

alter table public.profile_field_sources
  drop constraint if exists profile_field_sources_source_check;
alter table public.profile_field_sources
  add constraint profile_field_sources_source_check
  check (source in ('unknown','manual','cv_import','conversation_proposal','external_source','inferred'));

alter table public.profile_field_sources
  add constraint profile_field_sources_review_state_check
    check (review_state in ('pending','accepted','rejected')),
  add constraint profile_field_sources_verification_level_check
    check (verification_level in ('unverified','user_confirmed','independently_verified')),
  add constraint profile_field_sources_confidence_check
    check (confidence is null or (confidence >= 0 and confidence <= 1)),
  add constraint profile_field_sources_evidence_object_check
    check (evidence is null or jsonb_typeof(evidence) = 'object');

update public.profile_field_sources
set review_state = case when source in ('manual','cv_import') then 'accepted' else 'pending' end,
    verification_level = case when source in ('manual','cv_import') then 'user_confirmed' else 'unverified' end
where true;

create or replace function public.guard_profile_field_source_provenance()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if current_setting('meridian.allow_profile_field_confirmation', true) = 'on' then
      -- Explicit review confirms the fact but does not rewrite its origin.
      new.review_state := 'accepted';
      new.verification_level := 'user_confirmed';
      new.confidence := null;
      new.evidence := null;
    else
      -- Ordinary user-scoped provenance writes cannot claim external proof.
      new.review_state := case
        when new.source in ('manual','cv_import') then 'accepted'
        else 'pending'
      end;
      new.verification_level := case
        when new.source in ('manual','cv_import') then 'user_confirmed'
        else 'unverified'
      end;
      new.confidence := null;
      new.evidence := null;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profile_field_source_provenance_guard on public.profile_field_sources;
create trigger profile_field_source_provenance_guard
before insert or update on public.profile_field_sources
for each row execute function public.guard_profile_field_source_provenance();

create index if not exists profile_field_sources_review_idx
  on public.profile_field_sources(user_id, review_state, verification_level);
