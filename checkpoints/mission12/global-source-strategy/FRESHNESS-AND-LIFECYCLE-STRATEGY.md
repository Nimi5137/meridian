# Mission012 — Global Freshness and Lifecycle Strategy

**Research date:** 2026-11-21 (UTC). Builds on the **implemented** Mission012 lifecycle engine (`src/lib/jobs/lifecycle.ts`) and extends it to a global, multi-source freshness strategy.

---

## 1. Design goals

Meridian must **never present an expired job as current**. The strategy must handle:

- Initial discovery, full crawls, incremental updates, change detection.
- Expiration, closed/removed vacancies, reopened vacancies, employer reposts.
- Cross-source duplicate detection and canonical identity.
- Provenance tracking and source reliability scoring.
- Failed-crawl recovery, rate-limit handling, backoff/retries.
- Crawl scheduling by source reliability and update frequency.
- Time zones, date normalization, and stale-listing detection.

The **already-implemented** `lifecycle.ts` state machine covers the core: it never treats a fetch as proof a vacancy is open, never closes on a single miss, never mass-expires during outage, preserves `posted_at`, and never resets age. This document specifies how to **operate** that engine across a global, multi-source corpus.

---

## 2. The lifecycle model (implemented)

`JobStatus` = `ACTIVE_VERIFIED | ACTIVE_UNVERIFIED | STALE | CLOSED | EXPIRED | SOURCE_UNAVAILABLE | REJECTED`.

Key implemented behaviors (all in `lifecycle.ts`):

- **`DISCOVERED`** → `ACTIVE_UNVERIFIED` (not automatically verified).
- **`VERIFIED_ACTIVE`** → `ACTIVE_VERIFIED` (positive source evidence).
- **`VERIFICATION_MISS`** → increments `miss_count`; closes only after `closeAfterMisses` (default **3**) consecutive misses.
- **`SOURCE_OUTAGE`** → `SOURCE_UNAVAILABLE` (never mass-expires).
- **`SOURCE_RECOVERED`** → `ACTIVE_UNVERIFIED` (re-verification required; does not resurrect old `last_verified_at`).
- **`CLOSURE_CONFIRMED` / `EXPIRATION_REACHED`** → closed; `next_verification_at = null`.
- **`REOPENED`** → `ACTIVE_UNVERIFIED` on positive evidence.
- **`REFRESHED`** → recomputes staleness from **verification age** (not fetch age); **`posted_at` never resets**.
- Adaptive `nextVerificationAt`: younger verified listings verified less often (3/7/14 days by age), stale listings every 1 day, change-prone listings more often.
- `source_confidence` floored at 0.2, lowered by misses/outages.

**This is the correct foundation.** The global strategy is about **operating it well**, not replacing it.

---

## 3. Freshness targets by source class

**[A] Modeled targets** (must be validated against real crawl data):

| Source class | Update mechanism | Target verification freshness | Max acceptable staleness |
|--------------|------------------|-------------------------------|---------------------------|
| ATS public feeds (Greenhouse/Lever/Ashby/etc.) | Poll full board; diff by job id | ACTIVE_VERIFIED within **24h** of change | **14 days** (STALE) |
| Licensed distribution APIs (Adzuna/Reed/USAJOBS) | Paged search + timestamps | **24–48h** | **14 days** |
| Nordic official APIs | Live + change feeds | **24h** | **14 days** |
| Remote feeds (Remote OK/Remotive) | Keyless feed, 24h delay | **24–48h** (respect source delay) | **14 days** |
| Regional boards (SEA/LatAm/ME) | Search polling | **48–72h** | **21 days** |
| Sources without reliable update mechanism | Periodic snapshot | **72h** | **21 days** |

**Measurable freshness KPIs:**
- **Median verification age** of ACTIVE_VERIFIED listings (target: < 48h).
- **% ACTIVE_VERIFIED** within 7 days of a source change (target: > 90%).
- **% STALE** listings (target: < 5% of active).
- **Close-to-change latency:** time from a job's disappearance on the source to `CLOSED` status (target: ≤ 3 verification cycles).

---

## 4. Initial discovery and full crawls

1. **Initial discovery** — seed the corpus from licensed APIs (Adzuna/Reed/USAJOBS/The Muse) + Nordic official APIs + ATS board-token registry. Each listing enters as `ACTIVE_UNVERIFIED`.
2. **Full board crawl** — for each ATS board, fetch the **full board** (Greenhouse/Lever/Ashby return the whole board in one response) and diff against the previous snapshot by job id. New ids → `DISCOVERED`; vanished ids → `VERIFICATION_MISS`.
3. **Complete-crawl reconciliation** — `findBySourceBoard()` (keyset-paginated, round 8) yields every canonical job for a source+board; the worker compares the yielded set against the fetched set to detect **misses** (closed during the crawl) and **new** listings.

---

## 5. Incremental updates and change detection

- **ATS feeds:** no webhooks; use **id-set diffing** on each poll. For large boards, compare `updated_at`/`createdAt`/`publishedAt`/`releasedDate` timestamps to skip unchanged listings.
- **Licensed APIs:** use `postedWithin` / `date_posted` / `published-after` filters to fetch only recent changes where supported (Adzuna, Reed, JSearch).
- **Change detection:** for listings that **changed**, bump `change_count` and re-enrich **only** if the description content hash changed (already implemented via `contentHash`/`shouldEnrich`).
- **Reposts:** a reposted role appears as a **new** id (new source_job_id); dedupe merges it into the canonical listing via provenance, preserving both representations.

---

## 6. Expiration, closure, reopening

- **Expiration:** when a source provides an `expires_at` / `expirationDate` (Reed exposes `expirationDate`), transition to `EXPIRED` at the date. Otherwise rely on **miss-based closure**.
- **Closure:** `CLOSURE_CONFIRMED` when the source explicitly signals closure (404 on a known job, `CLOSED` status, removal from board); otherwise `CLOSED` after `closeAfterMisses` consecutive misses.
- **Reopening:** `REOPENED` only on **positive** source evidence (the job reappears on the board); goes to `ACTIVE_UNVERIFIED` and must be re-verified.
- **Never** treat a successful fetch as proof the vacancy is open — this is enforced in `lifecycle.ts`.

---

## 7. Canonical identity, dedupe, and provenance

- **Canonical identity:** anchored on the **employer's original posting URL** where possible (the strongest stable signal). `canonicalKey` = employer|title|location; `findDuplicate` uses canonical URL + multi-signal corroboration (implemented in `dedupe.ts`).
- **Provenance:** every source representation is preserved in `job_source_links` (source_id, source_job_id, canonical_url, original_url, first/last_seen). A vacancy aggregated from N sources has N provenance rows pointing at one canonical `jobs.id`.
- **Cross-source duplicates:** distribution APIs/aggregators that re-surface an ATS posting merge into the same canonical job via the `job_source_board_canonical` view (DISTINCT collapse, round 7/8).
- **Attribution:** each source's terms govern how the listing may be **displayed**; store the required attribution metadata per source in the registry.

---

## 8. Source reliability scoring

**[A]** Extend the registry with a reliability score derived from observed events (already tracked in `observability.ts`):

- `consecutive_failures`, `last_successful_crawl`, `discovered/fetched/failed` counts.
- **Confidence** (`source_confidence` in `lifecycle.ts`): start 1.0, penalized by misses/outages, floor 0.2.
- **Freshness score:** based on how quickly the source's listings get re-verified after changes.
- **Use:** schedule crawls **more frequently** for high-confidence, high-change sources; **less frequently** for stable/low-confidence sources. **Never** close listings from a source that is itself unreliable without elevated miss thresholds.

---

## 9. Crawl scheduling, rate limits, backoff, retries

- **Per-source schedule:** `intervalMinutes` in the registry, adjusted by reliability and update frequency. High-frequency sources (ATS boards with rapid turnover) polled more often; stable sources less.
- **Rate limits:** honor each source's documented limits (Adzuna 25/min/250/day; Reed 1,000/day; Remotive ~4/day; Remote OK ~1/hr; Lever `Crawl-delay: 1`; Greenhouse throttles abusive callers). The registry's `rateLimits.requestsPerMinute` is the enforcement point.
- **Backoff:** exponential backoff on HTTP 429/5xx and `Retry-After`; respect `Retry-After` headers (Remotive, Lever). **Cap** retries; a source that repeatedly 429s is marked `SOURCE_UNAVAILABLE` (not mass-expired).
- **Retries:** a failed crawl **must not** close otherwise-live jobs; the task lease/retry mechanism (`claim_ingestion_task`/`finish_ingestion_task`, attempts ≤ 3) re-queues failed boards.
- **Anti-bot:** for undocumented endpoints (Workday/Oracle) and scraping routes, use **polite cadence**, respect `robots.txt`, and abort a tenant crawl on a block page rather than committing a partial/truncated board.

---

## 10. Time zones and date normalization

- **Normalize all timestamps to ISO 8601 UTC** on ingestion (already in `connectors.ts`/`normalize.ts`). Source timestamps vary: Greenhouse/Ashby ISO strings, Lever epoch millis, Reed per-job detail, Workday relative text ("Posted Yesterday").
- **Posted-date preservation:** `posted_at` is set from the source's original posting signal (`first_published`/`createdAt`/`publishedAt`/`releasedDate`) and **never reset** on rediscovery or refresh.
- **Expiry/deadline dates:** normalize to UTC; handle source-local time zones for deadline-based expiration.
- **Staleness reference:** measured from `last_verified_at` (or `discovered_at` if never verified) — **not** `last_fetched_at` (already implemented in `withStaleness`).

---

## 11. Avoiding presenting expired jobs as current

1. **Two-phase truth:** a listing is `ACTIVE_VERIFIED` only on **positive** verification; a fetch alone does not verify (enforced in `lifecycle.ts`).
2. **Miss-based closure:** a listing that vanishes from a reliable source closes after the configured miss threshold — it is **removed from active results** before it becomes stale.
3. **Freshness gating in search:** the search layer should only surface listings whose status is `ACTIVE_VERIFIED` or `ACTIVE_UNVERIFIED` **and** whose `next_verification_at`/verification age is within the source's freshness target. `STALE`, `CLOSED`, `EXPIRED`, `SOURCE_UNAVAILABLE` are **excluded** from active results.
4. **Outage isolation:** a source outage marks listings `SOURCE_UNAVAILABLE` (not expired); they are **hidden** rather than shown as current, and re-verified on recovery.
5. **Re-verification on recovery:** after `SOURCE_RECOVERED`, listings return to `ACTIVE_UNVERIFIED` and must be re-verified before appearing as current again — a stale `last_verified_at` is never resurrected.

---

## 12. Failed-crawl recovery

- **Lease-fenced commits:** a failed batch does not commit; a lost lease prevents commit; idempotent upserts make retries safe (implemented in `worker.ts`).
- **Partial crawls:** a truncated board (anti-bot mid-pagination) **must not** be committed as complete; abort the tenant and retry, rather than storing a partial snapshot that would falsely close jobs.
- **Reconciliation:** `reconcileCrawl(store, sourceId, board, seenIds)` returns `{missed, closed}` — listings seen in the store but not in the current fetch are candidates for miss-based closure, gated by the miss threshold.

---

## 13. Measurable acceptance criteria

- **Freshness:** median verification age < 48h; > 90% of ACTIVE_VERIFIED listings within 7 days of a source change; < 5% STALE.
- **Closure latency:** disappeared job closed within 3 verification cycles of a reliable source.
- **No false-active:** zero ACTIVE_VERIFIED listings whose source has been `SOURCE_UNAVAILABLE` for > 1 cycle without re-verification.
- **Recovery:** a simulated source outage + recovery restores correct statuses without mass-expiration.

## 14. References

Inline citations point to provider update mechanisms and limits used to calibrate freshness targets. Full matrix: `SOURCE-ACQUISITION-INVENTORY.csv`.
