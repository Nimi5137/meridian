# Mission012 Review Round 4 — Correction Summary

**Execution date:** 2026-12-06 (UTC)
**Baseline:** `99017ee9ac2119e3680400809bf65040892c68ff` (`main`)
**Branch:** `arena/260b01b3-meridian`

Round 4 resolves the five issues identified by the independent review after
round 3. **No acceptance is claimed.** The proposed migration is **NOT applied**
and remains under `docs/mission12/proposed-migrations/`.

## Item-by-item resolution

### Item 1 — JSON-null enrichment handling in the RPC — DONE
The migration's enrichment guard was `if rec->'enrichment' is not null then`. In
PostgreSQL, JSONB `null` is a JSON value, not SQL `NULL`, so this condition is
TRUE for `"enrichment": null`, entering the enrichment insert with a NULL
`content_hash` — violating `job_enrichments.content_hash NOT NULL` and rejecting
the whole batch.

Fixed with PostgreSQL-compatible semantics (not JS truthiness):
- SQL NULL (property absent) → skip;
- JSONB `null` → skip (`jsonb_typeof(rec->'enrichment') = 'null'`);
- valid JSON object with a content hash → persist;
- malformed non-null non-object (string/array/number/boolean) →
  `raise exception 'Invalid enrichment: expected a JSON object'` BEFORE writes;
- object without a content hash (null/empty/oversized) →
  `raise exception 'Invalid enrichment: missing content hash'` BEFORE writes.

**Verified:** real pg-mem execution of the enrichment INSERT for valid data and
the NOT NULL constraint violation for a NULL content_hash; structural assertions
for each guard; a faithful JS simulation of the SQL control flow for all five
required cases (missing enrichment, JSONB null, valid object, malformed object,
valid record without enrichment committed). pg-mem does not implement
`jsonb_typeof`, so its SQL semantics are validated by JS simulation + structural
assertion (documented limitation).

### Item 2 — buffered writes visible to subsequent pipeline reads — DONE
`CollectingRecordStore` previously delegated all reads to the base store, so
records buffered earlier in a run were invisible to later listings — defeating
same-crawl dedup.

Fixed:
- `getBySourceJobId` checks the buffered `byRecordKey` index first, then the base store;
- `getByCanonicalUrl` checks the buffered `byCanonicalUrl` index first;
- `findCandidates` searches buffered records (indexed by employer/title/country via
  `byDedupeKey`) AND the base store, merged deterministically (buffered first,
  deduped by ingestion identity);
- `findBySourceBoard` yields buffered records for the source+board first, then
  base records, deduped;
- `upsert` replaces any prior buffered version for the same ingestion identity
  AND the same canonical identity (`dedupe_key`), so the buffer never exposes
  stale intermediate versions;
- existing database candidates remain available (base results are unioned in).

Lease-fenced bounded commits are preserved — the worker still commits in ≤100
record batches via the RPC; only reads now see the buffer.

**Verified:** worker-level integration tests — two different source job IDs
representing the same vacancy in one fetched board are deduplicated (second
merges into the first before persistence); only one canonical job committed; both
source representations appear in provenance; a third unrelated listing is
inserted independently; a buffered record merges with a canonical already present
in the base database; a buffered update replaces the prior buffered version for
the same canonical identity.

### Item 3 — read enrichment back from `job_enrichments` — DONE
`rowToRecord` read `row.enrichment`, but the schema stores enrichment in the
`job_enrichments` side table, not as a `jobs` column — so persisted jobs were
reconstructed with `enrichment: null`, preventing unchanged-description reuse.

Fixed:
- `rowToRecord` sets `enrichment: null` (the column does not exist);
- `loadEnrichment(jobId, contentHash)` loads enrichment from `job_enrichments`,
  matched to the job's CURRENT `content_hash` (so enrichment for a different
  description hash is never associated);
- `loadEnrichmentsForRows(rows)` batch-loads enrichment for many jobs in ONE
  query (no N+1), each matched to its own content hash;
- `loadRecordFromRow` attaches enrichment;
- `getBySourceJobId`, `getByCanonicalUrl`, `findCandidates`, and
  `findBySourceBoard` all reconstruct enrichment;
- `findBySourceBoard` loads enrichment in bounded batches alongside provenance;
- `degraded`/`provider`/`model`/`enriched_at`/`description_hash` are reconstructed;
- fail closed on DB query errors.

**Verified:** store tests — valid enrichment survives a round trip; a changed
description does not reuse an old hash; re-upserting the same valid enrichment is
idempotent (does not erase/duplicate); the degraded distinction is preserved;
provider/model provenance survives reconstruction; enrichment read errors fail
closed; `getBySourceJobId`/`findCandidates` reconstruct enrichment;
`findBySourceBoard` reconstructs enrichment for 150 jobs with ≤2 batched enrichment
queries (bounded, not one per job). Pipeline test — a failed re-enrichment does
not erase the prior valid enrichment.

### Item 4 — production enrichment wiring — DONE (honest)
`scripts/ingestion-worker.ts` previously called `runMission12Ingestion` without
an enrichment adapter, so the production path did not run the enrichment stage.

The existing provider infrastructure (`aiForTask` → `HttpAdapter`) supports safe
wiring: it reads the configured provider/key/model, throws when not configured
(no silent selection), and the pipeline already has bounded concurrency, error
handling, and provider/model provenance. Wired via a new exported
`buildEnrichmentConfig()`:
- when a provider IS configured → returns `{ enrichment: { adapter, concurrency: 4 }, provider }`;
- when NOT configured → `aiForTask` throws, caught → returns
  `{ enrichment: undefined, provider: null }` and the worker logs an explicit
  warning that production enrichment is NOT wired, then persists jobs WITHOUT
  enrichment (item 1 ensures JSON-null enrichment cannot break ordinary commits).

No mock is introduced, no unconfigured provider is silently selected, no new
secrets, no hosted provider configuration changed, no live external calls.

**Verified:** `tests/mission12-ingestion-worker-wiring.test.ts` — wires the real
adapter when configured (bounded concurrency, `extraction` task, provider
string); returns undefined enrichment + null provider when not configured; does
not silently select an unconfigured provider; never fabricates a provider string.

### Item 5 — baseline digest typo — DONE
`checkpoints/mission12/review-round3/baseline/baseline-verification.txt` had an
`EXPECTED` value with a typo (`…7933…` instead of `…7943…`). Corrected the
EXPECTED to the exact computed digest
`f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d`. Re-verified the
40-file count and the protected Mission006 hash (`match.ts` SHA-256
`f2c038d0…a85a5`) — both unchanged.

## Constraints respected

- Proposed migration NOT applied; remains under `docs/mission12/proposed-migrations/`.
- No files under `supabase/migrations/` modified/added/removed/reordered.
- No hosted Supabase connection/modification; no `supabase db push`/repair/marking.
- No Stripe/billing/auth/deployment/production config modified.
- No deploy/publish/merge/push.
- Mission011/009/010/014 not started.
- Mission006/007 behavior preserved; `match.ts` untouched.
- No destructive Git; no untracked files discarded.
- SQL validation via isolated in-process PostgreSQL (pg-mem) only; no hosted DB.

## Unresolved blockers

- **plpgsql function-body execution is BLOCKED** in this environment (no local
  PostgreSQL, no plpgsql interpreter in pg-mem). The migration's DDL and standalone
  SQL are validated by real execution; the enrichment guard (item 1) and other
  function-body logic are validated by extracted SQL fragments + structural +
  JS-simulation, **not** end-to-end plpgsql execution. A real PostgreSQL execution
  environment would be needed to close this fully.
- No hosted Supabase or local PostgreSQL server is available to run the migration
  end-to-end against a live database.
