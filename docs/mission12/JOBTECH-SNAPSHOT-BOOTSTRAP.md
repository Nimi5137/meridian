# JobTech JobStream snapshot bootstrap

## Runtime architecture

The Mission012 worker bootstraps the JobTech JobStream dataset from the official
`/v2/snapshot` endpoint before it uses the incremental `/v2/stream` endpoint.

The snapshot is downloaded as a stream into a private, per-attempt temporary
file. This keeps the upstream connection active while the slower database
pipeline processes the data. The spool is always removed after parsing,
including failure paths. The parser then reads the spool as JSON Lines and
processes bounded batches; it does not load the complete dataset into memory.

The worker records the snapshot-start timestamp in
`public.jobtech_stream_sync_state`, renews the ingestion lease while the
snapshot is downloading, and commits each batch through the existing
lease-fenced ingestion RPC. The subsequent stream catch-up begins at or before
the saved snapshot-start boundary so changes made during the download are not
missed. A cursor is not advanced until the snapshot and required catch-up
complete successfully.

## Bounded limits

| Guard | Default | Hard maximum |
|---|---:|---:|
| Response bytes | 512 MiB | 512 MiB |
| Individual JSONL line | 2 MiB | 4 MiB |
| Worker batch records | 10 | 100 |
| Snapshot records | 200,000 | 250,000 |
| Snapshot request timeout | 12 hours | 12 hours |

The response-byte ceiling is exposed as the worker-only
`JOBTECH_SNAPSHOT_MAX_RESPONSE_BYTES` setting. Operators may reduce the cap,
but the code will not accept a value above 512 MiB. The parser applies the same
default and hard limit. An oversized declared Content-Length is rejected
before the body is read; an unknown-length response is stopped as soon as the
stream crosses the cap.

Malformed JSONL, invalid records, rejected normalized listings, a lost lease,
a failed batch, an empty snapshot, or any response/record cap prevents the
snapshot from being certified complete. Previously committed batches remain
idempotently replayable; incomplete snapshots do not trigger reconciliation
or advance the stream cursor.

## Staging observation — 2026-12-25

The Staging worker's first recorded full-snapshot attempt failed closed at the
previous default response ceiling of 384 MiB (402,653,184 bytes). The durable
state remained `error`, `snapshot_completed_at` stayed null, and no
incremental cursor was set. The current patch raises the default to the
existing 512 MiB hard ceiling; it does not remove the cap or mark the failed
snapshot complete.

Staging currently has the `jobtech_stream/all` board enabled and
`jobtech_stream/recent24h` disabled. Board enablement is not proof of a
successful bootstrap. The `all` board must be considered unready until the
snapshot state is `snapshot_complete` (or `streaming` with a valid cursor)
and a bounded delta run is verified.

## Activation and verification

1. Confirm the snapshot can finish within the worker's memory, ephemeral
   storage, and lease budgets. The current cap is intentionally bounded; do
   not increase it above 512 MiB without redesigning the storage strategy.
2. Run the full snapshot in Staging and verify record/byte counts, rejected
   rows, deduplicated canonical jobs, preserved source links, and the saved
   snapshot-start boundary.
3. Verify delta catch-up includes changes during the snapshot and applies
   removal/tombstone events.
4. Confirm the durable state has a completion timestamp and a stream cursor.
5. Confirm an interrupted or partial snapshot cannot mark jobs missing or
   advance the cursor.
6. Only after these checks should the source be treated as operational.

The snapshot worker is a Staging capability, not a claim of production
activation or global coverage. No production settings or data should be
changed as part of this verification.
