# MISSION012 — Enrichment

Enrichment turns a normalized description into structured, **evidence-backed**
fields consumed by the Mission006 matching engine. The governing principle,
inherited from Mission007, is that **AI must never override deterministic
results and must never invent facts**.

## How it works

`src/lib/jobs/enrichment.ts` uses the existing AI gateway — the `Adapter`
interface from `@/lib/ai/service` — with the configured providers
(groq/openai/anthropic/google). **No new mock providers are introduced.**

`enrichListing(adapter, listing)` asks the model for a structured extraction
validated by `jobEnrichmentSchema`:

- `skills`, `experience`, `education`, `certifications`, `licenses`,
  `languages`, `preferred`
- `salary` (amount, currency, period, frequency)
- `workplace_arrangement`, `employment_type`, `seniority`
- `responsibilities`, `benefits`, `other_requirements`
- `evidence` — a map from each extracted field back to the supporting text

`enrichBatch(adapter, listings, options)` processes a bounded set with per-listing
failure isolation; one bad listing never aborts the batch.

## Evidence safeguards

- **Evidence required.** Fields are extracted only when supported by source
  text. The `evidence` map records the supporting snippet per field.
- **No fabrication.** Fields without evidence are left empty/`'unknown'`. The
  schema and the degraded fallback both reject invented content.
- **Invalid response → not a success.** A structured response that fails schema
  validation is recorded as a quality failure (`ok: false`), not coerced into a
  plausible-looking result.
- **Degraded fallback is fabrication-free.** If the model is unavailable or the
  response is invalid, enrichment degrades to a passthrough that preserves the
  original description and marks `degraded: true` — it does not guess.
- **A non-throwing AI call is not success.** The result is judged by the
  `quality_ok` outcome, not by whether the call threw. An empty/invalid response
  is reported as a failure, not as a clean success.

## Mission006 / Mission007 integration

- The Mission006 deterministic engine (`src/lib/jobs/match.ts`, **protected**,
  SHA-256 `f2c038d0…`) is **not modified**. Enrichment produces the
  requirements/evidence the engine consumes; it does not alter engine behavior.
- Mission007's rule that deterministic results cannot be overridden by AI is
  preserved: enrichment supplies *inputs* to matching and never writes over a
  deterministic verdict.

## Cost-awareness & idempotency

- **Change detection:** `shouldEnrich` compares `contentHash(description_clean)`
  against the last-enriched hash. Unchanged descriptions are **not** re-sent to
  the model, avoiding repeated payment for unchanged data.
- **Versioning:** each enrichment records its `content_hash`, `model`,
  `provider`, `degraded`, and `quality_ok`, so re-enrichment is trackable and
  auditable.
- **Re-enrichment on change:** when `description_clean` changes, the hash
  mismatches and enrichment is re-run.

## Persistence & failure handling (round 2)

Enrichment is persisted **transactionally with its job**: the enrichment row is
committed in the same lease-fenced batch as the job record via
`commit_ingestion_records`, so a successful job upsert cannot silently lose its
enrichment, and a failed enrichment cannot be recorded as if it succeeded.

- **Enrichment rows use real job UUIDs** (`job_enrichments.job_id` references
  `jobs(id)`), never a dedupe key.
- **Failed ≠ missing.** A failed enrichment is recorded explicitly (a quality
  failure), distinguishable from a listing that simply has no enrichment yet.
  It is never silently dropped or masked as success.
- **Existing valid enrichment preserved on retry failure.** When a retry fails
  and a prior valid enrichment exists (non-degraded), the pipeline keeps the
  prior enrichment rather than overwriting it with a degraded result — the
  retry failure is counted and observable, but valid data is not lost.
- **Degraded is observable.** Degraded enrichments are flagged (`degraded: true`)
  and reflected in `enrichment_success_rate`, so a silent degradation is visible
  rather than indistinguishable from success.
- **Provenance preserved.** The provider/model that produced the enrichment are
  recorded with the row, so any enrichment is auditable back to its source.

## Failure visibility

- Per-listing failures are captured in the batch result with a reason.
- Quality failures (`quality_ok: false`) and degraded results are observable via
  `enrichment_success_rate` / `enrichment_failed` in the metrics (see
  OBSERVABILITY.md).
- Failed enrichments can be re-queued; they are never silently marked as
  successfully enriched.

## Safe handling of malformed/adversarial input

- Listings that fail normalization (e.g. insecure/credential-bearing URLs) are
  rejected before enrichment.
- Oversized/absurd fields are bounded by schema limits.
- A malformed model response is treated as a failure, never coerced.

## Test coverage

`tests/enrichment.test.ts` covers: successful extraction with evidence, invalid
structured response rejection, per-listing failure isolation in a batch,
`shouldEnrich` change detection and unchanged reuse, and the degraded
fabrication-free fallback. `tests/mission12-store.test.ts` and
`tests/mission12-pipeline-integration.test.ts` cover enrichment persistence,
real-UUID enrichment rows, and the preserve-on-retry-failure behavior.
