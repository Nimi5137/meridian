# Mission012 Phase 2 — Technical Onboarding Plans (Three Pilot Sources)

**Date:** 2026-12-06 (UTC). One plan per pilot source. Legal classifications preserved unchanged from the accepted strategy. Provider-specific API details marked **[verify]** must be confirmed against the provider's current documentation during onboarding — they are **not** invented here. **Not legal advice.**

---

## Plan 1 — Sweden JobTech (Platsbanken)

**source_id:** `sweden_jobtech` · **Legal basis:** CC0 1.0 · **AI enrichment:** cleared

### 1.1 Legal permission and limitations
- **Permitted:** job-ad data published under **CC0 1.0** (public domain); commercial reuse, storage, display, redistribution, and AI processing explicitly permitted; **no attribution required**.
- **Limitation:** CC0 covers the **dataset as published**. Third-party content embedded in individual ads and any personal data are **not assumed CC0-cleared**. Personal-data obligations (GDPR) apply independently.
- **Classification:** Category A — legally cleared. User-facing republication `Yes`; third-party redistribution `Yes`; AI processing `Yes`.

### 1.2 Registration, API keys and credentials
- **Registration:** Not required for the public feed. An API key may be issued via the developer portal **[verify]**.
- **Credentials:** API key **or** keyless public access **[verify]**. No terms-acceptance step documented.
- **Credential handling:** store server-side only (secret manager); never expose to the browser.

### 1.3 Authentication and rate limits
- **Auth:** API key (header/query) if issued; otherwise keyless **[verify]**.
- **Rate limits:** documented per the JobTech developer API **[verify]**. Enforce a conservative per-source `requestsPerMinute` in the source registration and back off on `429`.

### 1.4 Pagination and incremental-update strategy
- **Pagination:** the JobTech job-search API supports bounded result pages **[verify exact cursor/offset mechanics]**.
- **Incremental update:** prefer a time-bounded window (e.g. listings updated since the last crawl) where the API supports it **[verify]**; otherwise full-board pagination with the existing keyset/offset strategy. Reuse `findBySourceBoard` reconciliation for complete-crawl miss detection.

### 1.5 Available job fields and full-description access
- **Fields:** title, employer, location, published/updated timestamps, and full description **[verify the exact field names for the field mapping]**.
- **Full-description access:** `Yes` (full description storage verified). Map into `RawListing` via the generic JSON-feed `fieldMap`.

### 1.6 Expected freshness and deletion/update handling
- **Freshness:** depends on the source's update cadence **[verify]**. The lifecycle state machine applies: verified-active → stale → closed after repeated misses.
- **Deletion/update:** reconcile via `reconcileCrawl` (complete-crawl reconciliation); listings absent from a full successful crawl accumulate misses and close after `closeAfterMisses`.

### 1.7 Geographic and language coverage
- **Geography:** Sweden. **Language:** Swedish (descriptions). Normalize country via `normalizeCountry`; language fields pass through the normalized model.

### 1.8 Cost assumptions
- **Free.** No licence cost. Only AI enrichment token spend (cleared) and infra/storage/egress.

### 1.9 Exact integration prerequisites
1. Confirm the JobTech endpoint is a **permitted public feed** and obtain the exact field mapping **[verify]**.
2. Implement an adapter (prefer reusing `createJsonFeedAdapter` with a validated `FeedMapping`; add a dedicated adapter if auth/pagination differs).
3. Apply the proposed Mission012 schema (schema gate).
4. Register the source in the operator registry with a schedule and rate limit.
5. Wire the AI provider for enrichment (cleared).

### 1.10 Tests needed before production approval
- Adapter fetch against a **mocked** JobTech response (field mapping, bounded bytes, record limit).
- SSRF guard: reject non-public/internal feed URLs (existing `mission12-feed-safety` coverage).
- End-to-end pipeline test: normalize → dedupe → lifecycle → enrich → commit (pg-mem / in-memory).
- Reconciliation test: complete-crawl miss detection and closure.
- Keyset-pagination test for large boards.
- A **read-only smoke test** against the live endpoint (after credentials) that fetches a bounded page and asserts field presence — no bulk storage until approved.

---

## Plan 2 — USAJOBS (OPM)

**source_id:** `usajobs` · **Legal basis:** Open licence (44 U.S.C.) · **AI enrichment:** cleared

### 2.1 Legal permission and limitations
- **Permitted:** Public Data may be copied, stored, reformatted, adapted, analyzed, published, redistributed, and used for lawful commercial/non-commercial purposes **without prior OPM approval** (44 U.S.C. §§ 3502, 3506(b)(6); terms revised Oct 2026).
- **Conditions:** credit USAJOBS; link to the official announcement; do not imply OPM endorsement; **no applicant PII**.
- **Classification:** Category A — legally cleared. User-facing republication `Yes`; third-party redistribution `Yes`; AI processing `Yes`.

### 2.2 Registration, API keys and credentials
- **Registration:** **Required.** Register for a USAJOBS API key via the developer portal **[verify]**.
- **Credentials:** API key (header/query) **[verify exact auth scheme]**.
- **Terms acceptance:** `Yes` — accept the API terms as part of registration.
- **Credential handling:** server-side secret manager only.

### 2.3 Authentication and rate limits
- **Auth:** API key **[verify header/query parameter]**.
- **Rate limits:** documented per the USAJOBS API **[verify]**. Enforce a conservative `requestsPerMinute` and back off on `429`.

### 2.4 Pagination and incremental-update strategy
- **Pagination:** USAJOBS API supports offset/page or cursor pagination **[verify]**.
- **Incremental update:** prefer a posting-date/update window where supported **[verify]**; otherwise full pagination with reconciliation. Reuse `findBySourceBoard` for complete-crawl miss detection.

### 2.5 Available job fields and full-description access
- **Fields:** title, agency/employer, location, posting/closing dates, and full description **[verify exact field names]**.
- **Full-description access:** `Yes` (full-description storage verified).

### 2.6 Expected freshness and deletion/update handling
- **Freshness:** federal postings have defined open/close windows **[verify]**. Map closing dates to `EXPIRATION_REACHED` lifecycle events where available.
- **Deletion/update:** reconcile via `reconcileCrawl`; respect the "no applicant PII" condition (strip applicant-identifying content from stored descriptions).

### 2.7 Geographic and language coverage
- **Geography:** US federal government only. **Language:** English.

### 2.8 Cost assumptions
- **Free.** No licence cost. AI enrichment token spend (cleared) plus infra/storage/egress.

### 2.9 Exact integration prerequisites
1. Register for a USAJOBS API key and accept terms **[user action]**.
2. Implement a **new authenticated adapter** (USAJOBS is not an ATS board; it needs a dedicated adapter with API-key auth and USAJOBS field mapping).
3. Apply the proposed Mission012 schema (schema gate).
4. Register the source in the operator registry (schedule + rate limit).
5. Wire the AI provider for enrichment (cleared).
6. Confirm the "credit USAJOBS / link to announcement / no PII" attribution requirements in the display layer.

### 2.10 Tests needed before production approval
- Adapter fetch against a **mocked** USAJOBS response (auth header, field mapping, bounded bytes).
- Auth-failure handling: missing/invalid key fails closed (no silent empty import).
- End-to-end pipeline test (normalize → dedupe → lifecycle → enrich → commit).
- PII-stripping test for stored descriptions.
- Reconciliation + expiration tests.
- A **read-only smoke test** against the live endpoint (after credentials) fetching a bounded page.

---

## Plan 3 — Norway NAV (Arbeidsplassen)

**source_id:** `norway_nav` · **Legal basis:** Contractual API terms (NOT MIT) · **AI enrichment: CONDITIONAL**

### 3.1 Legal permission and limitations
- **Permitted:** consumers may **republish and display** received job ads on their **own services** and/or use them for **statistical/analytical** purposes, free of charge. Job data is **NOT MIT-licensed**.
- **Limitations:**
  - **Third-party sublicensing/bulk transfer/redistribution outside own service: `Unclear`** — not established by the terms.
  - **Mandatory conditions:** immediate removal of inactive/deleted ads; immediate update of changed ads; direct deep-link to the employer application function; personal-data compliance (Norwegian Personal Data Act LOV-2018-06-15-38; separate controllers).
  - **AI processing: `Conditional`** — statistical/analytical use is explicit; **generative-AI/LLM enrichment is not expressly named**. **NAV must NOT be sent through AI enrichment until NAV confirms its AI-processing scope in writing.**
- **Classification:** Category A for **legal permission** (acquire/store/display). **Not** cleared for the full acquire → store → AI-enrich → display workflow until AI scope is confirmed.

### 3.2 Registration, API keys and credentials
- **Registration:** **Required.** Consumer registration + **written terms acceptance**.
- **Credentials:** **private Bearer JWT token** (a rotating public token exists for experiments; production requires the private token) **[verify]**.
- **Terms acceptance:** `Yes` — written acceptance required.
- **Credential handling:** server-side secret manager; rotate per the provider's guidance.

### 3.3 Authentication and rate limits
- **Auth:** `Authorization: Bearer <private-jwt>` **[verify]**.
- **Rate limits:** documented per the NAV API **[verify]**. Enforce `requestsPerMinute` and back off on `429`.

### 3.4 Pagination and incremental-update strategy
- **Pagination:** the NAV PAM stilling feed supports bounded pages **[verify exact mechanics]**.
- **Incremental update:** prefer an updated-since window where supported **[verify]**. NAV's **immediate removal/update obligations** make complete-crawl reconciliation (`reconcileCrawl`) essential — listings removed at the source must be closed promptly.

### 3.5 Available job fields and full-description access
- **Fields:** title, employer, location, dates, and full description **[verify exact field names]**.
- **Full-description access:** `Yes` (full-description storage verified).

### 3.6 Expected freshness and deletion/update handling
- **Freshness:** NAV's terms require **immediate** removal of inactive/deleted ads and **immediate** update of changed ads. This is the **strictest** of the three pilots — reconciliation latency directly affects compliance.
- **Deletion/update:** complete-crawl reconciliation must run after every successful crawl; missed listings close promptly. Deep-link to the employer application function must be preserved.

### 3.7 Geographic and language coverage
- **Geography:** Norway. **Language:** Norwegian.

### 3.8 Cost assumptions
- **Free.** No licence cost. **AI enrichment token spend is EXCLUDED** until NAV confirms AI scope (conditional future cost only). Infra/storage/egress only for the baseline.

### 3.9 Exact integration prerequisites
1. **User action:** complete NAV consumer registration, accept terms in writing, obtain a **production private JWT token**.
2. **User/external action:** obtain NAV's **written confirmation of AI-processing scope** before any enrichment (or proceed without enrichment for NAV).
3. Implement a **new authenticated adapter** (Bearer JWT auth, NAV field mapping).
4. Apply the proposed Mission012 schema (schema gate).
5. Register the source in the operator registry (schedule + rate limit).
6. **Do NOT wire NAV into the enrichment stage** until AI scope is confirmed.
7. Confirm Norwegian Personal Data Act / controller obligations with qualified legal review.

### 3.10 Tests needed before production approval
- Adapter fetch against a **mocked** NAV response (Bearer auth, field mapping, bounded bytes).
- Auth-failure handling (expired/invalid token fails closed).
- **AI-exclusion test:** assert NAV listings are **not** passed to the enrichment adapter until the AI-scope flag is set (enforced at the worker/enrichment-wiring layer).
- Reconciliation test: immediate removal/update handling (compliance-critical).
- End-to-end pipeline test (normalize → dedupe → lifecycle → commit, **without** enrichment for NAV by default).
- A **read-only smoke test** against the live endpoint (after credentials) fetching a bounded page.

---

## Cross-source notes

- All three pilots share the same schema gate, pipeline, and reconciliation machinery — only the **adapter** and **credential** differ.
- **NAV AI restriction is binding across all scenarios** and is enforced both in the strategy docs and must be enforced in the enrichment wiring.
- None of the three is operationally verified; the smoke tests are the first live-touch step and require credentials/approvals.
