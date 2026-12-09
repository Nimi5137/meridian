# Mission012 — Strategy Executive Summary (Round-2 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified classifications; original research 2026-11-21. **READ-ONLY research and planning. Mission012 is NOT claimed complete or accepted. No implementation has been started.**

## 1. Headline

**How many real job listings can Meridian legally acquire, store, enrich and show to paying users today?**

**Three sources** are legally cleared today — **USAJOBS, Sweden JobTech (CC0) and NAV (contractual API terms)**. The **legally cleared active-unique volume cannot yet be reliably quantified**: no authoritative listing-volume figure for these three sources has been established, and none is invented here. It must be measured empirically. Everything beyond these three requires agreements, licences or permissions Meridian does not currently have.

## 2. Corrected source totals (49 sources)

| Status | Count |
|--------|-------|
| VERIFIED COMMERCIAL ACCESS | **3** |
| AVAILABLE, APPROVAL REQUIRED | **6** |
| PUBLIC ACCESS, RIGHTS UNCLEAR | **26** |
| RESTRICTED | **12** |
| UNVERIFIED | **2** |
| **Total** | **49** |

**Supply categories (Round-2):**

| Category | Count |
|----------|-------|
| A — Legally cleared | **3** |
| B — Conditional supply | **18** |
| C — Technical potential | **28** |

## 3. Corrected permission totals

| Permission field | Yes | No — prohibited | Unclear | Conditional |
|---|---|---|---|---|
| Commercial usage | 3 | 6 | 28 | 12 |
| Structured-metadata storage | 3 | 6 | 37 | 3 |
| Full-description storage | 3 | 8 | 36 | 2 |
| User-facing display | 5 | 6 | 33 | 5 |
| Redistribution | 3 | 10 | 32 | 4 |
| AI processing | 2 | 7 | 36 | 4 |

**Redistribution breakdown:** verified **3**; explicitly prohibited **10**; conditional **4**; unclear **32**. (The 46 non-verified are **not** all "unresolved.")

**Derived:** written approval required **19**; API access verified **35**.

## 4. Volume model — technical vs legally cleared

| Scenario | Technically obtainable active unique | Legally cleared active unique |
|----------|-------------------------------------|-------------------------------|
| Conservative | ~96k | **Unquantified** |
| Realistic | ~566k | **Unquantified** |
| Aggressive | ~1.7M | **Unquantified** |

- The **realistic technical** estimate (~566k) is **retained only as a conditional/technical scenario**; its assumptions include sources whose permissions Meridian does not currently have.
- **1M** requires **~2.2M–5.2M gross** (optimistic–pessimistic; ~3.42M central) — **not demonstrated** by the current realistic ~1.94M gross. **1M is not called reachable.**
- **5M** (~17.1M gross) and **10M** (~34.2M gross) are **not achievable** from self-serve/partner sources.

## 5. Economics (one-time vs recurring)

| Scenario | One-time | Recurring monthly |
|----------|----------|------------------|
| Conservative | ~$600 – $6,100 | ~$50 – $1,000 |
| Realistic | ~$1,100 – $10,300 | ~$1,700 – $10,400 |
| Aggressive | ~$2,400 – $26,100 | ~$7,500 – $44,000 |

One-time enrichment/backfill is **not** in the recurring run-rate. Costs are mapped to legal supply categories; **no source is guaranteed supply while its licence is unapproved**. Unquoted provider prices are preserved as transparent modeled ranges.

## 6. Corrections made in Round 2

| Issue | Round-1 | Round-2 |
|-------|---------|---------|
| NAV licensing | Described as MIT licence | **Contractual API terms** (republish/display/analytical use, free, registration + obligations). MIT (if any) covers repo code/docs only. |
| NAV AI processing | Marked `Yes` | **Conditional** (analytical-use clause; not explicit — confirm with NAV). |
| Permission semantics | `No` used for both prohibited and unestablished | **`Yes` / `No — prohibited` / `Unclear` / `Conditional`** applied consistently. |
| Supply model | Single technical volume | **Three categories (A/B/C)** + **technical vs legally cleared** estimates. |
| Aggregator count | Stated 18 | **20** (matches CSV). |
| 46 non-verified redistribution | All "unresolved" | **10 prohibited, 4 conditional, 32 unclear** (3 verified). |
| 1M conclusion | Ambiguous | **Not demonstrated** by realistic gross; only optimistic + empirical validation. |

## 7. Main legal blockers

- Public/employer ATS data does **not** grant commercial redistribution rights (Category C until cleared).
- Free job APIs restrict storage, commercial use, redistribution and AI training.
- **No aggregator** grants redistribution of underlying content.
- Written approvals mandatory for several (e.g. Job Market Finland KEHA); several prohibit commercial use (LoopCV, Saramin).

## 8. Remaining unknowns

- Legally cleared active-unique volume (must be measured for the 3 Category A sources).
- Redistribution/sublicensing for all 46 non-verified sources.
- 4 sources with `unknown` last-verified date (InfoJobs, SEPE, JobKorea, Jobindex).
- Overlap and freshness rates are assumptions, not measured.
- AI-processing permission for NAV (pending confirmation).

## 9. Recommendation

Proceed with **Phase A**: collect and measure the three Category A sources to establish the real legally cleared volume and empirical overlap/freshness rates, **before** treating any larger technical scenario as deliverable supply. Grow the number through **Category B** written approvals/licences and **negotiated agreements**, not by assuming rights-unclear sources are usable.

**Mission012 is NOT claimed complete or accepted. No implementation has been started.**
