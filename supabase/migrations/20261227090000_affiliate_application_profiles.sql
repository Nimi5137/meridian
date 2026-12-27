-- Store a structured partner application profile without collecting payment credentials.
alter table public.affiliates
  add column if not exists application_profile jsonb not null default '{}'::jsonb;

alter table public.affiliates
  drop constraint if exists affiliates_application_profile_object;

alter table public.affiliates
  add constraint affiliates_application_profile_object
  check (jsonb_typeof(application_profile) = 'object');

-- Clear submitted partner-profile details when an account is deleted. Accounting
-- records remain pseudonymized according to the existing affiliate retention policy.
create or replace function public.anonymize_deleted_affiliate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.user_id is not null and new.user_id is null then
    new.display_name := 'Deleted affiliate';
    new.status := 'suspended';
    new.country_code := null;
    new.payout_provider := null;
    new.payout_account_ref := null;
    new.application_profile := '{}'::jsonb;
    new.updated_at := now();
    delete from public.affiliate_clicks where affiliate_id = old.id;
  end if;
  return new;
end
$$;

revoke all on function public.anonymize_deleted_affiliate() from public, anon, authenticated;
