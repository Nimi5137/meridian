# Mission012 Phase 2 Round 4 — Live Job-Supply Pilot Readiness: Executive Report

**Date:** 2026-12-06 (UTC). **Round 4 correction:** this report supersedes the Round-3 executive report with a corrected duplicate-rate naming claim (the code identifier `duplicate_rate` was not renamed). The Round-3 metrics audit and all prior corrections are preserved. No application code, tests, configuration, dependencies, or migrations were changed. **Mission012 is NOT complete or accepted.**

## 1. Headline conclusion

The Mission012 ingestion engine is largely **built and unit-tested**, but it is **not runnable in production against the three pilot sources**. Three gates block any live acquisition:

1. **Schema gate (hard blocker):** the job-lifecycle schema is **PROPOSED — NOT APPLIED**. Every Mission012 code path is written against the proposed schema and exercised only against fixtures/mocks/pg-mem.
2. **Adapter gate:** **none of the three pilot sources has an adapter.** Registered adapters are greenhouse/lever/lever_eu/ashby/smartrecruiters (+ workday `not_implemented`).
3. **Credential/approval gate:** USAJOBS (API key + terms) and NAV (registration + written terms + private JWT) require user action; **NAV AI enrichment remains conditional and is excluded** until scope is confirmed in writing.

**No live acquisition has occurred. No listing volume has been measured.** All metrics remain UNMEASURED.

## 2. Implementation audit — what is implemented

Written against the **proposed** schema; tested only with fixtures/mocks. Snapshots and line-level evidence in `source-bundle/SOURCE-INDEX.md`.

| Component | File(s) | Status |
|-----------|---------|--------|
| ATS connectors + bounds | `connectors.ts` | Implemented (5 ATS; 8 MiB/32 MiB/10k/200-page/30s/HTTPS) |
| Source adapters | `sources.ts` | Implemented (5 ATS + workday blocked); **no pilot adapter** |
| Source registry onboarding | `source-registry.ts` | Implemented (`validateSource`; `not_implemented` cannot be enabled) |
| Supabase record store | `store-supabase.ts` | Implemented (fail-closed, UUID FK, keyset pagination) |
| Ingestion worker | `worker.ts`, `scripts/ingestion-worker.ts` | Implemented (`runMission12Ingestion`, lease-fenced, opt-in; persists event instrumentation) |
| Pipeline | `pipeline.ts` | Implemented (normalize→dedupe→lifecycle→enrich→commit) |
| Dedupe / normalize | `dedupe.ts`, `normalize.ts` | Implemented (deterministic multi-signal) |
| Lifecycle | `lifecycle.ts` | Implemented (pure state machine) |
| Enrichment | `enrichment.ts` | Implemented (injected adapter, content-hash reuse) |
| Monitoring / observability | `monitoring.ts`, `observability.ts` | Partially implemented (see §4) |

## 3. Test evidence (carried forward from Round 2)

The Round-2 test run is carried forward unchanged; no new test run was performed this round (no code changed). It is clearly identified as the **2026-12-06 run**.

- **Command:** `npx vitest run tests/mission12-*.test.ts`
- **Result:** **Test Files 12 passed (12); Tests 198 passed (198); EXIT CODE 0; Duration 15.86s.**
- **Environment:** Node v22.22.3, npm 10.9.8, vitest 5.1.1, Linux x86_64, 2026-12-06.
- **100,000-record benchmark — actual output (2026-12-06 run):**
  `[mission12-benchmark] records=100000 stored=90000 merged=10000 durationMs=3561 throughput=28084 rec/s`
  - **Synthetic dataset only — not real job listings.** Throughput varies by environment/load.
  - Full verbatim log in `test-evidence/full-test-log.txt`; per-file counts in `test-evidence/test-summary.txt`.

## 4. Metrics implementation audit (corrected)

Inspected `observability.ts`, `worker.ts`, `store-supabase.ts`, `monitoring.ts`, and the proposed migration SQL against **actual code**. Two independent axes: **Implementation** (does the computation exist) and **Measurement** (has a value been produced from a live run — **none have**).

| # | Metric | Implementation | Measurement | Evidence |
|---|--------|----------------|-------------|----------|
| 1 | Raw listings retrieved | **PARTIALLY IMPLEMENTED** (instrumentation only) | **UNMEASURED** | `worker.ts:157–179` persists `p_fetched`; `migration:197,520–583` stores `listings_fetched`; but `SourceEvent` (`observability.ts:21–27`) drops it, `computeMetrics` counts events (`:143–155`), `jobMetrics` never reads events |
| 2 | Unique canonical listings | **PARTIALLY IMPLEMENTED** | **UNMEASURED** | `observability.ts:233,273–276`; no explicit canonical-unique metric |
| 3 | Duplicate rate (raw-to-unique) | **NOT IMPLEMENTED** | **UNMEASURED** | code property `duplicate_rate` (unchanged identifier) measures multi-source provenance share (`observability.ts:178,238`); not the raw-to-unique rate |
| 4 | Active listings | **IMPLEMENTED** | **UNMEASURED** | `observability.ts:177,280–296`; `store-supabase.ts:112` |
| 5 | Expired/removed listings | **IMPLEMENTED** | **UNMEASURED** | `observability.ts:66–74,177` |
| 6 | Median & p95 listing age | **NOT IMPLEMENTED** | **UNMEASURED** | only mean `avg_age_days` (`observability.ts:243`) |
| 7 | Update-detection latency | **NOT IMPLEMENTED** | **UNMEASURED** | no such metric; `avg_time_since_verification_days` is different |
| 8 | Missing descriptions | **NOT IMPLEMENTED** | **UNMEASURED** | field exists; no metric |
| 9 | Country & language coverage | **PARTIALLY IMPLEMENTED** | **UNMEASURED** | country `byCountry` yes; language no |
| 10 | Cost per 1,000 active unique | **NOT IMPLEMENTED** | **UNMEASURED** | no cost data/metric |

**Corrected counts: 2 IMPLEMENTED, 3 PARTIALLY IMPLEMENTED, 5 NOT IMPLEMENTED. All 10 UNMEASURED.**

### Corrections applied this round
- **Raw listings retrieved:** reclassified from IMPLEMENTED → **PARTIALLY IMPLEMENTED**. The worker persists `listings_fetched` (instrumentation), but no metric consumes it: `SourceEvent` omits the value, `computeMetrics` counts events, and `jobMetrics` does not query the event table.
- **Duplicate rate:** the requested raw-to-unique rate is **NOT IMPLEMENTED**. The current code property is still named **`duplicate_rate`** (the identifier has **not** been renamed); its formula measures **multi-source provenance share** (records with >1 source representation / records) — a different quantity, IMPLEMENTED as such. `multi_source_provenance_share` is the semantic label, not a code identifier.
- **Measured vs. estimated:** all ten metrics are **UNMEASURED**; the contradictory "[measured] — to be produced by the pilot run" label is removed.

## 5. Three pilot sources (all Category A / verified commercial access)

| Source | Legal basis | AI | Credentials | Adapter | Ops status |
|---|---|---|---|---|---|
| Sweden JobTech (Platsbanken) | CC0 1.0 | Cleared | API key/keyless | **None** (JSON-feed candidate) | Not verified |
| USAJOBS (OPM) | Open licence (44 U.S.C.) | Cleared | API key + terms | **None** (new authenticated adapter) | Not verified |
| Norway NAV (Arbeidsplassen) | Contractual terms (NOT MIT) | **Conditional** | Registration + written terms + private JWT | **None** (new authenticated adapter) | Not verified |

**NAV binding restriction:** may acquire/store/display but **must not be AI-enriched** until AI-processing scope is confirmed in writing; third-party sublicense **Unclear**.

## 6. Plan summary

Implementation sequence (Phases 0–5) is in `IMPLEMENTATION-SEQUENCE.md`: local adapter development + tests → schema governance gate → local integration → live smoke tests → measured pilot run. Acceptance criteria and credential/approval checklist are in their respective files.

## 7. Change-control confirmations (this round)

- **No application code, tests, configuration, dependencies, or migrations modified.** `find src tests scripts supabase -newermt "2026-12-06 20:10:00"` returns empty; `supabase/migrations/` remains 40 files.
- **Source snapshots unchanged:** every file in `source-bundle/` is byte-identical to Round 2 (verified with `cmp`; see `source-bundle/SHA256-MANIFEST.txt`). Hashes are not regenerated or misrepresented.
- **`package.json` unchanged** — SHA-256 `435d90feb1cf86c96d6c752bc60d4ce293b0fa1a28093069bd0140344a0acaed`.
- **`package-lock.json` unchanged** — SHA-256 `5f3b30ec1d7e61f0d97b2b9a4afc32563f9d449f7fac7e0267750e4202ff073e`.
- **No hosted services accessed or changed.**
- **`node_modules`** was created during the prior Phase-2 session via `npm install` — an environment-only, untracked action.
- **`README.md`** has a pre-existing working-tree modification vs `HEAD` (mtime 19:42, session start); documentation only, not modified this round.

## 8. Boundaries (unchanged)

- No migration applied or pushed; proposed schema remains documentation-only.
- No hosted Supabase modified; no production credentials/config changed.
- No paid subscription started (all three pilots free).
- No deploy/publish; no real crawl; no real job applications.
- No Category B/C source added.
- No adapters or other application code implemented.
- No claim of measured listing volume; estimates remain tagged as estimates.

## 9. Status

**Mission012 is NOT complete or accepted.** This is a corrected readiness and planning deliverable. Live acquisition remains blocked on the schema gate, the adapter gate, and the credential/approval gate.
