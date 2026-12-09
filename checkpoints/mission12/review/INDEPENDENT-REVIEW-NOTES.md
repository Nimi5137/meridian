# Mission012 — Independent Review Notes

**Prepared:** 2026-12-06T07:39Z
**Branch:** `arena/260b01b3-meridian` @ `99017ee9ac2119e3680400809bf65040892c68ff`
**Scope:** This document answers the review questions with exact file references
and evidence. It does not claim Mission012 is independently accepted.

Evidence references: source snapshots in `checkpoints/mission12/review/source-snapshots/`,
validation logs in `checkpoints/mission12/review/logs/`, docs in `docs/mission12/`.

---

## A. Global source coverage

**Which source adapters are actually implemented?**

`src/lib/jobs/sources.ts` registers adapters via `registerAdapter` with
`SourceKind = 'ats' | 'public_feed' | 'not_implemented'`:

| Adapter | Kind | Status | Evidence |
|---|---|---|---|
| `greenhouse` | ats | implemented (delegates to `connectors.fetchBoard`) | `sources.ts:110` |
| `lever` | ats | implemented (delegates to `fetchBoard('lever',…)`) | `sources.ts:118` |
| `lever_eu` | ats | implemented (delegates to `fetchBoard('lever_eu',…)`) | `sources.ts:125` |
| `ashby` | ats | implemented (delegates to `fetchBoard('ashby',…)`) | `sources.ts:132` |
| `smartrecruiters` | ats | implemented (delegates to `fetchBoard`) | `sources.ts` |
| generic JSON feed | public_feed | implemented via `createJsonFeedAdapter` (config-driven, HTTPS-only, record/byte bounds) | `sources.ts` |
| `workday` | not_implemented | registered, throws `BlockedSourceError` | `sources.ts` |

**Which are fixture-tested?**
All of the above are exercised against in-repo fixtures/mocks in
`tests/sources.test.ts`. The ATS adapters call the existing `connectors.fetchBoard`
transport; tests supply a mock transport. This is **fixture-tested**.

**Which have been tested against real external endpoints?**
**None.** The sandbox network cannot reach real ATS endpoints (per
`JOB_SOURCE_RESEARCH.md`). No adapter has been exercised against a live board.
This is the single most important coverage limitation.

**Which are merely documented or planned?**
- **Workday** — `not_implemented`; the career-site JSON route is undocumented
  and tenant-specific. Not relied on as permission.
- **Workable / Adzuna / Jooble** — researched and documented in
  `JOB_SOURCE_RESEARCH.md`, **not implemented**. Addable as adapters without
  pipeline changes, subject to access-term review.

**Is there a reusable architecture for new ATS connectors?**
Yes. `SourceAdapter` + `registerAdapter`/`getAdapter`/`listAdapters` in
`sources.ts` is the reusable seam. A new ATS connector is registered as an
adapter that maps its payload into the flat record shape consumed by
`normalize.fromFlatJob`; the pipeline (`pipeline.ts`) is unchanged. The ATS
adapters share `buildAtsAdapter`-style delegation to `fetchBoard`.

**Actual current coverage of named systems:**
- **Greenhouse**: adapter implemented, fixture-tested, **not live-verified**.
- **Lever**: adapter implemented, fixture-tested, **not live-verified**.
- **Lever EU**: adapter implemented, fixture-tested, **not live-verified**.
- **Ashby**: adapter implemented, fixture-tested, **not live-verified**.
- **SmartRecruiters**: adapter implemented, fixture-tested, **not live-verified**.
- **Workday**: **not implemented** (blocked).
- **Workable/Adzuna/Jooble**: **not implemented** (researched only).

**What prevents expanding to hundreds/thousands of employer career sites?**
1. **No permitted, documented route for most employer career sites.** Workday
   and many ATS/career-site backends have no public, documented JSON endpoint;
   scraping them risks terms violations. The architecture supports a generic
   `public_feed` adapter for permitted feeds, but a per-site scraper is **not**
   built and would need per-site compliance review.
2. **Sandbox network egress is restricted**, so even permitted sources cannot be
   reached/verified in this environment.
3. **Per-source operational work**: each source needs access-term review,
   rate-limit/health configuration, and provenance mapping before it can run
   continuously (see F. Operational readiness).

**Do not describe a generic adapter as a working integration with a named ATS.**
The generic JSON-feed adapter is a *capability*; it is not a claim of live
integration with any specific named ATS. Named-ATS adapters delegate to the
existing connector transport and are fixture-tested only.

---

## B. Freshness and lifecycle

**What exact evidence transitions a job to verified active?**
Only the `VERIFIED_ACTIVE` event. In `pipeline.ts`, `processListing` derives the
event as `VERIFIED_ACTIVE` when the listing carries `last_verified_at`
(`pipeline.ts`, `const event = listing.last_verified_at ? 'VERIFIED_ACTIVE' : 'DISCOVERED'`).
`evaluateLifecycle` then transitions to `ACTIVE_VERIFIED`. A new listing without
`last_verified_at` is `DISCOVERED` → `ACTIVE_UNVERIFIED`. A successful HTTP
response alone is **not** verification; the listing must carry verification
evidence (a verified-active timestamp from the source).

**How are temporary source failures handled?**
A `SOURCE_FAILURE` event sets status to `SOURCE_UNAVAILABLE` and schedules a
retry via `nextVerificationAt` (returns `addDays(now, 1)` for
`SOURCE_UNAVAILABLE`, `lifecycle.ts:93-96`). This is deliberately **not** mass
expiration — closed/terminal statuses are excluded from staleness, and
`SOURCE_UNAVAILABLE` is a distinct state. `SOURCE_RECOVERED` re-applies
verification rather than silently returning to `ACTIVE_VERIFIED`.

**What happens when a listing disappears from one crawl?**
A single `MISS` increments `miss_count` but **does not close** the listing.
Closure requires repeated misses past `closeAfterMisses` (default **3**), per
`lifecycle.ts`. The closure evidence text is `"Absent from N consecutive
crawls"` (tested in `tests/lifecycle.test.ts`).

**How is closure established?**
By repeated absence: `MISS` events accumulate `miss_count`; when it reaches
`closeAfterMisses`, the status transitions to `CLOSED` with closure evidence.
Explicit closure evidence from a source also updates status.

**Can a refresh incorrectly reset staleness?**
**No — this was a corrected defect.** `withStaleness` measures from
`last_verified_at ?? discovered_at`, **not** from `last_fetched_at`. A
`REFRESHED` event updates `last_fetched_at` but does not reset the staleness
clock, so a crawl that merely touches records cannot mask staleness. (The bug
and its fix are in `lifecycle.ts`; tested in `tests/lifecycle.test.ts`.)

**How are verification intervals calculated?**
`nextVerificationAt(state, now)` is deterministic and adaptive: closed/
terminal statuses return `null`; `SOURCE_UNAVAILABLE` returns +1 day; active
listings return a schedule based on status and age. Unverified listings are
scheduled at least as frequently as verified ones (tested).

**Are original posting dates preserved?**
Yes. `published_at` is set from the source and **never reset on rediscovery**;
staleness and age are computed against verification/discovery, not by
overwriting `published_at`.

**Can closed or expired listings appear in active search?**
The existing search (`src/app/jobs/page.tsx`) filters with `.eq('active', true)`
on the `jobs` table. `CLOSED`, `EXPIRED`, and `REJECTED` are excluded from the
active set by lifecycle and would map to `active = false` at commit time. The
`active` boolean is the search gate; the new `status` column (proposed
migration) is the richer classification layered on top.

---

## C. Database integration

**Which new modules are actually connected to persistent database operations?**
**None of the seven core modules perform database I/O directly.** The pipeline
depends on the `RecordStore` interface (`pipeline.ts:42-48`:
`getBySourceJobId`, `getByCanonicalUrl`, `upsert`). The only implementation
shipped is `InMemoryRecordStore` — a bounded in-memory map store. The
`jobMetrics(db)` function in `observability.ts` is an explicit **read-only
query stub**, not a live query.

**Which are in-memory abstractions?**
All seven core modules operate on in-memory data structures. `pipeline.ts` and
`observability.ts` are pure/in-memory; `enrichment.ts` injects an `Adapter`
(mocked in tests); `sources.ts` fetches via an injected transport.

**Does the pipeline persist jobs using the existing schema?**
**Not yet in this environment.** The `RecordStore` interface defines the
persistence contract; a database-backed implementation is **not written** in
Mission012. The existing `worker.ts` + `commit_ingestion_batch` RPC persist
jobs, but Mission012's lifecycle/dedup/enrichment logic is not wired into that
commit path in this environment. The proposed migration defines the schema
columns the persistence layer would use.

**What functionality depends on the unapplied proposed migration?**
- Lifecycle columns (`status`, `first_discovered_at`, `last_fetched_at`,
  `last_verified_active_at`, `last_changed_at`, `expires_at`,
  `next_verification_at`, `closure_evidence`, `miss_count`, `source_updated_at`)
  on `jobs`.
- `job_source_links` provenance table.
- `job_enrichments` table (+ `payload` jsonb).
- `source_metrics_daily` snapshot table.
- `job_boards` health columns and `ingestion_tasks` counts.
- Indexes: `jobs_next_verification_idx`, `jobs_status_active_idx`,
  `jobs_dedupe_key_idx`, `job_source_links_identity_idx`, etc.

**What would fail if the migration were not applied?**
A database-backed `RecordStore` and any code writing the new columns/tables
would fail at the DB level (missing columns/tables). The **in-memory** modules
and all current tests pass without the migration because they never touch the
database. Nothing in the current test suite requires the migration.

**Is the current job search compatible with the new lifecycle states?**
The current search gates on `active = true` (`page.tsx`). Lifecycle states
`CLOSED`/`EXPIRED`/`REJECTED` must be excluded by setting `active = false`;
`ACTIVE_VERIFIED`/`ACTIVE_UNVERIFIED`/`STALE`/`SOURCE_UNAVAILABLE` are not
proven-open and their inclusion in `active` is a policy decision that must be
made at commit time. The search is **compatible** in that it will not surface
closed/expired rows as long as the commit layer sets `active` correctly; the
richer `status`-based filtering is a follow-up once the `status` column exists.

**What can be tested safely without hosted database access?**
Everything currently tested: the seven modules, the pipeline, dedup, lifecycle,
enrichment (with injected adapter), sources (with mock transport),
observability (over in-memory records), and the benchmark. All run against
fixtures/in-memory stores with no hosted DB.

**Do not imply that in-memory tests establish persistent production behavior.**
In-memory tests validate logic, not persistence, concurrency, or DB-level
constraints. Persistent behavior is unproven until a DB-backed `RecordStore`
and the applied migration exist.

---

## D. Scale

**What exactly does the 100,000-record benchmark measure?**
`scripts/mission12-benchmark.ts` (and `tests/mission12-benchmark.test.ts`)
generates **synthetic** records (90,000 unique + 10,000 duplicate
representations) via `syntheticRaw(i)` with `https://synthetic.example.com/job/${i}`
URLs, and runs them through `processBatch` (normalize → dedupe → lifecycle →
store) using `InMemoryRecordStore`. It measures end-to-end in-memory pipeline
throughput and `process.memoryUsage()`.

**Does it exercise the complete production ingestion pipeline?**
It exercises the **pipeline logic** (normalize, dedupe, lifecycle, store) but
**not** the production execution path: no network fetch, no database writes, no
queue claims, no lease-fenced commit, no AI enrichment.

**How much of it uses in-memory storage?**
**100%.** The store is `InMemoryRecordStore`. No database is involved.

**Does it measure database writes or indexed queries?**
**No.** No DB writes or indexed queries are measured.

**Is deduplication included?**
Yes — the 10,000 duplicate representations exercise the merge path (90,000
stored, 10,000 merged).

**Is enrichment included?**
**No.** The benchmark runs `processBatch` only; it does not call `enrichBatch`.
No AI calls are made.

**Is memory usage measured accurately?**
`process.memoryUsage()` (`heapUsed`, `rss`) is captured after the run. It is a
point-in-time snapshot, not a peak/time-series; it reflects in-memory
residency, not DB memory.

**What are the actual throughput results?**
From `checkpoints/mission12/review/logs/benchmark.log` (this run):
`records=100000 stored=90000 merged=10000 rejected=0`,
`durationMs=2411 throughput=41482 rec/s`, `heapUsedMb=243.2 rssMb=342.5`.
(Prior runs measured ~60–66k rec/s; throughput varies with machine load — this
is synthetic, in-memory, and not a stable production figure.)

**What remains unproven at one million or more records?**
- Database write throughput, transaction sizing, and index cost at scale.
- Memory behavior with a real DB-backed store and batch commits.
- Network/parsing cost of real source fetches (pagination, rate limits).
- Enrichment cost and rate-limiting at scale.
- Crash-recovery and lease-fencing behavior under real concurrency.
- Actual dedup accuracy against real, noisy cross-source data (benchmark uses
  clean synthetic duplicates).

**Distinguish synthetic benchmark results from real source ingestion.**
The benchmark is **synthetic, in-memory, CPU-bound pipeline-logic throughput**.
It is **not** real source ingestion and **not** a database load test.

---

## E. Enrichment

**Is the existing AI provider architecture used?**
Yes. `enrichment.ts` imports `type { Adapter } from '@/lib/ai/service'`
(`enrichment.ts:19`) and calls `generateStructured` from that gateway
(`enrichment.ts:144`). No new mock providers are introduced; providers are
groq/openai/anthropic/google via the existing gateway (`ai/config.ts`).

**Are AI calls actually performed in the benchmark or tests?**
- **Benchmark:** **No.** The benchmark does not call enrichment.
- **Tests:** **No live AI calls.** `tests/enrichment.test.ts` injects a mock
  `Adapter` (`mockAdapter(...)`) so extraction logic is tested without credentials
  or network. The real gateway is never called in tests.

**Are evidence validation and deterministic matching preserved?**
- **Evidence validation:** Yes. The enrichment schema carries an `evidence` map
  and the prompt instructs the model to omit unsupported facts (`enrichment.ts`).
  Invalid structured responses are rejected (`ok: false`), not coerced.
- **Deterministic matching preserved:** Yes. `src/lib/jobs/match.ts` is
  **unmodified** (SHA-256 `f2c038d0…` verified). Enrichment supplies inputs to
  matching; it never overrides a deterministic verdict (Mission007 guarantee
  preserved via `match-result.ts`).

**Are unchanged descriptions skipped?**
Yes. `shouldEnrich(listing, existing)` compares `contentHash(description_clean)`
against the stored `description_hash`; if unchanged, enrichment is skipped
(`enrichment.ts:92-100`). This prevents repeated payment for unchanged data.

**How are failures and retries handled?**
- Per-listing failures in `enrichBatch` are isolated (one bad listing does not
  abort the batch) and recorded with a reason.
- An invalid model response or unavailable adapter produces a **degraded,
  fabrication-free** result (`degradedResult` → all fields null, `degraded: true`,
  `ok: false`), never fabricated content.
- Quality failures (`quality_ok: false`) are observable via
  `enrichment_success_rate`. Failed enrichments can be re-queued; they are not
  marked as successfully enriched.

**Can AI-generated fields be mistaken for verified source facts?**
They are designed not to be. Extracted fields are marked as enrichment output
with an `evidence` map and a `provider`/`model`/`degraded`/`quality_ok`
stamp (`job_enrichmentSchema`, `EnrichmentOutcome`). The degraded fallback
leaves fields **null** rather than guessing. However, the distinction between
"source-provided" and "AI-extracted" is only as strong as the application's
labeling — the enrichment payload must be consumed as *enrichment*, not as
source fact. This is a usage contract, not a hard technical guard.

---

## F. Operational readiness

**What scheduler or queue is implemented?**
The durable queue substrate already exists: `job_boards`/`ingestion_tasks`
(`20261121161753_durable_ingestion_queue.sql`), lease-fenced batch commits
(`20261121163858_fenced_ingestion_batches.sql`,
`20261121164026_strict_lease_clock.sql`), consumed by `worker.ts`
(`runIngestion`: claim → batch-commit at 100/batch, max 10 claims) and the
standalone `scripts/ingestion-worker.ts`. **Mission012 does not add a new
scheduler**; it defines what workers do per task.

**What is only a deployment requirement?**
- The **cron/schedule trigger** to enqueue recurring discovery/verification
  tasks per source on the adaptive `next_verification_at` schedule.
- The **worker process** deployment that calls `processBatch` per claimed task
  and persists via a DB-backed `RecordStore`.
- The **AI provider credentials** for the existing gateway (enrichment).
- The **proposed migration** applied (after governance review).
These are documented in `docs/mission12/BLOCKERS-AND-REQUIREMENTS.md`; they
cannot be configured in this sandbox.

**Can workers resume after interruption?**
The existing substrate supports recovery via lease fencing: a crashed worker's
lease prevents double-commit, and tasks remain claimable. Mission012's
composite `recordKey` makes re-processing idempotent. Recovery is **substrate
capability**, not separately re-tested here.

**Is there source-level monitoring?**
The `observability.ts` `computeMetrics` computes per-source health
(`discovered`, `new`, `fetched`, `failed`, `last_successful_crawl`,
`consecutive_failures` via the proposed `job_boards` columns). The existing
`monitoring.ts` `ingestionHealth` provides overdue/lease/stale checks. The
metrics are implemented; operator presentation is a UI follow-up.

**Can a failed source be detected?**
Yes. A silent-failure source is detectable via: `bySource[id].failed` /
`consecutive_failures` increments, a stale `last_successful_crawl`, and
records transitioning to `SOURCE_UNAVAILABLE` (distinguishable from "no jobs").
Empty-after-success is also flagged because per-source `discovered`/`new` counts
are tracked.

**What operational work is still required before continuous ingestion can run?**
1. Apply the proposed migration (governance review + 40-vs-50 reconciliation).
2. Implement a DB-backed `RecordStore` implementing the `RecordStore` interface
   against the applied schema.
3. Wire `processBatch` + lifecycle/dedup/enrichment into the `commit_ingestion_batch`
   path (currently the commit sets `active=true` without lifecycle/dedup).
4. Configure the scheduler and deploy the worker process.
5. Provide AI provider credentials for enrichment.
6. Live-verify at least one ATS adapter against a real source (network access
   currently blocked).
7. Build operator dashboards for the observability metrics.

---

## Summary of honest limitations

1. **No live external integrations verified** (fixture-tested only).
2. **No persistent DB integration** — all core modules are in-memory
   abstractions; `RecordStore` is an interface with only an in-memory impl.
3. **Schema proposed, not applied** (governance + 40-vs-50 discrepancy).
4. **Benchmark is synthetic, in-memory, no DB/enrichment** — throughput only.
5. **AI calls not performed** in benchmark or tests (mock adapter; no live calls).
6. **Scheduler/worker deployment** is a documented dependency, not configured.
