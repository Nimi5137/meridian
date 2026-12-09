# Mission012 Phase 2 Round 4 — Correction-Round Validation Log

**Date:** 2026-12-06 (UTC). Documentation and evidence correction only. No application code, tests, configuration, dependencies, or migrations were modified. This round corrects the Round-3 duplicate-rate naming claim.

## 0. Round 4 — Duplicate-rate naming correction (documentation only)

**Issue:** Round 3 stated the `duplicate_rate` field was "renamed" to `multi_source_provenance_share`. No application code was changed in Round 3, so this was incorrect.

**Verification against actual source:** the unchanged snapshot `src/lib/jobs/observability.ts` still declares `duplicate_rate: number` and returns `duplicate_rate: records.length === 0 ? 0 : ...`. The identifier has **not** been renamed.

**Corrected wording across all Round-4 documents** now distinguishes three things:
- **Actual code identifier:** `duplicate_rate` (unchanged).
- **Semantic meaning of its calculation:** multi-source provenance share — the proportion of canonical records with `provenance.length > 1`.
- **Requested product metric:** raw-to-unique duplicate rate, `(raw listings − unique canonical listings) / raw listings` — remains **NOT IMPLEMENTED**.

**Documents updated:** `EXECUTIVE-REPORT.md`, `PILOT-METRICS-METHODOLOGY.md`, `source-bundle/SOURCE-INDEX.md`, `CORRECTION-VALIDATION-LOG.md`, `EVIDENCE-MANIFEST.md`.

**Status of prior corrections:** unchanged (Metric 1 PARTIALLY/UNMEASURED; Metric 2 PARTIALLY/UNMEASURED; Metric 3 NOT IMPLEMENTED/UNMEASURED; Metrics 4–5 IMPLEMENTED/UNMEASURED; Metrics 6,7,8,10 NOT IMPLEMENTED/UNMEASURED; Metric 9 PARTIALLY/UNMEASURED; totals 2/3/5, all UNMEASURED).

## 1. Three corrections — verification of each against actual code

### Correction 1 — Raw listings retrieved (was IMPLEMENTED → PARTIALLY IMPLEMENTED)

| Check | Finding |
|-------|---------|
| `SourceEvent` interface carries `listings_fetched`? | **No.** `observability.ts:21–27` has only `source_id`, `board`, `type`, `at`. |
| `computeMetrics` sums persisted listing counts? | **No.** `observability.ts:143–155` increments `discovered`/`fetched` by **1 per event**. |
| `jobMetrics` queries the event table? | **No.** `observability.ts:259–312` queries `jobs` and `ingestion_tasks` only; `source_ingestion_events` is never read. |
| Instrumentation exists? | **Yes.** `worker.ts:157–179` persists `p_fetched` via `record_source_ingestion_event`; `migration:197,520–583` stores `listings_fetched` + `discovered_total` rollup. |
| **Conclusion** | Persisted **instrumentation** exists but **no metric computes raw listing volume**. Reclassified **PARTIALLY IMPLEMENTED / UNMEASURED**. |

### Correction 2 — Duplicate rate (requested raw-to-unique)

| Check | Finding |
|-------|---------|
| Current formula | `records with provenance.length > 1 / records.length` (`observability.ts:178`, `:238`). |
| What it measures | Share of **canonical records with multiple source representations** — a **multi-source provenance share**, not `(raw − unique) / raw`. |
| Raw listing counts available? | **No.** No metric computes raw listings (see Correction 1), so the raw-to-unique rate cannot be computed. |
| **Conclusion** | Code property still named **`duplicate_rate`** (identifier **not** renamed); its formula measures multi-source provenance share (IMPLEMENTED, different quantity). Requested raw-to-unique duplicate rate → **NOT IMPLEMENTED / UNMEASURED**. |

### Correction 3 — Measured-vs-estimated labelling

| Check | Finding |
|-------|---------|
| Contradictory statement removed? | **Yes.** "[measured] — to be produced by the pilot run" removed from `PILOT-METRICS-METHODOLOGY.md`. |
| All ten metrics UNMEASURED? | **Yes.** No live source run has occurred. |
| Implemented metrics labelled IMPLEMENTED/UNMEASURED? | **Yes.** |
| Metrics that cannot be computed labelled NOT IMPLEMENTED/UNMEASURED? | **Yes.** |
| Partial metrics state computable vs missing? | **Yes.** |

## 2. Recalculated metrics summary (all ten)

| # | Metric | Implementation | Measurement |
|---|--------|----------------|-------------|
| 1 | Raw listings retrieved | PARTIALLY IMPLEMENTED (instrumentation only) | UNMEASURED |
| 2 | Unique canonical listings | PARTIALLY IMPLEMENTED | UNMEASURED |
| 3 | Duplicate rate (raw-to-unique) | NOT IMPLEMENTED | UNMEASURED |
| 4 | Active listings | IMPLEMENTED | UNMEASURED |
| 5 | Expired/removed listings | IMPLEMENTED | UNMEASURED |
| 6 | Median & p95 listing age | NOT IMPLEMENTED | UNMEASURED |
| 7 | Update-detection latency | NOT IMPLEMENTED | UNMEASURED |
| 8 | Missing descriptions | NOT IMPLEMENTED | UNMEASURED |
| 9 | Country & language coverage | PARTIALLY IMPLEMENTED | UNMEASURED |
| 10 | Cost per 1,000 active unique | NOT IMPLEMENTED | UNMEASURED |

**Corrected totals: 2 IMPLEMENTED · 3 PARTIALLY IMPLEMENTED · 5 NOT IMPLEMENTED · 10 UNMEASURED.**
(Round 2 reported 4/2/4; corrected to 2/3/5.)

## 3. Source bundle integrity (unchanged from Round 2)

- Every source snapshot in `source-bundle/` is **byte-identical** to Round 2 (`cmp`, fail=0).
- `source-bundle/SHA256-MANIFEST.txt` validates: **29 entries, all OK**.
- No source hash was regenerated or misrepresented.

## 4. Test evidence (carried forward, not re-run)

- The Round-2 test run (2026-12-06) is carried forward **unchanged**. No new test run was performed (no code changed).
- `test-evidence/full-test-log.txt` and `test-evidence/test-summary.txt` are byte-identical to Round 2.
- Benchmark output (2026-12-06 run): `records=100000 stored=90000 merged=10000 durationMs=3561 throughput=28084 rec/s` (synthetic only).

## 5. Change-control verification

- **No tracked application source/tests/config/migration modified this round:** `find src tests scripts supabase -newermt "2026-12-06 20:10:00"` returns **empty**; `supabase/migrations/` remains **40** files.
- **`package.json` unchanged:** `435d90feb1cf86c96d6c752bc60d4ce293b0fa1a28093069bd0140344a0acaed`.
- **`package-lock.json` unchanged:** `5f3b30ec1d7e61f0d97b2b9a4afc32563f9d449f7fac7e0267750e4202ff073e`.
- **No hosted services accessed or changed.**
- **Round-4 write location:** all files newly written in Round 4 are under `checkpoints/mission12/phase2-round4/` (documentation/evidence only).
- **Carried forward vs newly written (Round 4):** the `source-bundle/` source snapshots and `test-evidence/` files were **carried forward unchanged** from Round 2 (byte-identical); the documents corrected in Round 4 (`EXECUTIVE-REPORT.md`, `PILOT-METRICS-METHODOLOGY.md`, `source-bundle/SOURCE-INDEX.md`, `EVIDENCE-MANIFEST.md`, this log) were **newly written/updated** in Round 4.

## 6. Package integrity

- Bundle manifest (`source-bundle/SHA256-MANIFEST.txt`): 29 entries, all OK.
- Package manifest (`FILE-MANIFEST.sha256`): validates all deliverables.
- ZIP archive: `unzip -t` clean (see delivery report).

## 7. Status

**Mission012 is NOT complete or accepted.** This round is only a correction of the readiness audit. No live acquisition, no measured listing volume.
