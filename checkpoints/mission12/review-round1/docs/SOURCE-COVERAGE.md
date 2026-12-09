# MISSION012 — Source Coverage

## Scope of coverage

The mission is designed for **global coverage**: countries worldwide, multi-region
and multi-city, remote/hybrid/on-site, all industries, all career levels, all
employment types, multiple languages and currencies, localized titles, and
cross-border vacancies.

**No country list, industry list, or seniority list is hardcoded.** The data
model is schema-flexible, and normalization helpers resolve country codes,
currency codes, and language names from the record itself rather than from a
fixed allowlist. Coverage scales with the sources registered in the adapter
registry — there is no structural cap on which countries/industries/languages
can be ingested.

## Adapter architecture

Sources are registered as `SourceAdapter`s in `src/lib/jobs/sources.ts`. Each
adapter declares an `id`, a `kind`, an `availability` status, and a `fetch`
function. This isolates board-specific parsing and makes coverage additive:
registering a new source is a config/registration change, not a pipeline change.

## Adapter inventory

| Adapter id | Kind | Availability | Basis | Evidence level |
|---|---|---|---|---|
| `greenhouse` | ATS (JSON API) | available | Delegates to `connectors.fetchBoard` | Fixture-tested, **not live-verified** |
| `lever` | ATS (JSON API) | available | Delegates to `connectors.fetchBoard` | Fixture-tested, **not live-verified** |
| `lever_eu` | ATS (JSON API, EU region) | available | Delegates to `connectors.fetchBoard` | Fixture-tested, **not live-verified** |
| `ashby` | ATS (JSON API) | available | Delegates to `connectors.fetchBoard` | Fixture-tested, **not live-verified** |
| `smartrecruiters` | ATS (JSON API) | available | Delegates to `connectors.fetchBoard` | Fixture-tested, **not live-verified** |
| generic JSON feed (`createJsonFeedAdapter`) | Config-driven public JSON feed | available (config-gated) | HTTPS-only, record/byte bounds | Unit-tested with fixture feeds |
| `workday` | Employer career-site | **not_implemented** | No documented, permitted public JSON route | Blocked — throws `BlockedSourceError` |

### Evidence-level legend

- **Implemented**: code written and wired into the pipeline.
- **Locally tested**: exercised against in-repo fixtures/mocks.
- **Tested-against-real-sources**: exercised against the live source. **Not achieved for any source in this environment.**
- **Synthetic**: generated benchmark data only.
- **Blocked**: source cannot be reached or lacks a permitted route.
- **Requires-auth**: needs credentials/permission not available.
- **Not-implemented**: intentionally not built.

## Sources investigated but NOT implemented

Per the operator-facing assessment `JOB_SOURCE_RESEARCH.md` and this session's
review:

- **Workable** — researched, not implemented. Same class as the implemented ATS
  adapters; could be added as a `SourceAdapter` without pipeline changes.
- **Adzuna** — researched, not implemented. Aggregator; requires review of its
  access terms and rate limits before any adapter.
- **Jooble** — researched, not implemented. Aggregator; same review needed.
- **Workday** — the career-site JSON route is undocumented and
  tenant-specific. **NOT implemented** and not relied on as permission.

## Compliance posture

- Only sources with **permitted, documented access** are implemented.
- HTTPS is enforced for the generic feed adapter.
- Byte, record, and page bounds are enforced at fetch time (reusing
  `connectors.fetchBoard` limits: 8 MiB response, 32 MiB buffer, 10k jobs,
  200 pages).
- No auth bypass, CAPTCHA solving, paywall bypass, or credentialed scraping.
- Provenance is recorded per source (`job_source_links` in the proposed
  migration), so every record's origin is traceable.
- Source-specific failures are recorded and observable; a failing source never
  silently returns empty data that could be misread as "no jobs".

## Honest status

No live external integration has been verified in this environment. The sandbox
network cannot reach real ATS endpoints. **All adapters are
fixture-tested, not live-verified.** This mission delivers the adapter
*architecture* and the board-specific adapters written against the documented
API shapes; it does not claim live coverage of any source.
