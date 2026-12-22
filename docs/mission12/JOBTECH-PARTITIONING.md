# JobTech geographic and taxonomy partitions

JobTech's `/search` API supports bounded pagination but has an offset ceiling. Meridian intentionally keeps each worker fetch bounded by its existing page, record, response-size, retry and lease budgets. A broad `all` search is therefore not a complete archive crawl when the provider reports substantially more results than the worker can retrieve in one run.

## Board identifier syntax

The JobTech adapter accepts these operator-managed board values:

| Board | API filter |
|---|---|
| `all` | No query/partition filter (existing behaviour) |
| `region__<taxonomy-id>` | `region=<taxonomy-id>` |
| `municipality__<taxonomy-id>` | `municipality=<taxonomy-id>` |
| `occupation_field__<taxonomy-id>` | `occupation-field=<taxonomy-id>` |
| Any other legacy board string | `q=<board>` (existing free-text behaviour) |

Partition identifiers are opaque provider taxonomy IDs, limited to letters, digits, underscores and hyphens. The adapter does not infer a taxonomy ID from a place name. An empty or malformed known partition is rejected rather than being sent as a free-text query.

Example operator registration (configuration only; not enabled by this code change):

```json
{
  "id": "jobtech:region:01",
  "kind": "official_api",
  "adapterId": "jobtech",
  "board": "region__01",
  "company": "Swedish Public Employment Service",
  "accessMethod": "JobTech JobSearch API (public CC0 dataset)",
  "requiresAuthorization": false,
  "schedule": { "intervalMinutes": 360, "enabled": false }
}
```

Separate registrations can be created for selected regions, municipalities or occupation fields. The existing worker/registry remains responsible for operator-approved schedules and the normal source lifecycle. This change does not add registrations, insert `job_boards` rows, enable a source or trigger a crawl.

## Limits and completeness

Partitioning makes separate subsets queryable; it does not remove the provider's offset ceiling or Meridian's per-fetch record cap. Each partition still returns a `FetchResult` with `partial=true` when the configured page/record budget prevents full coverage. Operators must monitor each partition's `total`, `pages`, `partial` and `reason` before making coverage claims. A region with more jobs than the per-fetch cap may require a smaller municipality or occupation-field partition, or a separately designed, bounded time-window strategy.

Keep the current production defaults unchanged unless a separate load/lease test justifies a change. Do not register every possible region blindly: choose a limited set based on audience demand, source volume, refresh budget and official taxonomy IDs, then review the resulting source-fetch rate before enabling additional boards.

## Validation

The adapter tests use mocked responses only. They verify that each partition is mapped to the correct official query parameter, does not become an accidental free-text search, preserves the existing `all` and legacy board behaviour, rejects malformed partition identifiers, and keeps explicit adapter options authoritative.