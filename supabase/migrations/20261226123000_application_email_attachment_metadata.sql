-- Store auditable metadata for files explicitly approved and sent with
-- an application email. File bytes remain with the email provider and are
-- never copied into the database or exposed through the application UI.
alter table public.application_email_messages
  add column if not exists attachments jsonb not null default '[]'::jsonb,
  add column if not exists approved_attachments_sha256 text;

alter table public.application_email_messages
  drop constraint if exists application_email_messages_attachments_check;

alter table public.application_email_messages
  add constraint application_email_messages_attachments_check
  check (
    jsonb_typeof(attachments) = 'array'
    and jsonb_array_length(attachments) <= 2
    and (direction = 'outbound' or jsonb_array_length(attachments) = 0)
  );

alter table public.application_email_messages
  drop constraint if exists application_email_messages_approved_attachments_sha256_check;

alter table public.application_email_messages
  add constraint application_email_messages_approved_attachments_sha256_check
  check (
    approved_attachments_sha256 is null
    or approved_attachments_sha256 ~ '^[a-f0-9]{64}$'
  );
