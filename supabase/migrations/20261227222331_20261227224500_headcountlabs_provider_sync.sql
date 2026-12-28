-- Durable, service-side provider cursors for incremental job-source adapters.
-- The worker advances these only after the listing batch and task lease commit.
ALTER TABLE public.job_boards
  ADD COLUMN IF NOT EXISTS provider_cursor text,
  ADD COLUMN IF NOT EXISTS provider_checkpoint_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'job_boards_provider_cursor_length_check'
      AND conrelid = 'public.job_boards'::regclass
  ) THEN
    ALTER TABLE public.job_boards
      ADD CONSTRAINT job_boards_provider_cursor_length_check
      CHECK (provider_cursor IS NULL OR length(provider_cursor) <= 2048);
  END IF;
END $$;

COMMENT ON COLUMN public.job_boards.provider_cursor IS
  'Opaque provider continuation cursor. Stored server-side; never exposed to users.';
COMMENT ON COLUMN public.job_boards.provider_checkpoint_at IS
  'Provider snapshot watermark corresponding to the last fully consumed change-feed window.';
