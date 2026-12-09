# Mission012 — Global Coverage and Volume Model (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC) for re-verified assumptions; original model calibration 2026-11-21. This is a **model**, not measured data. Provider **total listing counts** are marketing claims and are **not** treated as unique active listings accessible to Meridian.

> **Round-1 correction note.** The prior version contained an arithmetic inconsistency in the realistic scenario (1.8M gross × 55% overlap × 65% freshness was stated as ~640k; the correct product is ~527k) and mixed monthly acquisition flow with current active inventory. Both are fixed below using one transparent formula.

## 1. The single formula

```
active_unique = gross_collected × unique_yield_after_deduplication × freshness_retention
where  unique_yield_after_deduplication = (1 − overlap_rate)
```

**Do not mix monthly acquisition flow with the current active inventory stock.** This model estimates the **current active unique inventory** (a stock), not a monthly flow. A separate flow model would be needed for run-rate; the two are not interchangeable.

## 2. The measurement chain (distinct quantities)

These are **not** the same number and must not be conflated:

| Quantity | Definition |
|----------|------------|
| **Gross listing observations** | Every record returned by every source on every poll (raw, may repeat). |
| **Gross distinct source records** | Distinct records within a single source (removes intra-source repeats only). |
| **Unique canonical jobs after deduplication** | One canonical job per real role after cross-source dedupe. |
| **Currently active jobs** | Unique canonical jobs that are still open (posted, not expired/closed). |
| **Verified-active jobs** | Active jobs confirmed still open on the most recent poll. |
| **Stale jobs** | Active jobs not re-confirmed within their freshness window. |
| **Closed/expired jobs** | Jobs confirmed closed, expired, or removed. |

The formula above maps **gross distinct source records** → **unique canonical** → **currently active**.

## 3. Source-class contribution model

| Class | Sources (representative) | Estimated unique-active per source | Access | Notes |
|-------|--------------------------|----------------------------------|--------|-------|
| Employer ATS feeds | Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor, Workday, Oracle | **High** — a single large enterprise board = hundreds to thousands of live roles | Keyless (mostly) | Requires board-token discovery; each board is one employer; **rights unclear** (see legal doc) |
| Licensed distribution APIs | USAJOBS, Sweden JobTech, Norway NAV, (Adzuna, Careerjet, Jooble, CleanJobData pending) | **Medium** — request-quota bound; deduped by provider | Licence/key | Snippet-only or redirect on some; **only 3 sources are genuinely verified-commercial** |
| Regional/national boards | Finland JMF, Saramin, JobKorea, MyCareersFuture, Bayt/GulfTalent, Computrabajo, InfoJobs | **Medium-High** regional uniqueness | Varies | Many partner-only or scraping |
| Aggregators | JobsPipe, CleanJobData, LoopCV | **Low unique** (high overlap with ATS + boards) | Licence | Best as gap-fill, not sole source; **no redistribution rights** |

**[A] Key structural assumption:** ATS boards dominate unique volume because each board is a distinct employer's live openings; distribution APIs and aggregators largely **re-surface** the same postings. **This is an assumption, not a measured fact.**

## 4. Deduplication and overlap — modeled, with limitations

- **[A]** Job postings are heavily syndicated: the same role appears on the employer's ATS board, LinkedIn, Indeed, and regional boards.
- **[A] Modeled overlap rates (assumptions, not measured):**
  - Distribution APIs/aggregators overlap with ATS/boards by **50–75%**.
  - Regional boards overlap with global aggregators by **20–40%**.
  - ATS boards overlap each other only via multi-ATS employers by **5–15%**.
- **[V] Confirmed pattern:** JSearch returns Google-for-Jobs results mirroring LinkedIn/Indeed/Glassdoor/ZipRecruiter; Talent.com aggregates employer feeds; JobsPipe/CleanJobData ingest the same upstream boards.

**Limitation of the modeled deduplication method.** The formula uses a single aggregate `overlap_rate`. A **pairwise** subtraction (`Σ min(a,b) × pair_overlap`) **double-counts three-way and higher-order duplicates** and can understate unique count. The single-rate model avoids pairwise double-counting but **cannot resolve overlap structure** — it assumes a uniform blend. Both approaches are approximations; **empirical measurement on real data is required** before these rates are trusted. Overlap rates are therefore **assumptions with sensitivity ranges**, not facts.

## 5. Three scenarios (corrected)

All figures are **current active unique listings** after dedupe and freshness filtering, using `active_unique = gross × (1 − overlap) × freshness_retention`.

### 5.1 Conservative
**Assumptions [A]:** ~6 accessible sources (ATS subset + Adzuna + Reed + USAJOBS).
- Gross: ATS 1,500 boards × 40 = 60k; Adzuna 50k; Reed 150k; USAJOBS 30k → **gross ≈ 290k**.
- Overlap 45% → unique_yield 0.55 → **unique ≈ 160k**.
- Freshness retention 60% → **active ≈ 96k**.

**Result [A]: ~96k active unique.** Not enough for 1M (reaches ~0.1M).

### 5.2 Realistic (corrected)
**Assumptions [A]:** full ATS set (10 platforms) + USAJOBS, Sweden JobTech, Norway NAV, Adzuna, Reed, The Muse, JSearch, Finland JMF, MyCareersFuture, Saramin, JobKorea.
- ATS: 25,000 discovered boards × 45 active roles avg = **1,125,000 gross**.
- Licensed + regional: Adzuna 300k; Reed 150k; USAJOBS 30k; The Muse 100k; JSearch 200k; Sweden+Norway 120k; Finland JMF 40k; SEA/Korea 40k → **≈ 810k gross**.
- **Gross ≈ 1,935,000**.
- Overlap 55% → unique_yield 0.45 → **unique ≈ 871k**.
- Freshness retention 65% → **active ≈ 566k**.

**Arithmetic check (the corrected inconsistency):**
```
1,935,000 × 0.45 × 0.65 = 566,287 ≈ 566k
```
The prior document stated ~640k from "1.8M gross, 55% overlap, 65% freshness". The correct product of those same inputs is:
```
1,800,000 × 0.45 × 0.65 = 526,500 ≈ 527k
```
**The ~640k figure was not supported by its own inputs.** The corrected realistic result is **≈ 0.53M–0.57M active unique** (≈ **0.56M** at 1.94M gross).

**Result [A]: ~0.53M–0.57M active unique. This is BELOW 1M under the central corrected assumptions.**

### 5.3 Aggressive
**Assumptions [A]:** ATS (all platforms incl. Workday/Oracle at scale) + licensed APIs + regional boards + Nordic official + aggregators.
- ATS: 60,000 boards × 50 = **3,000,000 gross**.
- Licensed + regional + aggregator: **≈ 3,000,000 gross**.
- **Gross ≈ 6,000,000**.
- Overlap 60% → unique_yield 0.40 → **unique ≈ 2.4M**.
- Freshness retention 70% → **active ≈ 1.68M**.

**Result [A]: ~1.7M active unique.** Even under aggressive assumptions, **5M and 10M are not reachable** from currently accessible self-serve/partner sources alone.

## 6. Sensitivity of the 1M target to assumptions

Composite yield = unique_yield × freshness_retention. Required gross to reach 1M = 1,000,000 / composite_yield.

| Scenario | Overlap | Unique yield | Freshness | Composite yield | **Gross required for 1M** |
|----------|---------|--------------|-----------|-----------------|----------------------------|
| Optimistic | 35% | 0.65 | 70% | 0.455 | **≈ 2.20M** |
| Central (realistic) | 55% | 0.45 | 65% | 0.2925 | **≈ 3.42M** |
| Pessimistic | 65% | 0.35 | 55% | 0.1925 | **≈ 5.20M** |

**Conclusion on 1M:** Under the **central corrected assumptions, 1M is NOT reached** by the realistic scenario (~0.56M). Reaching 1M requires **≈ 2.2M–5.2M gross** depending on overlap/freshness — i.e. it is achievable **only under optimistic assumptions** and/or a materially larger ATS board registry, and **must be validated against real measured overlap and board counts**. It should **not** be asserted as realistically reachable without that evidence.

## 7. Source contribution needed to reach 1M / 5M / 10M

Using the central realistic composite yield (0.2925) and assuming ATS supplies ~60% of gross at ~45 roles/board:

| Target | Required unique-active | Required gross (central yield) | Required ATS boards (ATS ≈ 60% of gross) | Feasibility |
|--------|------------------------|-------------------------------|------------------------------------------|-------------|
| **1M** | 1,000,000 | **≈ 3.42M gross** | **≈ 46,000 boards** | Reachable **only under optimistic assumptions** or a larger board registry; needs empirical validation |
| **5M** | 5,000,000 | **≈ 17.1M gross** | **≈ 228,000 boards** | **Not achievable** from self-serve/partner sources alone |
| **10M** | 10,000,000 | **≈ 34.2M gross** | **≈ 456,000 boards** | **Not achievable** from accessible sources; needs closed-platform partnerships or a new supply model |

**[A]** The 5M and 10M targets are **structurally blocked** by (1) the read-closure of the largest aggregators, (2) finite discoverable employer boards, and (3) high aggregator overlap. They require **partnerships with closed platforms** or **employer data-sharing/cooperative models** — a business-development and legal problem, not just engineering.

## 8. Estimated infrastructure requirements (by scenario)

| Scenario | Active unique | DB size (est.) | Boards to poll | Storage | Search index |
|----------|---------------|---------------|----------------|---------|--------------|
| Conservative (~96k) | ~0.1M | ~5–15 GB | ~1,500 | ~20 GB | ~100k docs |
| Realistic (~566k) | ~0.57M | ~30–90 GB | ~25,000 | ~120 GB | ~0.6M docs |
| Aggressive (~1.7M) | ~1.7M | ~150–450 GB | ~60,000 | ~0.5–1 TB | ~1.7M docs |

**[A]** Storage scales with description retention policy (full vs. metadata-only) and snapshot retention. See `INFRASTRUCTURE-AND-ECONOMICS.md`.

## 9. Assumptions and limitations

- **[A]** All gross/unique/active numbers are **modeled**, not measured. Replace with real measurements once Phase A sources are live.
- **[A]** Board counts (1.5k / 25k / 60k) are **discoverability estimates**, not verified. The true number of discoverable ATS boards is **unknown**.
- **[A]** Overlap rates are **assumptions**; the single-rate model cannot resolve overlap structure (see §4).
- **[V]** Provider total-listing claims (e.g., Talent.com "35M+ jobs") are **vendor marketing**, not Meridian-accessible unique active listings, and are **excluded**.
- **[A]** Freshness/expiry retention (55–70%) assumes the lifecycle model correctly closes expired/removed vacancies; **unvalidated against real data**.

## 10. References
Inline citations point to provider documentation and analyses. Full matrix: `SOURCE-ACQUISITION-INVENTORY.csv`.
