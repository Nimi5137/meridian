# Mission012 Phase 3 — NAV AI-Enrichment Restriction (enforced in code)

## Why

NAV's contractual terms permit republishing and statistical/analytical use of
job ads on Meridian's own service, but **do not expressly permit generative-AI
/LLM enrichment**. AI inference/enrichment is distinct from model training;
permission for one does not grant the other. Until NAV's AI-processing scope is
confirmed in writing, NAV listings must **not** reach the AI provider.

This is a **code-level enforcement**, not a documentation warning or a comment.

## Where it is enforced

**`src/lib/jobs/ai-policy.ts`** — the single source of truth:

```ts
export const AI_ENRICHMENT_BLOCKED_SOURCES = new Set(['nav']);
export function isAiEnrichmentAllowed(sourceId: string): boolean
export function assertAiEnrichmentAllowed(sourceId: string): void  // throws BlockedSourceError
export function partitionForAiEnrichment<T extends { source_id: string }>(records: T[]): { allowed: T[]; blocked: T[] }
```

**Boundary 1 — direct per-listing enrichment (`enrichListing` in
`src/lib/jobs/enrichment.ts`):** calls `assertAiEnrichmentAllowed(listing.source_id)`
and throws `BlockedSourceError` **before** the AI adapter is ever invoked. A
direct call to `enrichListing` with a NAV listing is refused even if the caller
bypasses the batch path.

**Boundary 2 — batch enrichment (`enrichBatch` in `enrichment.ts`):** partitions
the input with `partitionForAiEnrichment`. Blocked listings are **never** added
to the AI work queue; each receives an explicit `{ ok: false, error: 'AI
enrichment blocked for source nav', degraded: true }` outcome so the restriction
is observable, not silent. The summary reports `blocked` count.

**Boundary 3 — pipeline enrichment (`runEnrichment` in `pipeline.ts`):** uses the
same partition; blocked listings are counted in `BatchSummary.enrichment_blocked`
and are not forwarded to the AI adapter.

**Boundary 4 — worker (`worker.ts`):** `enrichment_blocked` is accumulated into
the run result, so an ingestion run that ingests NAV listings reports the
blocked count explicitly.

**Boundary 5 — the AI service boundary itself (`src/lib/ai/service.ts`):** the
AI `Adapter.generate` is only ever invoked from the enrichment paths above, all
of which enforce the policy. There is no other route by which a NAV listing can
reach the AI provider.

## What NAV is still allowed to do

The restriction is **only** about AI enrichment. NAV listings may still be:

- fetched from the official feed (with a properly registered Bearer token),
- normalized into the `RawListing` model,
- deduplicated and processed through the normal ingestion pipeline,
- stored and displayed (user-facing republication on Meridian's own service is
  permitted by NAV's terms),
- reconciled for lifecycle (inactive/deleted ads are excluded from ingestion
  and removal is handled by the existing reconciliation flow).

## What Sweden and USAJOBS do

`isAiEnrichmentAllowed('jobtech')` and `isAiEnrichmentAllowed('usajobs')` both
return `true` (CC0 and open licence respectively). Their listings enter the
normal AI enrichment path unchanged.

## Test evidence

The restriction is tested at multiple boundaries in
`tests/mission12-global-adapters.test.ts`:

- `isAiEnrichmentAllowed('nav')` is `false`; `assertAiEnrichmentAllowed('nav')`
  throws `BlockedSourceError`.
- `enrichListing` with a NAV listing rejects and the AI adapter is never called.
- `enrichListing` succeeds for Sweden and USAJOBS.
- `enrichBatch` partitions; NAV receives an explicit blocked outcome, the AI
  adapter is called only for the two allowed listings, and `summary.blocked`
  is 1.
- `partitionForAiEnrichment` separates allowed and blocked records.
- The full worker integration run ingests Sweden + NAV, enriches only Sweden
  (`enriched: 1`), reports `enrichment_blocked: 1`, and the AI adapter is
  called exactly once.

## Adding or removing a blocked source

To block another source, add its adapter id to
`AI_ENRICHMENT_BLOCKED_SOURCES` in `ai-policy.ts`. The policy is
data-driven: every boundary reads the same set, so a new entry is enforced
across `enrichListing`, `enrichBatch`, `runEnrichment`, and the worker without
further code changes. Removing `'nav'` from the set would re-enable AI
enrichment for NAV — this must only be done after NAV's AI-processing scope is
confirmed in writing, and should be accompanied by a test update.
