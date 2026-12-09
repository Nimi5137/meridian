# Mission012 Phase 3 — Proposed Live-Pilot Checklist

**STATUS: PROPOSED — NOT EXECUTED.** Nothing in this checklist has been run.
A live pilot requires **separate, explicit authorization** before any step is
taken. No live API calls were made during Phase 3, and no credentials were
obtained or invented.

## Preconditions (all must be true before starting)

- [ ] Separate written authorization for a live smoke test of each source.
- [ ] NAV AI-processing scope confirmed **in writing** by NAV (or the NAV
      AI-enrichment prohibition stays enforced — which it does by default).
- [ ] Provider credentials obtained through the official registration flows:
      - [ ] USAJOBS API key + contact email registered at developer.usajobs.gov.
      - [ ] NAV private Bearer JWT after consumer registration + written
            acceptance of the terms.
- [ ] Credentials stored only in a secret manager / environment; never in
      source, fixtures, logs, or docs.
- [ ] A non-production environment (staging) with a disposable database.
- [ ] The proposed migration **still not applied** (Phase 3 did not modify the
      DB schema); the unapplied-migration boundary is preserved.

## Phase A — Contract re-verification (read-only, minimal requests)

- [ ] Re-fetch the official doc pages and confirm the endpoints, headers,
      params, and response shapes recorded in `PROVIDER-RESEARCH.md`
      (especially the items marked [UNVERIFIED]).
- [ ] **Sweden JobTech:** one `GET /search` request; confirm `hits`/`total`
      shape, `limit`/`offset` behavior, and the ~2,000-row offset ceiling.
- [ ] **USAJOBS:** one `GET /api/Search` request with the real key; confirm
      `SearchResult` shape and headers. Confirm the 10,000-result cap handling.
- [ ] **NAV:** one `GET /api/v1/feed` request with the real token; confirm
      feed item and detail shapes, `next_url`/`next_id`, and 304 behavior.

## Phase B — Single-source smoke (one source at a time, bounded)

- [ ] Enable **one** source in the registry (explicit `schedule.enabled = true`).
- [ ] Run a single bounded fetch (small `maxPages`/`maxRecords`) against the
      live provider through the adapter.
- [ ] Verify the fetched listings normalize correctly; check that no field is
      fabricated and source facts are preserved.
- [ ] Verify the source-health event is recorded (`crawl_complete` or
      `crawl_partial` with a reason).
- [ ] Verify **NAV**: the listing is ingested but **no AI enrichment call is
      made** (confirm via AI-provider logs / the `enrichment_blocked` count).
- [ ] Disable the source again after the smoke test.

## Phase C — Cross-source and restriction verification

- [ ] Enable two sources (e.g. Sweden + NAV) and run one worker cycle.
- [ ] Confirm Sweden is enriched and NAV is ingested with enrichment blocked.
- [ ] Confirm the AI adapter was called exactly once (for Sweden only).
- [ ] Confirm `enrichment_blocked` is reported in the run result.

## Phase D — Cleanup and review

- [ ] Disable all pilot sources.
- [ ] Confirm no scheduled ingestion remains enabled.
- [ ] Review logs for any credential leakage (there should be none — verify
      redaction on any error paths exercised).
- [ ] Record results (counts, exit codes, any discrepancies) and compare
      against the mocked-test expectations.
- [ ] Decide, with the NAV AI-scope confirmation in hand, whether the NAV
      enrichment prohibition should stay, be tightened, or (only if NAV
      confirms AI scope in writing) be revisited as a deliberate, tested
      change.

## Explicitly out of scope (do not do)

- No full production crawl, no bulk ingestion, no "millions of listings" claims.
- No enabling automatic scheduled ingestion for production.
- No deployment/publish, no billing changes, no Stripe changes.
- No applying the proposed migration or modifying hosted Supabase.
- No submitting real job applications.
