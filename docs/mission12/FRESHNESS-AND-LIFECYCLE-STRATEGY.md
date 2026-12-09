# Mission012 — Freshness and Lifecycle Strategy (CORRECTED, Round 3)

**Research execution date:** 2026-12-06 (UTC). This strategy is anchored on the **implemented** `lifecycle.ts` state machine. **READ-ONLY research and planning**; no implementation started.

> **Round-3 correction note.** NAV's contractual terms impose **mandatory immediate removal of inactive/deleted ads and immediate update of changed ads** (see §2, §7 and §7.1). These are **legal-permission obligations** that apply once NAV is operationally activated; **Meridian has not yet completed NAV onboarding** (registration, terms acceptance, private token), so these obligations are **not yet in production**. Dates corrected; no over-claims about production operation. The lifecycle engine is **implemented and locally tested**, but **not verified against real listings**.

## 1. Freshness targets by source class

| Source class | Discovery | Full crawl | Incremental | Freshness target |
|--------------|-----------|-----------|-------------|------------------|
| Employer ATS feeds | Board-token discovery | On first onboarding | Poll per board | **≤24h** change detection |
| Verified-commercial APIs (USAJOBS, Sweden, Norway) | Register/activate | Initial sync | Incremental (modified-window / If-Modified-Since) | **≤24h** |
| Licensed distribution APIs | Approval | Initial sync | Poll (quota-bound) | **≤24–48h** |
| Regional boards | Varies | Initial sync | Poll | **≤48–72h** |
| Remote/aggregator feeds | Keyless | Initial | Poll (window-bound) | **≤24–72h** |

## 2. Discovery, incremental, change detection

- **Discovery:** board-token discovery enumerates employer ATS boards; licensed APIs are registered with credentials.
- **Incremental:** per-source `intervalMinutes` in the registry; NAV uses `If-Modified-Since`; JobTech uses `onlyNew`/modified windows; CleanJobData uses `created_max_age`.
- **Change detection:** content-hash gating (`shouldEnrich`) re-enriches only when the description changes.

## 3. Expiration, closure, reopening, reposts

- **Expiration:** `expires`/deadline-based; `lifecycle.ts` closes jobs past their expiry.
- **Closure:** close-after-misses (default 3 consecutive misses) → `SOURCE_UNAVAILABLE`/`CLOSED`; never mass-expires on outage.
- **Reopening:** a job re-appearing after closure is treated as a reopened/re-posted listing; preserve `posted_at` and provenance.
- **Reposts:** distinct canonical identity prevents a repost from being merged into the closed original unless it is truly the same role.

## 4. Cross-source dedupe and canonical identity

- **Canonical identity:** deterministic multi-signal (canonical URL, title, location, description Jaccard, posted date) via `dedupe.ts`; conservative (0.85 desc threshold / 0.6 merge).
- **Provenance:** `mergeProvenance` preserves all source representations; every record carries its source.
- **Limitation:** the canonical-identity model is **deterministic and locally tested**, but **not validated against real cross-source duplicates** — measured overlap must replace the modeled assumption.

## 5. Source reliability scoring

Track per-source: success rate, latency, freshness adherence, closure rate, and rights-compliance status. Use reliability to schedule (more frequent polls for reliable, high-value sources; backoff for flaky ones).

## 6. Rate limiting, backoff, scheduling, time zones

- **Rate limits:** honor per-source limits (Adzuna 25/min, Reed 1,000/day, Remotive ~4/day, NAV feed, etc.); token-bucket per source.
- **Backoff:** exponential backoff on 429/5xx; circuit-breaker for repeated failures.
- **Scheduling:** per-source intervals; time-zone-aware scheduling; normalize dates to UTC with source timezone awareness.
- **Staleness:** `nextVerificationAt` adaptive verification; stale jobs flagged, not presented as current.

## 7. Never present expired jobs as current

- **Miss-based closure** (default 3) prevents keeping dead listings alive.
- **Freshness gating in search:** exclude/lower `STALE`/`CLOSED`/`EXPIRED` jobs.
- **Outage isolation:** a source outage does not mass-expire other sources' jobs.
- **Expiry removal:** NAV requires removing inactive ads; Adzuna requires removing data on termination.

## 7.1 NAV mandatory freshness/removal obligations (Round-3)

NAV's contractual API terms (not a licence) require, as a condition of **legal permission**:

1. **Immediate removal** of any ad from the results list once it becomes inactive or is deleted at NAV.
2. **Immediate update** of any ad when it is updated in the API.
3. **Direct deep-linking** to the employer application function when an ad is opened.
4. **Personal-data compliance** (separate controllers; Norwegian Personal Data Act); contact fields for inactive ads must not be exposed.

These are **hard contractual obligations**, not soft targets. **However, Meridian has NOT completed NAV onboarding** (registration, written acceptance of terms, production private token), so these obligations are **not yet in production**. The lifecycle engine must implement the immediate removal/update/deep-link paths for NAV-sourced records **before NAV is operationally activated** and treated as cleared supply. **AI enrichment of NAV data must wait until NAV's AI-processing scope is confirmed.**

## 8. Measurable acceptance criteria

- Measured freshness SLA per source class (e.g., ≥95% of active jobs re-confirmed within target window).
- Measured closure latency (expired/closed jobs removed within X hours).
- Zero stale/expired jobs presented as currently active in search.
- Source-reliability scores computed and used for scheduling.

**Caveat:** these targets are **defined**, not yet **measured** — the lifecycle engine has not run against real listings.
