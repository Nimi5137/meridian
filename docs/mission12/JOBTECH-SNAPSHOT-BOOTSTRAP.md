# JobTech JobStream snapshot reader and bootstrap blockers

## Implemented code boundary

`streamJobtechSnapshotResponse()` consumes a successful `/v2/snapshot` response as UTF-8 JSON Lines. It never calls `response.text()` and does not parse the entire snapshot into one array. It retains at most one bounded line and one batch (default 100 records), then awaits the caller's batch callback before reading further.

Bounds are explicit:

| Guard | Default | Hard maximum |
|---|---:|---:|
| Response bytes | 384 MiB | 512 MiB |
| Individual JSONL line | 2 MiB | 4 MiB |
| Batch records | 100 | 100 |
| Snapshot records | 200,000 | 250,000 |

A malformed JSONL record, invalid verification timestamp, oversized line, or non-success HTTP response fails closed. Hitting a response/record cap returns `complete=false`. Records that cannot be mapped also make the summary incomplete. The caller must commit every batch and must not create a successful snapshot marker unless `complete=true` and every callback has succeeded.

## Why this is not yet a production bootstrap

This PR only provides the bounded parser/batching boundary and synthetic tests. It does not fetch the provider endpoint, write to Supabase, claim a task, reconcile the source, or advance the JobStream cursor.

Two existing queue contracts block safe integration:

1. `claim_ingestion_task()` grants a fixed 15-minute lease. No ingestion lease-renewal RPC exists in the current staging schema.
2. A read-only staging privilege check confirms that `service_role` can SELECT `ingestion_tasks`, but cannot UPDATE or INSERT it. A worker cannot extend the lease directly.

With a snapshot documented at roughly 300 MB, we cannot assume the download, per-batch deduplication and commits will all fit inside one 15-minute lease. If the lease expires, already committed batches remain, but the final snapshot marker must not be written. Retrying would restart the entire snapshot.

## Cursor hand-off requirement

The snapshot must be followed by a stream request whose `updated-after` begins no later than the snapshot start time, not the snapshot completion time. Otherwise ads modified while the snapshot is downloading can be missed. The current `source_ingestion_events` table stores completion events but has no explicit snapshot-start / bootstrap-phase cursor. A durable bootstrap state is needed so a crash after the snapshot but before the stream catch-up cannot lose that boundary.

## Required infrastructure/database design before activation

- Add a narrowly scoped, service-role-only lease-renewal function. It must verify the exact running task ID and lease token, require the lease to still be valid, and enforce a bounded extension (with a maximum total task lifetime).
- Persist a source bootstrap state containing the snapshot start timestamp and phase, or an equivalent durable checkpoint. Do not overload ordinary `crawl_complete` events as a start marker.
- Stream snapshot rows in bounded batches through the existing `commit_ingestion_batch` lease-fenced RPC. Keep source identity as `jobtech_stream` / the same board used for subsequent deltas.
- After all snapshot batches commit, fetch the JobStream delta from the saved snapshot-start boundary through a captured `updated-before`, applying both ads and tombstones. Only then mark the bootstrap complete and advance the normal delta cursor.
- Reconcile missing source links only after a fully completed snapshot. A partial response, malformed line, lost lease or failed batch must never trigger crawl reconciliation or mark the source complete.
- Verify how snapshot records deduplicate against the existing `jobtech` Search source. Do not expose duplicate canonical vacancies simply because they arrived under a different provider identity.
- Keep the JobStream board disabled until the lease, durable bootstrap state, full snapshot, delta catch-up and end-to-end staging verification are complete.

## Current rollout state

- The JobStream delta reader/removal/cursor code is merged and live in staging.
- The existing `jobtech_stream/recent24h` board remains disabled.
- No JobTech snapshot or stream network request was performed by this work.
- No hosted database changes, migrations, new source rows, or source schedule changes were performed.
- This helper is not wired into the production worker until the durable lease and bootstrap-state prerequisites are resolved.