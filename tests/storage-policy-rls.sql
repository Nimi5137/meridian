-- Disposable, rollback-only metadata policy check on staging.
-- This does NOT call Storage HTTP APIs or create object bytes. Never delete
-- Storage metadata via SQL. All test metadata is rolled back.
begin;
insert into auth.users(id) values
 ('3c66a751-07f3-49af-90c1-8dc844f8c111'),
 ('3c66a751-07f3-49af-90c1-8dc844f8c112');

-- The application uses its server-only service-role client only after a clean
-- malware-scan verdict. Service role is allowed to create the object metadata.
set local role service_role;
insert into storage.objects(bucket_id,name)
values ('career-documents','3c66a751-07f3-49af-90c1-8dc844f8c111/transaction-check.pdf');

-- The owner can read their own object metadata; the second user cannot.
set local role authenticated;
set local request.jwt.claim.sub='3c66a751-07f3-49af-90c1-8dc844f8c111';
do $$
begin
 if (select count(*) from storage.objects where name='3c66a751-07f3-49af-90c1-8dc844f8c111/transaction-check.pdf') <> 1 then
   raise exception 'Owner cannot read own Storage metadata';
 end if;
 begin
   insert into storage.objects(bucket_id,name)
   values ('career-documents','3c66a751-07f3-49af-90c1-8dc844f8c112/direct-bypass.pdf');
   raise exception 'Authenticated direct Storage write bypass accepted';
 exception when insufficient_privilege then null;
 end;
end $$;

set local request.jwt.claim.sub='3c66a751-07f3-49af-90c1-8dc844f8c112';
do $$
begin
 if exists(select 1 from storage.objects where name='3c66a751-07f3-49af-90c1-8dc844f8c111/transaction-check.pdf') then
   raise exception 'Cross-user Storage metadata read accepted';
 end if;
end $$;
rollback;
