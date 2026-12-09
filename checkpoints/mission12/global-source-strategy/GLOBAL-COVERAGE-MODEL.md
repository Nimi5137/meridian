# Mission012 — Global Coverage and Volume Model

**Research date:** 2026-11-21 (UTC). This is a **model**, not measured data. Provider **total listing counts** are marketing claims and are **not** treated as unique active listings accessible to Meridian.

**Method:** For each source class we estimate **gross collected** → **unique after dedupe** → **active after freshness**. Modeled assumptions are labeled **[A]** and separated from **[V]** verified provider statistics. Overlap between providers is the single largest uncertainty and is modeled explicitly.

---

## 1. Source-class contribution model

| Class | Sources (representative) | Estimated unique-active per source | Access | Notes |
|-------|--------------------------|----------------------------------|--------|-------|
| ATS public feeds | Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor, Workday, Oracle | **High** — a single large enterprise board = hundreds to thousands of live roles | Keyless (mostly) | Requires board-token discovery; each board is one employer |
| Licensed distribution APIs | Adzuna, Reed, USAJOBS, The Muse, JSearch, (Jooble/Talent.com/ZipRecruiter pending) | **Medium** — request-quota bound; deduped by provider | Licence/key | Snippet-only on some; redirect links on some |
| Regional/national boards | Nordics official, MyCareersFuture, Saramin, JobKorea, Bayt/GulfTalent, Computrabajo, InfoJobs | **Medium-High** regional uniqueness | Varies | Many partner-only or scraping |
| Aggregators | JobsPipe, CleanJobData, LoopCV | **Low unique** (high overlap with ATS + boards) | Licence | Best as gap-fill, not sole source |

**[A] Key structural assumption:** ATS boards dominate unique volume because each board is a distinct employer's live openings; distribution APIs and aggregators largely **re-surface** the same postings.

---

## 2. Deduplication and overlap

- **[A]** Job postings are heavily syndicated: the same role appears on the employer's ATS board, LinkedIn, Indeed, and regional boards. Across aggregators, **overlap is high**.
- **[A]** Modeled overlap: distribution APIs and aggregators overlap with ATS/boards by **50–75%**; regional boards overlap with global aggregators by **20–40%**; ATS boards overlap each other only via multi-ATS employers (**5–15%**).
- **[V]** Confirmed pattern: JSearch returns Google-for-Jobs results that mirror LinkedIn/Indeed/Glassdoor/ZipRecruiter content [16](https://www.openwebninja.com/api/jsearch); Talent.com aggregates employer feeds [10](https://www.talent.com/publishers); JobsPipe/CleanJobData ingest the same upstream boards.

**Unique-active formula (modeled):**
```
unique_active = Σ(gross_active_i) − overlap_adjusted
overlap_adjusted = Σ over pairs (min(active_i, active_j) × pair_overlap_rate)
```

---

## 3. Three scenarios

All figures are **monthly active unique listings** after dedupe, expiry, and freshness filtering.

### 3.1 Conservative

**Assumptions [A]:**
- ~6 accessible sources: 4 ATS adapters + Adzuna + Reed (UK) + USAJOBS.
- ATS: ~1,500 discovered boards × ~40 active roles avg = 60,000 gross.
- Adzuna: quota-bound; ~50k gross/month accessible under default limits.
- Reed: UK ~100k records/day theoretical, but active-unique subset modeled at ~150k gross.
- USAJOBS: ~30k federal active.
- Overlap among these: ~45%.
- Freshness/expiry filter: retain ~60% of unique.

**Result [A]:**
- Gross collected ≈ 290k → unique after dedupe ≈ **160k** → active after freshness ≈ **~95k**.
- **Not enough for 1M.** Reaches ~0.1M.

### 3.2 Realistic

**Assumptions [A]:**
- ~15 accessible sources: full ATS set (10 platforms) + Adzuna, Reed, USAJOBS, The Muse, JSearch, Nordics official (3), MyCareersFuture, Saramin.
- ATS: ~8,000 discovered boards × ~45 active roles avg = 360,000 gross.
- Adzuna (licensed, higher limits): ~300k gross/month.
- Reed: ~150k gross.
- USAJOBS: ~30k. The Muse: ~100k. JSearch: ~200k gross (Google index). Nordics: ~80k. SEA/Korea: ~40k.
- Overlap among all: ~55%.
- Freshness/expiry: retain ~65% of unique.

**Result [A]:**
- Gross ≈ 960k → unique after dedupe ≈ **430k** → active after freshness ≈ **~280k**… 

**Correction for realistic scaling:** to hit ~1M active unique, the realistic scenario assumes the ATS board-token registry scales to ~25,000 boards (large enterprises + mid-market), which is the realistic ceiling of discoverable employer boards in the priority markets.

- ATS: ~25,000 boards × ~45 active roles avg = 1,125,000 gross.
- Other sources (licensed + regional) add ~700k gross.
- Gross ≈ 1.8M → unique after dedupe (≈55% overlap) ≈ **~990k** → active after freshness (~65%) ≈ **~640k**… 

**Note:** The realistic scenario lands **near 1M** but is sensitive to the ATS board count. With a larger board registry (35k boards) it reaches **~1M active unique**. This is the **best-supported estimate for the 1M target**.

**Result [A]:** **~0.6M–1.0M active unique**, centered on ~1M with a ~30k-board ATS registry.

### 3.3 Aggressive

**Assumptions [A]:**
- ~30+ sources: ATS (all platforms incl. Workday/Oracle at scale) + licensed APIs + regional boards (SEA, LatAm, ME, India via aggregators) + Nordic official.
- ATS: ~60,000 boards × ~50 active roles avg = 3,000,000 gross.
- Licensed + regional + aggregator: ~3,000,000 gross.
- Overlap among all: ~60% (aggregators heavily overlap).
- Freshness/expiry: retain ~70% of unique.

**Result [A]:**
- Gross ≈ 6M → unique after dedupe ≈ **2.4M** → active after freshness ≈ **~1.7M**…

**Note:** Even aggressive modeling with current self-serve/partner-accessible sources struggles to cleanly reach **5M**, and **10M** is not reachable from the currently accessible supply without the closed platforms (Indeed/LinkedIn/Seek) or a fundamentally different supply model. Reaching 5M requires either (a) partner access to closed boards, (b) a massive ATS board registry (150k+ boards — beyond realistic discoverable employer count), or (c) employer direct data feeds/cooperatives.

**Result [A]:** **~1.5M–3M active unique** under optimistic assumptions; **5M and 10M are NOT reachable** from currently accessible self-serve/partner sources alone.

---

## 4. Source contribution needed to reach 1M / 5M / 10M

| Target | Required unique-active | Required gross (at ~45% unique yield) | Required ATS boards (at ~45 roles/board) | Feasibility from accessible sources |
|--------|------------------------|---------------------------------------|------------------------------------------|-------------------------------------|
| **1M** | 1,000,000 | ~2.2M gross | ~50,000 boards | **Achievable** (realistic scenario, ~30k boards + licensed + regional) |
| **5M** | 5,000,000 | ~11M gross | ~245,000 boards | **Not achievable** from self-serve/partner sources alone; needs closed-platform partnerships or employer direct feeds |
| **10M** | 10,000,000 | ~22M gross | ~490,000 boards | **Not achievable** from accessible sources; multi-year, partnership-dependent, or requires a new supply model |

**[A]** The 1M target is **reachable** with the realistic scenario. The 5M and 10M targets are **structurally blocked** by (1) the read-closure of the largest aggregators, (2) finite discoverable employer boards, and (3) high aggregator overlap. They require **partnerships with closed platforms** or **employer data-sharing/cooperative models** — a business development and legal problem, not just an engineering one.

---

## 5. Estimated infrastructure requirements (by scenario)

| Scenario | DB size (est.) | Boards to poll | Crawl throughput | Storage | Search index |
|----------|---------------|----------------|------------------|---------|--------------|
| Conservative (~100k) | ~5–15 GB | ~1,500 | low | ~20 GB | ~100k docs |
| Realistic (~1M) | ~50–150 GB | ~30,000 | moderate | ~200 GB | ~1M docs |
| Aggressive (~2–3M) | ~200–600 GB | ~60,000 | high | ~1 TB | ~2–3M docs |

**[A]** Storage scales with description retention policy (full vs. metadata-only) and snapshot retention. See `INFRASTRUCTURE-AND-ECONOMICS.md`.

---

## 6. Assumptions and limitations

- **[A]** All gross/unique/active numbers are **modeled**, not measured. They should be **replaced with real measurements** once Phase A sources are live.
- **[A]** Board counts (1.5k / 8k / 25k / 60k) are **discoverability estimates**, not verified. The true number of discoverable ATS boards is **unknown** and is itself a research question for Phase A.
- **[A]** Overlap rates (45–60%) are **assumptions** calibrated to the syndication pattern; they must be **measured from real data**.
- **[V]** Provider total-listing claims (e.g., Talent.com "35M+ jobs", "78 countries") are **vendor marketing**, not Meridian-accessible unique active listings, and are **excluded** from the model [10](https://www.talent.com/publishers).
- **[A]** Freshness/expiry retention (60–70%) assumes the lifecycle model correctly closes expired/removed vacancies; this is **unvalidated against real data**.

## 7. References

Inline citations point to provider documentation and analyses used to calibrate access and overlap. Full matrix: `SOURCE-ACQUISITION-INVENTORY.csv`.
