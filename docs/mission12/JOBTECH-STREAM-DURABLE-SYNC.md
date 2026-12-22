# JobTech JobStream durable delta synchronization

## Scope

The existing `jobtech_stream` adapter now treats JobStream v2 as an incremental change feed. It is not a full-catalogue importer and does not download `/v2/snapshot`.

## Change handling

- Active advertisements are mapped into the normal ingestion pipeline and are marked verified at the response's `updated-before` time.
- Explicit removal events are returned separately as source job IDs; they are never passed to the normal job-ad normalizer as if they were complete listings.
- The worker resolves each removal against the claimed `(source, board, source_job_id)` provenance link and updates the canonical job through the same lease-fenced batch RPC used for new/updated ads.
- An internal `meridian_removed_source_links` marker is stored in the existing `jobs.source_meta` JSON. Provenance rows remain for audit/history. A canonical job closes only when all known source links are marked removed; a live representation from another source keeps it open.
- A later active update clears its source-link removal marker and reopens a previously closed canonical listing.
- If an ad appears as both removed and active in the same response window, the active representation takes precedence.

## Cursor and retries

The source's last fully successful `crawl_complete` row in `source_ingestion_events` is the durable watermark. The worker subtracts a two-minute overlap and passes explicit `updated-after` and `updated-before` values to JobStream. Reprocessing an overlap is safe because listing upserts and removal markers are idempotent.

Only a fully processed fetch with every lease-fenced batch committed records `crawl_complete`. A partial response records `crawl_partial`; the next attempt reads the previous `crawl_complete` watermark and replays that window. A source-events query failure blocks the fetch rather than guessing a new cursor.

JobStream removal events are retained for 90 days. If the last successful cursor is older than 90 days, the worker refuses to continue and requires a new snapshot bootstrap rather than silently losing removals.

The adapter retains bounded request limits: up to 50 events by default (hard cap 100) and a 16 MiB response by default (hard cap 32 MiB). A capped response remains `partial`; it does not advance the watermark. If a board routinely reaches the cap, stop and redesign the request window/bootstrap rather than weakening the limits.

## Snapshot bootstrap and activation gate

A complete first-time import is a separate task: `/v2/snapshot` is a large JSON Lines dataset and must be processed as a bounded stream of lease-fenced batches, not buffered into one in-memory array. That snapshot bootstrap is not implemented by this adapter.

**Do not enable a recurring JobStream board or claim complete Swedish coverage based only on the 24-hour delta fallback.** The current staging `jobtech_stream/recent24h` sample board remains disabled; this change adds no registrations, board rows, migrations or live crawls. A full snapshot/bootstrap and a controlled staging verification are still required before activation.

## Configuration

- `JOBTECH_STREAM_UPDATED_AFTER` and `JOBTECH_STREAM_UPDATED_BEFORE` are normally supplied by the worker from the last successful event watermark; direct adapter callers may provide them for deterministic tests.
- With no cursor, the adapter uses at most the last 24 hours as a bounded delta sample. This is not a snapshot.
- `JOBTECH_STREAM_API_KEY` is optional and passed in the `api-key` header only when configured. The current v2 Swagger does not declare a security scheme, while older onboarding material mentions API-key authentication; verify access requirements for the deployed endpoint rather than assuming either mode.

## Validation

The synthetic tests exercise JSON Lines active/removal records, active-over-removal precedence, event limits, cursor overlap/staleness, canonical close/reopen semantics, cross-source protection, and the worker's lease-fenced commit path. They make no network or AI-provider calls and do not write to hosted Supabase.