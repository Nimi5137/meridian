# Mission012 — Global Source Strategy (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC) for re-verified classifications; original research 2026-11-21. **READ-ONLY research and planning.** Not legal advice. **Mission012 is NOT claimed complete or accepted.**

> **Round-1 correction note.** The prior version over-stated commercial-access rights. This version applies one standard to all 49 sources: **a public endpoint, developer key, API docs page, or paid subscription is NOT by itself proof of commercial redistribution rights.**

## 1. Strategy in one line

**Acquire from the original (employer ATS feeds) for volume, license for reach (a small number of genuinely rights-clear APIs), and fill gaps regionally — but only where the rights actually permit Meridian's intended use.**

## 2. Four-tier supply model (corrected)

| Tier | What it is | Rights position | Role |
|------|-----------|-----------------|------|
| **T1 — Employer ATS feeds** | Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio, Teamtailor, Workday, Oracle | **Publicly accessible, rights unclear** (no commercial storage/display/redistribution grant) | **Volume** (original, high-unique); requires board-token discovery + per-employer terms review |
| **T2 — Genuinely rights-clear APIs** | USAJOBS, Sweden JobTech, Norway NAV | **Verified commercial** (open licence / CC0 / MIT) | **Anchor** — the only sources with confirmed redistribution rights |
| **T3 — Licensed distribution APIs** | Adzuna, Careerjet (paid), Jooble, CleanJobData, Job Market Finland | **Approval required** (licence/partner/KEHA) | **Reach** — negotiate per-source agreements |
| **T4 — Regional boards & aggregators** | Saramin, JobKorea, MyCareersFuture, Bayt/GulfTalent, Computrabajo, JobsPipe, LoopCV, remote feeds | **Restricted / rights unclear** | **Gap-fill** — limited, high overlap, weak rights |

## 3. The rights standard (applied to every source)

For each source, distinguish seven permissions and record them in the inventory:

1. **Technical access** (can we fetch it?)
2. **Commercial API usage** (may we use it commercially?)
3. **Persistent storage** (may we keep a copy?)
4. **User-facing display** (may we show it to users?)
5. **Redistribution / sublicensing** (may we pass it on?)
6. **AI enrichment / processing** (may we process it with AI?)
7. **Retention / deletion obligations** (what must we delete, and when?)

**Where the evidence does not establish a right, say so explicitly.** Do not force a source into VERIFIED COMMERCIAL ACCESS if only some permissions are established.

## 4. Key corrected findings

- **Only 3 sources are genuinely verified-commercial** (USAJOBS, Sweden JobTech, Norway NAV). All others require approval, have unclear rights, or are restricted.
- **Adzuna:** commercial use requires a written licence after a 14-day evaluation trial → **approval required**.
- **Reed:** API is accessible, but website terms prohibit commercial copying; API-specific commercial terms not published → **rights unclear**.
- **The Muse:** limited, non-sublicensable, revocable licence; no cloning; redistribution prohibited → **rights unclear** for a commercial product.
- **Aggregators (LoopCV, JobsPipe, CleanJobData):** an aggregator licence does **not** convey underlying publisher rights. LoopCV is non-commercial-only; JobsPipe permits display but not bulk redistribution; CleanJobData permits display on paid plans but redistribution needs Enterprise → **not verified** on the old basis.
- **Nordic APIs:** Sweden (CC0) and Norway (MIT) verified via official sources; **Finland Job Market Finland** is **approval-required** (KEHA; prohibits forwarding postings to third parties and marketing dataset-based software without permission).
- **Indeed, LinkedIn, ZipRecruiter, SEEK/JobStreet:** **no read API**; write-only/partner-closed.

## 5. Source acquisition priorities (corrected)

**Tier 2 (anchor, verified-commercial) — do first:**
1. **USAJOBS** (US federal; open licence).
2. **Sweden JobTech** (CC0; redistributable).
3. **Norway NAV** (MIT; redistributable).

**Tier 1 (volume, rights unclear) — do next, with terms review:**
4. **Employer ATS public feeds** — the highest unique-volume supply; each board is one employer. Requires a **board-token discovery** capability (the key engineering asset).

**Tier 3 (reach, approval required) — negotiate:**
5. **Adzuna** (licence), **Careerjet** (paid Job Data API), **CleanJobData** (paid; Enterprise for redistribution), **Jooble**, **Job Market Finland** (KEHA).

**Tier 4 (gap-fill, weak rights):** regional boards and remote feeds; use only with legal review.

## 6. Board-token discovery — the key engineering asset

ATS adapters require a known board token/slug. There is **no master directory** for Greenhouse/Lever/Ashby/etc. boards. A **board-token discovery** capability — enumerating employer ATS boards at scale, storing tokens + rights metadata — is the single highest-leverage engineering asset for Tier-1 volume, and a permanent background job.

## 7. What we do NOT claim

- We do **not** claim any source permits commercial redistribution unless an authoritative grant exists.
- We do **not** treat provider total-listing counts as unique accessible active listings.
- We do **not** claim 1M is realistically reachable (corrected realistic scenario ≈ 0.56M).
- We do **not** claim the ingestion system is production-ready.
- We do **not** claim Mission012 is complete or accepted.

## 8. References
Inline citations resolve to `SOURCE-BIBLIOGRAPHY.md`; per-source detail in `SOURCE-ACQUISITION-INVENTORY.csv`.
