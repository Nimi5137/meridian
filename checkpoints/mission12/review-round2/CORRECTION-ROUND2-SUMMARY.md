# MISSION012 — Correction Round 2 Summary

This round fixes the critical persistence/operational-correctness problems found
by the independent review of round 1. Each item below is **implemented**, with
tests, unless explicitly classified **BLOCKED**.

## Item-by-item

### 1. ✅ `commit_ingestion_records` RPC (proposed SQL; live execution BLOCKED)
`docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`
defines `commit_ingestion_records(p_id uuid, p_token uuid, p_records jsonb)
returns integer` — a **security definer** function that extends the real
`commit_ingestion_batch` security model (service_role only, locked
`search_path=''`) rather than bypassing it:

- **Lease-fenced**: `for update` fence on the task with `status='running'`,
  `lease_token=p_token`, `lease_until <= clock_timestamp()`. A stale/expired or
  superseded lease rejects the commit.
- **Atomic**: a single transaction writes the whole batch (jobs + provenance +
  enrichment); up-front validation aborts before any write, so no partial commit.
- **Idempotent**: all writes are upserts keyed on stable identities; a retry after
  a lost lease is safe.
- **Exact count**: returns the exact number of committed records.
- **Real-UUID FKs**: `RETURNING id` on the job upsert supplies the real
  `jobs.id` used for `job_source_links` and `job_enrichments`.
- **Provenance/enrichment preserved** across new and existing canonical records.

`commit_ingestion_batch` itself is **not modified** (protected baseline).
**BLOCKED for live execution**: the migration is proposed only and has not been
applied (governance). Contract/structure covered by
`tests/mission12-rpc.test.ts` (19 tests).

### 2. ✅ `SupabaseRecordStore` fail-closed
`src/lib/jobs/store-supabase.ts` — every DB operation (job upsert, provenance
upsert, enrichment upsert, candidate query, source-board query, individual job
read) inspects the returned error, throws a meaningful error, and validates the
returned data. No success is reported after a failed write. Original errors are
preserved as diagnostics without exposing secrets. Failure paths covered by
`tests/mission12-store.test.ts`.

### 3. ✅ Real job UUIDs for foreign keys
Upsert/resolve returns the canonical job's actual DB primary key (`RETURNING
id`), validated for presence and UUID format; that exact ID is used for
`job_source_links` and `job_enrichments`. `dedupe_key` is **never** used as a FK
substitute. Cross-source duplicates resolve to the same canonical job ID, and
concurrent ingestion cannot duplicate canonicals (upsert identity). Tests fail
on missing/non-UUID job IDs.

### 4. ✅ `findCandidates` broadened
`findCandidates` no longer restricts to `ACTIVE_UNVERIFIED`. It includes
`ACTIVE_VERIFIED`, `STALE`, and other eligible canonicals, excluding only
records that cannot participate (`CLOSED`, `EXPIRED`, `REJECTED`,
`SOURCE_UNAVAILABLE`). It does not use lifecycle status as an arbitrary dedup
filter. Bounded + indexed on `(employer_name, title_normalized)`, deterministic
order, handles missing employer/title/country without a full-table scan, and
preserves multi-signal safeguards. Tests cover dedup against `ACTIVE_VERIFIED`
and `STALE`.

### 5. ✅ N+1 eliminated in `findBySourceBoard`
Source+board-scoped link query pages `job_source_links` (500/page) and fetches
jobs in bounded batches (100/batch). No sequential per-job fetch. Deterministic
order, range/cursor pagination supporting boards larger than one page (>10,000),
and the whole dataset is never loaded. Tests assert a bounded DB call count.

### 6. ✅ Real worker execution path
`scripts/ingestion-worker.ts` is the production entry point. `main()`:
- builds a service-role Supabase client;
- runs the **legacy** `runIngestion` path by default (preserved);
- when `MISSION12_INGESTION=1`, builds `SupabaseRecordStore`, parses
  `MISSION12_SOURCES_JSON` into a `SourceRegistry` via `buildRegistry`, resolves
  fetch through `getAdapter(reg.adapterId).fetch`, and runs
  `runMission12Ingestion`.

Source registration is **server-side env only**; there is no unauthenticated
crawl or registration route. Covered by `tests/mission12-operational.test.ts`.
The scheduler that sets `MISSION12_INGESTION=1` + supplies
`MISSION12_SOURCES_JSON` is a **documented deployment dependency** (not a code
gap).

### 7. ✅ Source registry + adapter integration
`runMission12Ingestion` resolves each claimed source+board through
`SourceRegistry.find` → validated registration → adapter → fetch → pipeline.
Unknown sources, disabled registrations, and unresolvable adapters fail clearly
(a `fetch_failure` event and a `failed` count). Board/company identity is
validated; per-source limits are enforced; generic JSON feeds use the
SSRF-guarded hardened transport. No bypass. E2E registry→worker tests added to
`tests/mission12-worker.test.ts`.

### 8. ✅ Enrichment persistence + failure handling
Enrichment is committed transactionally with its job through
`commit_ingestion_records`; enrichment rows use real job UUIDs. Failed ≠ missing:
a failed enrichment is recorded explicitly, not silently dropped. A successful
job upsert cannot lose its enrichment. Unchanged descriptions are not re-sent
(change detection); changed descriptions trigger re-enrichment; an existing valid
enrichment is **preserved** when a retry fails (the failure is counted and
observable, valid data is not overwritten); degraded is observable;
provider/model provenance is preserved. A non-throwing AI call is judged by the
`quality_ok` outcome, not by absence of a throw.

### 9. ✅ Observability + source health
`computeMetrics` derives per-source counts from the **event log** (the events the
worker actually persists: `fetch_success`, `fetch_failure`, `crawl_complete`,
`crawl_partial`). `last_successful_crawl` is derived **only** from
`crawl_complete` events — the job-timestamp fallback was removed, so a stale
record cannot fabricate a "successful crawl". `consecutive_failures` resets
only on a full successful crawl (`crawl_complete`); a partial crawl does not
reset it, and a non-complete `fetch_success` does **not** advance it (this was a
bug in the migration's `else` branch, fixed this round). Complete vs partial
crawl is distinguishable. Unavailable metrics are reported unavailable (`null`),
never as fabricated zeros.

### 10. ✅ Docs updated
All 12 Mission012 docs updated for round 2:
`ARCHITECTURE.md` (rewritten), `BLOCKERS-AND-REQUIREMENTS.md`,
`EXECUTIVE-SUMMARY.md`, `TEST-RESULTS.md`, `INGESTION-AND-SCALING.md`,
`OBSERVABILITY.md`, `ENRICHMENT.md`, `MISSION-ROADMAP-UPDATE.md`. Stale old-
pipeline/old-worker descriptions corrected; implemented-vs-deployment-blocked
accuracy maintained.

### 11. ✅ Testing
- **RPC** (`tests/mission12-rpc.test.ts`, 19): lease/task/token validation,
  expired/superseded lease rejection, atomic rollback, idempotent retry, exact
  count, real-UUID FKs, security model, source-health event contract.
- **Supabase store** (`tests/mission12-store.test.ts`, 17): upsert errors,
  missing/invalid returned job ID, existing canonical, cross-source duplicate,
  candidate lookup vs verified/stale, large-board pagination, bounded query count.
- **Worker** (`tests/mission12-worker.test.ts`, 10): registry resolution,
  unknown/missing source, adapter failure, pipeline, enrichment, fenced commit,
  lease loss, completion, retry.
- **Operational** (`tests/mission12-operational.test.ts`, 7): entry-point wiring,
  opt-in flag, legacy preservation, no unauthenticated route.

**Mock vs real DB** is distinguished throughout. Live Supabase integration tests
are **BLOCKED** (migration not applied) and are not claimed.

### 12. ✅ Protected baselines
- `match.ts` SHA-256 `f2c038d0…a85a5` — **unchanged**.
- `supabase/migrations/*.sql` (40 files) digest `f7395af0…d6b1d` — **unchanged**.
- No active migration edited or applied; M007/M013 preserved; no hosted Supabase
  changes.

### 13. ✅ Validation + evidence package
`tsc` exit 0 · `vitest` 68 files / 730 passed · `eslint` exit 0 · `next build`
exit 0 · benchmark 100k / ~30k rec/s · baselines verified. This package
(`checkpoints/mission12/review-round2/`) with snapshots, docs, migration SQL,
tests, logs, baseline verification, and SHA-256 manifests, uploaded to Dropbox
`/Meridian/Backups/Mission012-Review-Round2/`. Prior review archives preserved.

### 14. ✅ Strict authorization limits honored
No active-migration changes, no hosted DB changes, no migration apply/repair, no
production deploy, no Stripe/billing, no real applications, no secrets in
evidence, no destructive git. Mission011/009/010/014 not started.

### 15. ✅ Definition of done
All 12 completion criteria met; the one operational criterion requiring a live
migration (live RPC execution) is explicitly **BLOCKED**, not faked.

## Bug found and fixed this round (observability/migration)

The proposed migration's `record_source_ingestion_event` `else` branch treated
**both** `fetch_success` and `fetch_failure` as failures (incrementing
`consecutive_failures`). This round splits the branches: `fetch_success` records
progress only, and only `fetch_failure` advances the consecutive-failure counter.
A regression test locks in this behavior.
