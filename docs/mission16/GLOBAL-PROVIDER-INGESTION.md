# Global job provider ingestion (Mission016)

## Purpose

This workstream expands Meridian's existing durable Mission012 ingestion worker. It does not create a second jobs database or a second ingestion pipeline.

All providers use the existing `SourceAdapter` contract in `src/lib/jobs/sources.ts`:

- `fetch()` returns normalized raw provider listings.
- `fetchDetailed()` additionally reports pages, totals, skipped records and partial results.
- HTTP is handled through the existing bounded `provider-http.ts` transport.
- The existing Mission012 worker performs normalization, deduplication, lifecycle evaluation, enrichment policy checks and lease-fenced persistence.

A new API provider should normally require:
1. One adapter implementing `SourceAdapter`.
2. Registration in `sources.ts`.
3. A server-side registration in `source-registry.ts`.
4. A fixture-based contract test.
5. A written permission record before the provider is enabled.

A new provider does not require a separate database, a new jobs table, or a new worker.

## Providers connected to the shared adapter registry

| Provider / source | Adapter | Access | Default state | Activation requirements |
|---|---|---|---|---|
| Greenhouse | `greenhouse` | Public ATS job-board API | Existing queue registrations | Employer board key and operator registration |
| Lever | `lever` | Public ATS postings API | Existing queue registrations | Employer site/board identifier |
| Lever EU | `lever_eu` | Public EU ATS postings API | Existing queue registrations | Employer site/board identifier |
| Ashby | `ashby` | Public ATS posting API | Existing queue registrations | Employer board identifier |
| SmartRecruiters | `smartrecruiters` | Public company postings API | Existing queue registrations | Employer/company identifier |
| Sweden JobTech / Platsbanken | `jobtech` | Official public API | Enabled | Public CC0 dataset; no API credential |
| USAJOBS | `usajobs` | Official US federal API | Disabled until credentials exist | API key + contact email |
| Norway NAV | `nav` | Official employment-service feed | Disabled until registered | Consumer registration, accepted terms and private token |
| Adzuna | `adzuna` | Commercial aggregator Search API | Disabled | App ID, app key and written commercial licence approval |
| Jooble | `jooble` | Regional REST API | Disabled | Country-specific key and written commercial-use approval |
| Remote OK | `remoteok` | Public JSON feed | Disabled | Meridian's commercial reuse/display model approved; attribution and original link retained |
| Arbeitnow | `arbeitnow` | Public job-board API | Disabled | Commercial reuse approval; backlink and source link retained |
| TheirStack | `theirstack` | Global Jobs Search API aggregating thousands of websites | Disabled | API key + written commercial licence approval; 1 credit per returned job |

The API adapters use the same return contract and enter the same durable ingestion queue. Provider-specific identifiers are namespaced by source and board during normalization and deduplication.

## Current fail-closed behavior

The provider adapter existing in code does not mean Meridian has a licence to use its data in a paid service.

- Adzuna will not make a request unless `ADZUNA_COMMERCIAL_LICENSE_APPROVED=true` and both credentials are present.
- Jooble will not make a request unless `JOOBLE_COMMERCIAL_LICENSE_APPROVED=true` and the relevant country's key is present.
- Remote OK and Arbeitnow will not make requests until their respective approval flags are true.
- USAJOBS requires both its API key and a contact email.
- NAV requires its private token and explicit terms acceptance. The existing NAV AI-enrichment restriction remains in force; this change does not override it.
- JobTech is the only newly registered global feed enabled without credentials because its job dataset is published under CC0.
- TheirStack requires `THEIRSTACK_API_KEY` and `THEIRSTACK_COMMERCIAL_LICENSE_APPROVED=true`; the flag must only be enabled after written permission for Meridian's intended commercial use is verified.

Missing keys do not cause the worker to make anonymous or guessed requests. Unknown or unimplemented adapters are not automatically crawled.

## Environment variables

All provider credentials belong in the **GitHub Actions repository secrets** used by the scheduled ingestion worker, not in browser-visible Next.js variables.

### Adzuna

- `ADZUNA_APP_ID`
- `ADZUNA_APP_KEY`
- Repository variable `ADZUNA_COMMERCIAL_LICENSE_APPROVED` (set to `true` only after a written licence covers the intended Meridian use)

### Jooble

One key per country:

- `JOOBLE_API_KEY_US`
- `JOOBLE_API_KEY_GB`
- `JOOBLE_API_KEY_DE`
- `JOOBLE_API_KEY_FR`
- `JOOBLE_API_KEY_CA`
- `JOOBLE_API_KEY_AU`
- `JOOBLE_API_KEY_HU`
- `JOOBLE_API_KEY_NL`
- `JOOBLE_API_KEY_PL`
- `JOOBLE_API_KEY_IN`

Repository variable: `JOOBLE_COMMERCIAL_LICENSE_APPROVED`.

### Official sources

- `USAJOBS_API_KEY`
- `USAJOBS_USER_AGENT` (the registered contact email required by the API)
- `NAV_FEED_TOKEN`
- Repository variable `NAV_TERMS_ACCEPTED` (only after consumer registration and written acceptance)

### TheirStack

- `THEIRSTACK_API_KEY` (GitHub Actions secret)
- Repository variable `THEIRSTACK_COMMERCIAL_LICENSE_APPROVED` (keep false until the written licence covers commercial display, storage, AI processing, retention and redistribution/links)

The adapter registers 20 country boards (US, GB, DE, FR, CA, AU, HU, NL, PL, IN, AT, CH, BE, ES, IT, SE, NO, FI, IE, SG). Each board is scheduled once daily and is limited to two pages of 50 records. The theoretical maximum is 2,000 returned jobs/credits per day across all 20 markets (about 60,000 credits over 30 days); actual charges depend on returned records. The adapter sends both `posted_at_max_age_days: 1` and `discovered_at_max_age_days: 1`, filters to open jobs, and records the API's credit headers in source metadata. TheirStack documents one credit per returned job and supports the discovery-date filter to avoid repeat charges when a durable checkpoint is available. The current worker does not yet persist a provider-specific discovery cursor, so this first increment uses a bounded rolling daily window rather than claiming fully incremental, zero-duplicate billing.

### Public feeds requiring source-use review

- Repository variable `REMOTEOK_AGGREGATOR_APPROVED`
- Repository variable `ARBEITNOW_API_REUSE_APPROVED`

All new approval variables are absent/false by default. `.env.example` documents the names; it does not contain real credentials.

## Board registration and global coverage

`globalProviderRegistrations()` builds a bounded country/source set. Aggregator boards use compact country/search keys (for example `gb__all` and `hu__jobs`) so country coverage can expand by configuration rather than a new ingestion pipeline.

The worker synchronizes enabled and disabled provider registrations into `job_boards`. This is intentional: if a key or approval flag is removed, a board previously enabled by a prior run is disabled at the next scheduled synchronization.

The worker also imports operator-created boards already in `job_boards` if a registered adapter exists. This preserves current ATS board ingestion and avoids requiring the global registry to duplicate every employer board.

## Database migration

`20261212132850_expand_job_source_identifiers.sql` changes the `job_boards.source` constraint from a hard-coded list of ATS identifiers to a bounded lowercase adapter identifier:

`^[a-z][a-z0-9_]{0,63}$`

It does not accept a URL, arbitrary configuration, a provider token or a user-supplied fetch target. Provider selection remains server-side in the adapter registry.

This migration has been applied to the Meridian Staging Supabase project. It has not been applied to production.

`20261212133755_persist_job_source_metadata.sql` adds the curated `jobs.source_meta` JSONB column and updates the lease-fenced `commit_ingestion_batch` RPC to persist it. The field stores provider-specific metadata such as salary hints, tags and attribution metadata without requiring one database column per provider. Both migrations have been applied and verified on Meridian Staging only.

## Testing

The new tests are fixture-only and do not call provider networks. They cover:

- Adzuna and Jooble commercial approval gates.
- Country-specific Jooble key usage.
- Listing field mapping and original source attribution.
- Remote OK, Arbeitnow and TheirStack approval gates.
- TheirStack country filtering, open-job filtering, two-page retrieval ceiling and provider credit-header capture.
- Pagination and partial-feed accounting.
- Provider registration defaults and credential/approval activation.
- Preserving the employer's actual name rather than replacing it with the aggregator's name.

## Important limits of this increment

This is the first provider-integration tranche, not a claim that every job website in the source inventory has been integrated.

Still requiring separate research, permission clearance, API credentials or adapters include Coresignal, Lightcast, LinkUp, JobsPikr, Careerjet, CleanJobData, JSearch, Talent.com, Reed, The Muse, EURES, Bundesagentur für Arbeit, France Travail, Job Market Finland, and additional country-specific employment services.

LinkedIn, Indeed and Glassdoor are not treated as public job-feed APIs. They require a provider agreement or an authorised source. Workday's public career-site endpoints are not treated as a supported public API.

Remotive's public API terms restrict redistribution to third-party job sites, so it is not included in the active provider set.

## Operational activation

1. Obtain the provider's API credentials.
2. Obtain and review the licence/terms for automated access, commercial use, storage, display, AI enrichment, attribution, retention, update and deletion.
3. Put credential values in GitHub Actions secrets.
4. Set an approval repository variable to `true` only after the permission review is complete.
5. Run a bounded ingestion test and verify unique records, data quality, apply links and cost per 1,000 unique active jobs.
6. Only then keep the provider enabled in scheduled ingestion.

The scheduled GitHub Actions workflow remains gated by the existing `INGESTION_WORKER_ENABLED=true` repository variable. This change does not turn on the scheduled worker for production.


## Headcount Labs adapter (bounded, dormant by default)

The Headcount Labs adapter is registered as one global source board and uses
`GET /v1/jobs/changes`, not a repeated full-catalogue download. It consumes at
most 1,000 change events per worker pass and stores the provider's opaque
`resume_cursor` plus `snapshot_watermark` in service-role-only columns on
`job_boards`. The worker advances that checkpoint only after the associated
job upserts, source removals and task lease completion succeed. If a provider
publication invalidates an old cursor, the adapter safely replays from the
last committed watermark; deduplication and idempotent upserts make replay safe.

Headcount is registered but remains disabled unless both
`HEADCOUNTLABS_API_KEY` and `HEADCOUNTLABS_ODBL_ACCEPTED=true` are present.
The API provides 100,000 records free per organisation per UTC month; each
returned job/change record counts, including records fetched again. The adapter
does not enable paid overage and is capped at 1,000 events per daily pass.

Headcount's database is ODbL 1.0. Commercial use is permitted, but public use
requires the published attribution line and a database derived from Headcount
data must be made available under ODbL. This is a material product/licensing
decision for Meridian and must be accepted before enabling the provider.
Headcount does not license job descriptions, employer names or logos; job
descriptions are not requested or stored unless
`HEADCOUNTLABS_DESCRIPTION_RIGHTS_APPROVED=true` has been separately reviewed. Employer-name reuse has its own
`HEADCOUNTLABS_EMPLOYER_NAME_RIGHTS_APPROVED=true` gate because Headcount does not license employer names or logos.
Per-posting application links and attribution metadata are retained in
`jobs.source_meta`; Meridian must surface the required credits before public
display.

The provider can run alongside Coresignal, TheirStack, Adzuna and other
approved sources. Coresignal no longer disables the rest of the provider
registry. The common backend deduplicator retains source provenance when
different providers represent the same opening.

Initial ingestion is incremental from the last 24 hours; this adapter does not
perform a historical catalogue backfill. Historical import, a larger daily
budget and public attribution presentation are separate, explicitly gated
rollout steps.
