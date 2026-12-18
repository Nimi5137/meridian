-- Run only as a privileged operator on disposable staging data. All changes roll back.
begin;

insert into auth.users(id)
values
  ('00000000-0000-4000-8000-000000000021'),
  ('00000000-0000-4000-8000-000000000022');

insert into public.profiles(user_id, full_name)
values ('00000000-0000-4000-8000-000000000021', 'Candidate');

insert into public.original_cvs(
  id, user_id, storage_path, filename, size_bytes
) values (
  '00000000-0000-4000-8000-000000000023',
  '00000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000021/structured-test.pdf',
  'structured-test.pdf',
  1
);

insert into public.profile_imports(
  id, user_id, original_cv_id, proposed, provider, model
) values (
  '00000000-0000-4000-8000-000000000024',
  '00000000-0000-4000-8000-000000000021',
  '00000000-0000-4000-8000-000000000023',
  '{
    "full_name": "",
    "headline": "",
    "location": "",
    "summary": "",
    "skills": "",
    "career_entries": [{
      "kind": "experience",
      "title": "Software Engineer",
      "organization": "Example Ltd",
      "start_date": "2021-01-01",
      "end_date": "",
      "description": "Built internal tools.",
      "evidence_excerpt": "Software Engineer at Example Ltd"
    }]
  }'::jsonb,
  'test',
  'test'
);

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000021';

do $
begin
  begin
    insert into public.profile_imports(
      id, user_id, original_cv_id, proposed, provider, model
    ) values (
      '00000000-0000-4000-8000-000000000025',
      '00000000-0000-4000-8000-000000000021',
      '00000000-0000-4000-8000-000000000023',
      '{}'::jsonb,
      'forged',
      'forged'
    );
    raise exception 'Authenticated users can still manufacture CV import proposals';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000022';

do $
begin
  if public.apply_profile_import_with_entries(
    '00000000-0000-4000-8000-000000000024',
    null,
    array[]::text[],
    array[0]::integer[]
  ) <> 'not_found' then
    raise exception 'Cross-user import access was not denied';
  end if;
end;
$$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000021';

do $$
declare
  expected_version timestamptz;
begin
  select updated_at into expected_version
  from public.profiles
  where user_id = '00000000-0000-4000-8000-000000000021';

  if public.apply_profile_import_with_entries(
    '00000000-0000-4000-8000-000000000024',
    '2000-01-01 00:00:00+00'::timestamptz,
    array[]::text[],
    array[0]::integer[]
  ) <> 'changed' then
    raise exception 'Stale profile version was not rejected';
  end if;

  if public.apply_profile_import_with_entries(
    '00000000-0000-4000-8000-000000000024',
    expected_version,
    array[]::text[],
    array[0]::integer[]
  ) <> 'applied' then
    raise exception 'Structured CV import could not be applied';
  end if;

  if not exists (
    select 1 from public.career_entries
    where user_id = '00000000-0000-4000-8000-000000000021'
      and kind = 'experience'
      and title = 'Software Engineer'
      and organization = 'Example Ltd'
      and provenance_source = 'cv_import'
      and review_state = 'accepted'
      and verification_level = 'user_confirmed'
      and provenance_evidence->>'import_id' = '00000000-0000-4000-8000-000000000024'
      and provenance_evidence->>'excerpt' = 'Software Engineer at Example Ltd'
  ) then
    raise exception 'Imported career entry or provenance is incorrect';
  end if;

  if (select status from public.profile_imports
      where id = '00000000-0000-4000-8000-000000000024') <> 'reviewed' then
    raise exception 'Import was not marked reviewed';
  end if;
end;
$$;

rollback;
