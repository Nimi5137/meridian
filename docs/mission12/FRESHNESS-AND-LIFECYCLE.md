# MISSION012 — Freshness & Lifecycle

Freshness is the core correctness concern of job data. This mission models it
explicitly rather than relying on a single `active` boolean.

## Distinct timestamps

Every record carries eight distinct timestamps so that "when did this change"
is never conflated with "when was it seen":

| Timestamp | Meaning |
|---|---|
| `published_at` | The source's original posting date. **Never reset on rediscovery.** |
| `first_discovered_at` | When Meridian first saw this vacancy. |
| `last_fetched_at` | Last time the record was fetched from a source. |
| `last_verified_active_at` | Last time evidence confirmed the vacancy is still open. |
| `last_changed_at` | Last time the record's content materially changed. |
| `expires_at` | Scheduled expiration (when a listing is expected to close). |
| `next_verification_at` | Next scheduled re-verification (adaptive). |
| `source_updated_at` | The source's own last-update marker, if provided. |

## Lifecycle states

| Status | Meaning |
|---|---|
| `ACTIVE_VERIFIED` | Open, with evidence confirming it. |
| `ACTIVE_UNVERIFIED` | Seen but not yet confirmed open. **New listing ≠ verified.** |
| `STALE` | Beyond the staleness window without re-verification. |
| `CLOSED` | Confirmed closed by repeated absence / explicit closure evidence. |
| `EXPIRED` | Past its scheduled expiration. |
| `SOURCE_UNAVAILABLE` | The source is temporarily failing; the listing's openness is unknown, not disproven. |
| `REJECTED` | Failed validation (malformed, blocked, policy violation). |

## Events

`DISCOVERED`, `FETCHED`, `VERIFIED_ACTIVE`, `REFRESHED`, `CLOSED_EVIDENCE`,
`MISS`, `EXPIRATION_REACHED`, `SOURCE_FAILURE`, `SOURCE_RECOVERED`.

## The correctness rules (enforced deterministically)

1. **New listing ≠ verified.** A first sighting yields `ACTIVE_UNVERIFIED`,
   not `ACTIVE_VERIFIED`.
2. **Success response ≠ proof open.** Reaching the source does not prove the
   vacancy is open; only verification evidence does.
3. **Missing in one crawl ≠ closed.** A single miss does not close a vacancy.
   Closure requires **repeated** misses (default `closeAfterMisses = 3`).
4. **Temporary source failure ≠ mass expiration.** A failing source sets
   `SOURCE_UNAVAILABLE` and schedules a retry; it does not expire listings.
5. **Repeated closure evidence updates status.** Closure accumulates miss
   evidence and only transitions to `CLOSED` after the threshold.
6. **Expired/closed excluded from active.** `CLOSED`, `EXPIRED`, and `REJECTED`
   are excluded from the active search set.
7. **Adaptive verification schedules.** `nextVerificationAt` returns sooner for
   fresh/change-prone listings and longer for stable ones — fully deterministic.
8. **Preserve original posting date.** `published_at` is never overwritten or
   reset by a later rediscovery.
9. **Never reset age on rediscovery.** Staleness is measured from the last
   *verification* (or discovery, if never verified), not from fetch time, so a
   re-fetch cannot mask staleness.

## Staleness semantics (implementation note)

`withStaleness` measures from `last_verified_at ?? discovered_at`. A re-fetch
without verification (`REFRESHED`) updates `last_fetched_at` but does **not**
reset the staleness clock. This prevents a crawl that merely touches records
from silently refreshing their freshness.

## Transition table (abbreviated)

```
DISCOVERED          → ACTIVE_UNVERIFIED
VERIFIED_ACTIVE     → ACTIVE_VERIFIED
REFRESHED           → same status, update last_fetched_at, maybe STALE
MISS (< threshold)  → same status, increment miss_count
MISS (>= threshold) → CLOSED
EXPIRATION_REACHED  → EXPIRED
SOURCE_FAILURE      → SOURCE_UNAVAILABLE
SOURCE_RECOVERED    → re-evaluate (back to prior active status or ACTIVE_UNVERIFIED)
```

Closed and `SOURCE_UNAVAILABLE` states are terminal-ish: they do not silently
become `ACTIVE_VERIFIED`; recovery is an explicit event that re-applies
verification.

## Test coverage

`tests/lifecycle.test.ts` covers discovery, verification, closure after
repeated misses (and not before), staleness beyond the window, source failure,
expiration, and the adaptive verification schedule (unverified listings are
re-checked at least as often as verified ones).
