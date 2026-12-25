-- Optional private profile photos for CV generation.
-- The existing career-documents bucket and user-folder Storage policies are reused.

alter table public.profiles
  add column if not exists profile_photo_path text;

alter table public.profiles
  drop constraint if exists profiles_profile_photo_path_scope_check;

alter table public.profiles
  add constraint profiles_profile_photo_path_scope_check
  check (
    profile_photo_path is null
    or profile_photo_path ~ (
      '^' || user_id::text ||
      '/profile-photos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(jpg|png)$'
    )
  );

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png'
]::text[]
where id = 'career-documents';
