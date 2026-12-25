# Workable public-jobs source onboarding

## Scope and vendor endpoint

Meridian's Workable adapter consumes only Workable's documented public careers endpoint:

`GET https://www.workable.com/api/accounts/{subdomain}?details=true`

Workable documents this endpoint as returning an account's public jobs; `details=true` includes job descriptions. This differs from the authenticated `/spi/v3/jobs` endpoint, which can return draft, published, closed and archived states and requires the `r_jobs` scope. Meridian deliberately does not use the authenticated endpoint and does not request or process non-public job states.

Vendor documentation:
- [Workable: Using the API to create a careers page](https://help.workable.com/hc/en-us/articles/115012771647-Using-the-Workable-API-to-create-a-careers-page)
- [Workable public account jobs API](https://workable.readme.io/reference/jobs-1)
- [Workable authenticated jobs API and states](https://workable.readme.io/reference/jobs)

## Permission and registration gate

The public endpoint's existence does not establish a right to aggregate, retain, enrich, or commercially redistribute the listings. The adapter is therefore blocked unless an operator has verified and recorded written permission for Meridian's intended commercial use and explicitly sets:

```dotenv
WORKABLE_COMMERCIAL_USE_APPROVED=true
```

The example environment defaults this flag to false. Do not enable it based only on the fact that the endpoint is publicly reachable. Record the permission, scope, permitted retention/display, attribution requirements and any limits in the provider approval register before enabling the flag.

Workable is an account-specific source, so no company subdomains are guessed or registered globally. Add one operator-managed registration per employer in `MISSION12_SOURCES_JSON`:

```json
[
  {
    "id": "workable:acme",
    "kind": "aggregator_api",
    "adapterId": "workable",
    "board": "acme",
    "company": "Acme Ltd",
    "accessMethod": "Workable public careers API",
    "requiresAuthorization": false,
    "schedule": { "intervalMinutes": 360, "enabled": true },
    "rateLimits": { "requestsPerMinute": 2 }
  }
]
```

Only register accounts whose public careers page and commercial reuse permission have been individually checked. The `board` field is the Workable subdomain, not a full URL. Add this object to the complete `MISSION12_SOURCES_JSON` array alongside every other operator-managed registration you intend to run. The current worker treats that JSON as a replacement for the default global source catalogue; providing only the Workable object will therefore omit the defaults. The worker's source registry must include the same registration that is present in the durable job-board queue.

## Adapter guarantees

- Uses HTTPS and the fixed Workable public account endpoint; subdomains are strictly validated. Follows at most three redirects manually and only to the exact HTTPS hosts `www.workable.com` and `apply.workable.com`; all provider redirects remain rejected by default.
- Requests `details=true` and maps only the public `jobs` array.
- Requires a stable shortcode/code/id, title and HTTPS listing/application URL.
- Prefers the vendor's shortlink and preserves original-source attribution.
- Retains account/employer name, country/region/city, publication date, employment type, department, workplace arrangement and available job taxonomy/salary metadata.
- Enforces a 30-second request timeout, an 8 MiB streamed-response limit and a 250-listing per-fetch cap. Capped responses are marked partial rather than reported complete.
- Uses fixture-based tests with an injected transport. No live Workable account was queried and no real postings were ingested by this code change.

## Remaining acceptance checks

- [ ] Obtain and review written permission for the specific commercial use.
- [ ] Verify the employer's public Workable careers page and subdomain.
- [ ] Register the source with a bounded schedule and rate limit.
- [ ] Configure the approval flag only after the permission record is approved.
- [ ] In staging, verify a controlled sample, listing links, employer attribution, deduplication, freshness and closure behavior.
- [ ] Confirm the provider terms allow Meridian's retention, enrichment and display behavior before enabling production use.

Until all checks are complete, Workable remains unavailable to scheduled collection by default.
