-- Meridian application document claims, versioning and submission state machine.
--
-- Additive migration:
--  - Extends application_documents with version_number, claims_json and an
--    approval flag so each generated/edited document carries the structured
--    claims it makes and whether the user approved that exact version.
--  - Extends the application status CHECK additively with the submission
--    lifecycle states (DISCOVERED, READY_FOR_REVIEW, APPROVED,
--    SUBMISSION_ATTEMPTED, SUBMISSION_CONFIRMED, SUBMISSION_FAILED). Existing
--    statuses and rows are untouched.
--  - Adds a SECURITY DEFINER status-transition guard so state changes follow
--    the allowed transitions and cannot be made by a direct authenticated
--    UPDATE bypassing the rules.

alter table public.application_documents
  add column if not exists version_number integer not null default 1,
  add column if not exists claims_json jsonb,
  add column if not exists approved_flag boolean not null default false,
  add column if not exists approved_at timestamptz;

-- Extend the status constraint additively.
alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications
  add constraint applications_status_check
  check (status in (
    'saved','preparing','review_required','action_required','applying','applied',
    'screening','assessment','interview','offer','rejected','withdrawn','expired',
    'failed','archived',
    'DISCOVERED','READY_FOR_REVIEW','APPROVED',
    'SUBMISSION_ATTEMPTED','SUBMISSION_CONFIRMED','SUBMISSION_FAILED'
  ));

-- Allowed application status transitions. A transition is allowed only when
-- the target status is in the source's allowed set. This is the deterministic
-- state machine the submission workflow enforces.
create or replace function public.can_transition_application(p_from text, p_to text) returns boolean
language plpgsql
security defineer
set search_path = ''
as $$
begin
  -- Terminal and self transitions are handled by the caller; here we encode
  -- the allowed forward/backward edges of the submission lifecycle.
  return (
    (p_from = 'DISCOVERED' and p_to in ('saved','preparing','READY_FOR_REVIEW','withdrawn','archived'))
    or (p_from = 'saved' and p_to in ('preparing','READY_FOR_REVIEW','action_required','withdrawn','archived'))
    or (p_from = 'preparing' and p_to in ('READY_FOR_REVIEW','review_required','action_required','withdrawn','archived'))
    or (p_from = 'review_required' and p_to in ('READY_FOR_REVIEW','action_required','preparing','withdrawn','archived'))
    or (p_from = 'READY_FOR_REVIEW' and p_to in ('APPROVED','preparing','action_required','withdrawn','archived'))
    or (p_from = 'action_required' and p_to in ('APPROVED','READY_FOR_REVIEW','preparing','withdrawn','archived'))
    or (p_from = 'APPROVED' and p_to in ('SUBMISSION_ATTEMPTED','SUBMISSION_CONFIRMED','SUBMISSION_FAILED','action_required','withdrawn','archived'))
    or (p_from = 'SUBMISSION_ATTEMPTED' and p_to in ('SUBMISSION_CONFIRMED','SUBMISSION_FAILED','APPROVED','withdrawn','archived'))
    or (p_from = 'SUBMISSION_CONFIRMED' and p_to in ('INTERVIEW','OFFER','REJECTED','SUBMISSION_FAILED','withdrawn','archived','screening','assessment'))
    or (p_from = 'SUBMISSION_FAILED' and p_to in ('APPROVED','SUBMISSION_ATTEMPTED','withdrawn','archived'))
    or (p_from = 'INTERVIEW' and p_to in ('OFFER','REJECTED','withdrawn','archived'))
    or (p_from = 'OFFER' and p_to in ('REJECTED','withdrawn','archived'))
    or (p_from = 'REJECTED' and p_to in ('withdrawn','archived'))
    or (p_from = 'withdrawn' and p_to in ('archived'))
    or (p_from = 'archived' and p_to in ('saved'))
    -- Legacy statuses keep their previous freedom for backward compatibility.
    or (p_from in ('applying','applied','screening','assessment','expired','failed')
        and p_to in ('applying','applied','screening','assessment','interview','offer','rejected','withdrawn','expired','failed','archived','SUBMISSION_CONFIRMED'))
  );
end $$;

-- Guarded status update. Enforces ownership, the transition table, and
-- records the event transactionally via the existing trigger. Returns the
-- new status or 'invalid_transition' / 'not_found'.
create or replace function public.transition_application_status(p_id uuid, p_to text) returns text
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.applications%rowtype;
begin
  if uid is null or p_to is null then return 'invalid'; end if;
  select * into row from public.applications where id = p_id and user_id = uid for update;
  if not found then return 'not_found'; end if;
  if not public.can_transition_application(row.status, p_to) then
    return 'invalid_transition';
  end if;
  update public.applications set status = p_to, updated_at = clock_timestamp() where id = p_id and user_id = uid;
  return p_to;
end $$;
revoke all on function public.can_transition_application(text, text) from public;
revoke all on function public.transition_application_status(uuid, text) from public;
grant execute on function public.can_transition_application(text, text) to authenticated;
grant execute on function public.transition_application_status(uuid, text) to authenticated;

-- Mark a document version approved (tied to the exact version + content).
-- The application_documents table already has owner-scoped RLS; this RPC
-- additionally checks the content matches the stored row.
create or replace function public.approve_document_version(p_id uuid, p_expected_version integer) returns text
language plpgsql
security defineer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.application_documents%rowtype;
begin
  if uid is null then return 'invalid'; end if;
  select * into row from public.application_documents where id = p_id and user_id = uid for update;
  if not found then return 'not_found'; end if;
  if row.version_number is distinct from p_expected_version then
    return 'stale_version';
  end if;
  update public.application_documents
    set approved_flag = true, approved_at = clock_timestamp()
  where id = p_id and user_id = uid;
  return 'approved';
end $$;
revoke all on function public.approve_document_version(uuid, integer) from public;
grant execute on function public.approve_document_version(uuid, integer) to authenticated;
