-- Rollback-only Storage metadata test for the CV malware-scan boundary.
-- Authenticated users may read/delete their own files, but cannot upload
-- directly. The server-side service role inserts only after a clean scan.
-- This does NOT call Storage HTTP APIs or create object bytes.
begin;
insert into auth.users(id) values
 ('3c66a751-07f3-49af-90c1-8dc844f8c111'),
 ('3c66a751-07f3-49af-90c1-8dc844f8c112');

set local role authenticated;
set local request.jwt.claim.sub='3c66a751-07f3-49af-90c1-8dc844f8c111';
do $$ begin
  begin
    insert into storage.objects(bucket_id,name)
    values ('career-documents','3c66a751-07f3-49af-90c1-8dc844f8c111/direct-upload.pdf');
    raise exception 'Direct authenticated upload unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end $$;

-- A scanned upload is written by the server-side service role.
set local role service_role;
insert into storage.objects(bucket_id,name)
values ('career-documents','3c66a751-07f3-49af-90c1-8dc844f8c111/scanned-clean.pdf');

-- The owner can read its own scanner-approved object metadata.
set local role authenticated;
set local request.jwt.claim.sub='3c66a751-07f3-49af-90c1-8dc844f8c111';
do $$ begin
  if (select count(*) from storage.objects where name='3c66a751-07f3-49af-90c1-8dc844f8c111/scanned-clean.pdf') <> 1 then
    raise exception 'Owner cannot read scanner-approved metadata';
  end if;
end $$;

-- A different user cannot see the owner's object.
set local request.jwt.claim.sub='3c66a751-07f3-49af-90c1-8dc844f8c112';
do $$ begin
  if exists(select 1 from storage.objects where name='3c66a751-07f3-49af-90c1-8dc844f8c111/scanned-clean.pdf') then
    raise exception 'Cross-user Storage read unexpectedly succeeded';
  end if;
end $$;

rollback;
