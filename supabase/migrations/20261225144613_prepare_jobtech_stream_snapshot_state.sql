-- Prepare a durable state record for the JobTech JobStream snapshot -> stream
-- bootstrap. The board is intentionally disabled until the worker orchestration
-- code is deployed and the operator explicitly enables it in Staging.

CREATE TABLE IF NOT EXISTS public.jobtech_stream_sync_state (
  source text NOT NULL DEFAULT 'jobtech_stream',
  board text NOT NULL DEFAULT 'all',
  status text NOT NULL DEFAULT 'not_started',
  snapshot_started_at timestamptz,
  snapshot_completed_at timestamptz,
  stream_cursor timestamptz,
  last_snapshot_records bigint,
  last_snapshot_bytes bigint,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT jobtech_stream_sync_state_pkey PRIMARY KEY (source, board),
  CONSTRAINT jobtech_stream_sync_state_source_check CHECK (source = 'jobtech_stream'),
  CONSTRAINT jobtech_stream_sync_state_board_check CHECK (board = 'all'),
  CONSTRAINT jobtech_stream_sync_state_status_check
    CHECK (status IN ('not_started', 'snapshot_running', 'snapshot_complete', 'streaming', 'error')),
  CONSTRAINT jobtech_stream_sync_state_snapshot_check
    CHECK (snapshot_completed_at IS NULL OR snapshot_started_at IS NOT NULL),
  CONSTRAINT jobtech_stream_sync_state_cursor_check
    CHECK (stream_cursor IS NULL OR snapshot_completed_at IS NOT NULL),
  CONSTRAINT jobtech_stream_sync_state_error_length_check
    CHECK (last_error IS NULL OR length(last_error) <= 2000)
);

ALTER TABLE public.jobtech_stream_sync_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.jobtech_stream_sync_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.jobtech_stream_sync_state TO service_role;

COMMENT ON TABLE public.jobtech_stream_sync_state IS
  'Service-role-only durable state for the JobTech JobStream full snapshot and incremental stream cursor.';

-- The existing 15-minute lease is insufficient for a ~300 MB streamed
-- snapshot. Refresh it between committed batches, but only while the caller
-- still owns a live lease. Expired or replaced leases cannot be resurrected.
CREATE OR REPLACE FUNCTION public.renew_ingestion_task_lease(
  p_id uuid,
  p_token uuid,
  p_lease_seconds integer DEFAULT 900
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  renewed_until timestamptz;
BEGIN
  IF p_lease_seconds IS NULL OR p_lease_seconds < 60 OR p_lease_seconds > 900 THEN
    RAISE EXCEPTION 'Invalid ingestion lease duration';
  END IF;

  UPDATE public.ingestion_tasks
  SET lease_until = clock_timestamp() + make_interval(secs => p_lease_seconds)
  WHERE id = p_id
    AND status = 'running'
    AND lease_token = p_token
    AND lease_until IS NOT NULL
    AND lease_until > clock_timestamp()
  RETURNING lease_until INTO renewed_until;

  IF renewed_until IS NULL THEN
    RAISE EXCEPTION 'Lease lost';
  END IF;

  RETURN renewed_until;
END;
$function$;

REVOKE ALL ON FUNCTION public.renew_ingestion_task_lease(uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.renew_ingestion_task_lease(uuid, uuid, integer) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.renew_ingestion_task_lease(uuid, uuid, integer) TO service_role;

-- Create the future full-dataset board but keep it disabled until the matching
-- snapshot bootstrap handler is deployed and explicitly enabled.
INSERT INTO public.job_boards (source, board, company, enabled, interval_minutes, next_run_at)
VALUES (
  'jobtech_stream',
  'all',
  'Swedish Public Employment Service',
  false,
  15,
  now()
)
ON CONFLICT (source, board) DO UPDATE
SET
  company = EXCLUDED.company,
  enabled = false,
  interval_minutes = EXCLUDED.interval_minutes,
  next_run_at = EXCLUDED.next_run_at;

-- Keep the old 24-hour sample board disabled; it is not a full-dataset feed.
UPDATE public.job_boards
SET enabled = false
WHERE source = 'jobtech_stream'
  AND board = 'recent24h';
