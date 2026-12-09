# Mission012 — Global Implementation Roadmap (Round-3 corrected)

**Research execution date:** 2026-12-06 (UTC). **READ-ONLY planning. No implementation has been started. Mission012 is NOT claimed complete or accepted.**

## 1. Guiding principle

Each phase is gated on **evidence**, not technical possibility. A source's volume is counted only after its **legal supply category** is established, **operational eligibility** is achieved, and any required approval/licence/agreement is secured. **Legal permission ≠ operational readiness.**

## 2. Phase A — Establish the legally cleared baseline

**Scope:** the three Category A sources — USAJOBS, Sweden JobTech, NAV.

**Actions:**
- **NAV:** register as a consumer; obtain written acceptance of terms; obtain a production private JWT token. Implement mandatory obligations: immediate removal of inactive ads, immediate update of changed ads, direct deep-link to employer application functions, personal-data compliance. **Confirm NAV's AI-processing scope before any AI enrichment** (AI enrichment ≠ model training).
- **USAJOBS:** register for an API key (open licence).
- **Sweden JobTech:** use the keyless JobSearch API (CC0).

**Acceptance criteria (evidence-discipline):**
- [ ] Operational eligibility **verified** for each source (registration/credentials obtained).
- [ ] Production verification **demonstrated** (a real, authenticated collection run — not synthetic).
- [ ] Legally cleared active-unique volume **measured** (not assumed).
- [ ] Empirical overlap and freshness-retention rates **measured** for Category A.
- [ ] NAV removal/update/deep-link obligations verified in code.
- [ ] NAV AI-processing scope confirmed (or enrichment deferred).
- [ ] No Category B/C source counted in the baseline.

## 3. Phase B — Secure conditional supply (Category B, licensed)

**Scope:** AVAILABLE-APPROVAL-REQUIRED sources (Adzuna, Jooble, Careerjet, JobKorea, Job Market Finland, CleanJobData).

**Actions:**
- Obtain written approvals/licences; confirm exact permitted scope (storage, display, republication, redistribution, AI).
- For Job Market Finland: secure written KEHA approval.
- For CleanJobData: confirm Enterprise scope for any redistribution/AI use.

**Acceptance criteria:**
- [ ] Written approval/licence on file for each activated source.
- [ ] Operational eligibility verified (credentials obtained).
- [ ] Re-model volume including only approved sources.
- [ ] Cost updated to include confirmed licence prices.

## 4. Phase C — Negotiated reach (Category B, restricted)

**Scope:** Indeed, LinkedIn, iCIMS, StepStone, SEEK, ZipRecruiter, Jobvite, etc.

**Actions:**
- Pursue partner/closed-platform agreements for read access.
- Treat these as **negotiated supply, never guaranteed**.

**Acceptance criteria:**
- [ ] Signed agreement before counting any volume.
- [ ] No volume claimed from sources without an agreement.

## 5. Phase D — Technical discovery (Category C)

**Scope:** ATS platforms and other rights-unclear sources.

**Actions:**
- Use for **technical discovery research** only (board-token discovery, schema mapping).
- Obtain **employer-specific permissions** before converting a source to cleared supply.

**Acceptance criteria:**
- [ ] Category C sources excluded from legally cleared volume until cleared.
- [ ] Per-employer permission recorded before activation.

## 6. Decision gates

- **Do not** describe a source as operationally activated without verified onboarding.
- **Do not** run NAV through AI enrichment without confirmed AI-processing scope.
- **Do not** claim 1M reachable without empirical validation and the required agreements.
- **Do not** count ATS volume as legally cleared without employer permission.
- **Do not** treat a public endpoint as a rights grant.
- **Do not** claim 5M/10M from invented board counts.

**Mission012 is NOT claimed complete or accepted.**
