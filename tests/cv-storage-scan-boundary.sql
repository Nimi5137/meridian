-- Rollback-only check: authenticated users cannot bypass the CV scanner
-- by writing directly to Storage. Server actions use the server-only service role
-- only after a clean malware scan verdict.
begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000501');
set local role authenticated;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000501';
do $$ begin
  begin
    insert into storage.objects(bucket_id,name) values ('career-documents','00000000-0000-4000-8000-000000000501/direct-bypass.pdf');
    raise exception 'Direct authenticated CV upload unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
