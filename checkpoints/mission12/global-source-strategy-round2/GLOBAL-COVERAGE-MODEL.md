# Mission012 — Global Coverage Model (Round-2 corrected)

**Research execution date:** 2026-12-06 (UTC) for re-verified assumptions; original model calibration 2026-11-21. This is a **model**, not measured data. Provider **total listing counts** are marketing claims and are **not** treated as unique active listings accessible to Meridian.

**Round-2 change:** the model now reports **two separate estimates per scenario** — *technically obtainable* and *legally cleared* — because technical access is not the same as commercial rights.

## 1. The formula

A single transparent formula is used throughout:

```
active_unique = gross × (1 − overlap) × freshness_retention
```

- **gross** = gross distinct source records collected in the scenario window.
- **overlap** = fraction of records that are duplicates of records already present (a single blended rate; see limitations — this is not pairwise subtraction and avoids double-counting 3-way+ duplicates).
- **freshness_retention** = fraction of deduplicated records still active (not stale/closed) at measurement time.

The model distinguishes:
- **gross observations** → **gross distinct source records** → **unique canonical jobs** → **currently active** → **verified-active** → **stale/closed**.
- **monthly acquisition flow** (how many records flow in per month) is **not** the same as **current active inventory stock** (how many are live right now). Only the latter is modeled here.

## 2. Scenarios — two estimates each

| Scenario | Technically obtainable active unique | Legally cleared active unique |
|----------|-------------------------------------|-------------------------------|
| Conservative | ~96k | **Cannot yet be reliably quantified** |
| Realistic | ~566k | **Cannot yet be reliably quantified** |
| Aggressive | ~1.7M | **Cannot yet be reliably quantified** |

**Legally cleared supply** uses **only Category A sources** (USAJOBS, Sweden JobTech, NAV). No authoritative listing-volume figure for these three sources has been established in this research. **No volume estimate is invented for USAJOBS, NAV or JobTech.** The legally cleared total therefore **cannot yet be reliably quantified** and must be measured empirically before any number is claimed.

The **technical** estimates assume the relevant sources (including Category B and C sources) can be accessed; they are **conditional/technical**, not legally cleared.

## 3. Technical scenario derivation

| Scenario | Gross distinct records | Overlap | Freshness retention | Active unique |
|----------|------------------------|---------|---------------------|---------------|
| Conservative | 0.45M | 0.55 | 0.65 | **~0.096M** |
| Realistic | 1.94M | 0.55 | 0.65 | **~0.566M** |
| Aggressive | 4.2M | 0.55 | 0.65 | **~1.7M** |

```
Realistic: 1,935,000 × 0.45 × 0.65 = 566,287 ≈ 566k   (corrected)
```

**Round-1 arithmetic correction retained:** the prior ~640k figure was not supported by its own inputs (1.8M × 0.45 × 0.65 = ~527k). The corrected realistic result is **≈0.53M–0.57M**.

The **realistic technical estimate (~566k) is retained only as a conditional/technical scenario.** Its source assumptions include Category B and C sources whose permissions Meridian does not currently have; it is **not** a legally cleared figure.

## 4. Required gross volume for 1M / 5M / 10M

Using the central yield `(1 − overlap) × freshness_retention = 0.45 × 0.65 = 0.2925`:

| Target | Required gross distinct records | Notes |
|--------|-------------------------------|-------|
| 1M | ~3.42M | ~2.2M–5.2M across optimistic–pessimistic yield ranges |
| 5M | ~17.1M | Not achievable from self-serve/partner sources |
| 10M | ~34.2M | Not achievable from accessible sources |

## 5. Corrected 1M / 5M / 10M conclusions (Round-2)

- **Current modeled supply (technical, realistic):** ~0.566M active unique.
- **The realistic technical scenario uses ~1.94M gross.** The optimistic sensitivity requires **~2.2M gross** to reach 1M.
- **Therefore the current realistic gross estimate does NOT demonstrate that 1M is achievable.** 1M is reachable only under optimistic assumptions **and** empirical validation; it is **not** supported by central assumptions.
- **Additional supply needed to reach 1M:** roughly **+0.44M active unique** above the realistic technical estimate (≈ +1.5M gross at central yield).
- **Supply that requires new agreements:** Category B sources (written approvals, commercial licences, partner agreements).
- **Supply that requires closed-platform partnerships:** Indeed, LinkedIn, SEEK, StepStone, iCIMS and similar (no public read path).
- **Supply that remains technically or legally uncertain:** all Category C sources (rights unclear) and the 2 unverified sources.
- **5M and 10M:** **not achievable** from self-serve/partner sources; they would require gross volumes (~17.1M / ~34.2M) and board counts that are not established.

**1M is not called reachable merely because a theoretical scenario can be constructed.**

## 6. ATS board counts and rights (Round-2)

ATS platforms (Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Teamtailor, Personio, and the undocumented Workday/Oracle endpoints) expose **public technical access** to employer-published postings. This is **not** the same as **commercial rights**. For each ATS source the following must be distinguished:

| Level | Meaning | ATS status |
|-------|---------|------------|
| Public technical access | The endpoint is reachable without credentials. | Often Yes. |
| Employer authorization | The specific employer has granted permission to collect/use their data. | Not established. |
| Commercial storage | Persistent storage of the data is permitted. | Unclear. |
| User-facing display | Displaying the listings to users is permitted. | Unclear. |
| Redistribution | Re-distributing/sublicensing the data is permitted. | Unclear. |

**ATS boards are NOT counted as commercially usable simply because their public endpoints work.** They are Category C (technical potential) unless an employer-specific permission is obtained. **No gross-volume assumption is made from invented board counts.**

## 7. Assumptions and limitations

- Overlap and freshness-retention rates are **assumptions** with sensitivity ranges, **not measured**. They must be validated empirically.
- The blended overlap rate avoids pairwise subtraction that would double-count 3-way+ duplicates, but it is still a simplification; true multi-source duplicate structure is unknown.
- **No empirical validation is claimed.** No live crawl or real listing acquisition was performed (read-only constraint).
- Legally cleared volume is **unquantified** pending measurement of the three Category A sources.
- **Mission012 is NOT claimed complete or accepted.**
