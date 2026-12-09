# Mission012 — Global Implementation Roadmap (CORRECTED, Round 1)

**Research execution date:** 2026-12-06 (UTC). **READ-ONLY research and planning.** This roadmap is a plan; **no implementation has been started** and **Mission012 is NOT claimed complete or accepted.**

> **Round-1 correction note.** Scenario targets and cost figures are corrected to the corrected coverage model and economics. Acceptance criteria emphasize **measured** evidence over modeled assumptions.

## Phase A — Source Foundations

**Goal:** establish the rights-clear anchor sources and the board-discovery capability. **Target milestone: ~100k verified-active listings.**

**Deliverables:**
1. **Board-token discovery worker + registry** — enumerate employer ATS boards; store token + rights metadata per board.
2. **Missing ATS adapters** — Workable, Personio, Recruitee, Teamtailor (+ Workday/Oracle as research).
3. **Verified-commercial adapters** — USAJOBS, Sweden JobTech, Norway NAV.
4. **Approval-gated adapters** — Adzuna, Careerjet (paid), CleanJobData (paid), Jooble, Job Market Finland.
5. **Provider-rights metadata** in the source registry (the seven-permission fields from the inventory).

**Dependencies:** schema proposal approved/applied (lifecycle/discovery); credentials/approvals for Tier-3 sources; legal review of ATS terms.

**Acceptance criteria (evidence-to-declare-completion):**
- Real on-going collection from **≥5 sources** with **measured** active-unique counts.
- Measured dedupe ratio and freshness/closure latency (replacing modeled assumptions).
- Provider-rights metadata recorded for every registered source.
- No source registered without a documented rights position.

**Effort:** medium-high. **Cost:** one-time ~$600–$6,100 (Conservative-scale) + legal/onboarding.

**Risks:** ATS terms may not permit commercial storage/display; board discoverability may be lower than modeled; approvals may be slow.

## Phase B — Initial Global Coverage

**Goal:** scale Tier-1 + Tier-2 to the **Conservative/Realistic boundary (~96k–0.56M active)**.

**Deliverables:** expand board registry; add regional adapters (Finland JMF post-approval, MyCareersFuture, Saramin/JobKorea post-review); implement freshness gating and source-reliability scoring.

**Dependencies:** Phase A board discovery; measured overlap data.

**Acceptance criteria:** measured active-unique ≥ target; freshness SLAs met per source class; stale/expired jobs not presented as current.

**Effort:** high. **Cost:** recurring ~$50–$10,000/month (scales with scenario).

**Risks:** rights ambiguity across regional boards; scraping-route legal risk.

## Phase C — Scale toward 1M

**Goal:** approach **1M active unique** — **only if corrected assumptions are validated**.

**Deliverables:** worker horizontal scaling; search engine (Typesense/Meilisearch or Postgres FTS); object storage; monitoring/backup/DR; multilingual search.

**Dependencies:** **measured** overlap/freshness supporting the yield; a board registry large enough to supply the required gross (~3.4M gross at central yield).

**Acceptance criteria:** measured active-unique ≥ 1M **or** a documented, evidence-backed decision that 1M is not reachable from accessible sources.

**Effort:** high. **Cost:** recurring ~$7,500–$44,000/month (Aggressive-scale).

**Risks:** 1M may not be reachable from accessible sources; AI and infra costs escalate.

## Phase D — Millions (5M/10M)

**Goal:** 5M/10M active unique. **Structurally blocked** from self-serve/partner sources alone.

**Required:** closed-platform partnerships (Indeed/LinkedIn/Seek/ZipRecruiter), employer direct data-sharing/cooperative models, or a fundamentally different supply model — a **business-development and legal** problem.

**Acceptance criteria:** signed partnership/data agreements that grant the required rights; **not** achievable by engineering alone.

**Risks:** no confirmed path; high legal/commercial dependency.

## Cross-cutting: evidence discipline

- **No synthetic benchmark is evidence of real listing availability.**
- **No provider listing count is a unique accessible active listing.**
- **No source is registered without a documented rights position.**
- **Modeled assumptions (overlap, freshness, board counts) must be replaced with measured data before scale spend is committed.**

## References
Inline citations resolve to `SOURCE-BIBLIOGRAPHY.md`; per-source detail in `SOURCE-ACQUISITION-INVENTORY.csv`.
