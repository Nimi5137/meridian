# Meridian Mission015 — Round13 Closure and Unresolved-Gates Report

**UTC timestamp:** 2026-12-07T23:55:00Z
**Branch:** `arena/260b01b3-meridian` (commit `99017ee9ac2119e3680400809bf65040892c68ff`)
**Scope:** Read-only closure report. No source-code changes, no migration changes, no deployment actions.
**Status:** **Mission015 remains NOT ACCEPTED.**

---

## Status Matrix

| Gate | Status |
|---|---|
| 1. Revocation trust (architecture) | PARTIALLY VERIFIED |
| 1. Revocation trust (durable source) | UNRESOLVED |
| 2. Cohort completeness (terminal accounting) | PARTIALLY VERIFIED |
| 2. Cohort completeness (durable persistence) | UNPROVEN |
| 3. Migration provenance (40-file current) | VERIFIED |
| 3. Migration provenance (50-file historical) | UNRESOLVED |
| 3. Migration provenance (disputed digest) | UNRESOLVED |
| 4. Regression provenance (12-file/377-test) | VERIFIED |
| 4. Regression provenance (14-file/396-test) | UNPROVEN |
| 4. Regression provenance (49 historical failures) | UNRESOLVED |
| 5. Evidence integrity (local ZIP SHA-256) | VERIFIED |
| 5. Evidence integrity (remote byte-level SHA-256) | UNPROVEN |
| 5. Evidence integrity (manifest) | VERIFIED |

**Mission015 remains NOT ACCEPTED.** No gate has achieved full VERIFIED status across all sub-items.

---

## 1. Revocation

### 1a. Does `revocation-bootstrap.ts` export runtime installation functions?

**YES.** `src/lib/jobs/mission15/revocation-bootstrap.ts` exports three functions:

| Export | Line | Purpose |
|---|---|---|
| `_getAuthoritativeRevocationRepo()` | 61 | Read-only getter for the module-level repository state |
| `installAuthoritativeRevocation(repo)` | 81 | **Runtime installation function** — for application entry point |
| `installAuthoritativeRevocationForTest(repo)` | 99 | **Test-composition installation function** — for tests |

Both `installAuthoritativeRevocation` and `installAuthoritativeRevocationForTest` are runtime installation functions. They set the module-level `_authoritativeRevocationRepo` binding.

### 1b. Can any production runtime module import those functions?

**In practice, no.** The only production module importing from `revocation-bootstrap.ts` is `revocation-composition.ts` (line 24), which imports ONLY `_getAuthoritativeRevocationRepo` (the getter). No feature module in `src/` imports `installAuthoritativeRevocation` or `installAuthoritativeRevocationForTest`.

**However, this is an architectural convention, not a runtime enforcement.** The bootstrap module lives in `src/lib/jobs/mission15/` and is importable by any module that knows its path. The trust boundary relies on the fact that no feature module currently imports the installation functions — not on a mechanism that prevents it. A future code change adding `import { installAuthoritativeRevocation } from './revocation-bootstrap'` to any feature module would break the boundary.

**Status: PARTIALLY VERIFIED.** The current import graph is correct, but the boundary is not structurally enforced.

### 1c. Does a durable authoritative repository exist?

**NO.** The only implementation of `RevocationRepository` in `src/` is `NoopRevocationRepository` (`src/lib/jobs/mission15/guardrails.ts`, line 751). Its `loadRevocationState()` method always throws:

```
'No durable revocation repository configured. Operations requiring ' +
'revocation verification are blocked until an authorized durable ' +
'implementation exists.'
```

No Supabase-backed, database-backed, or any other durable implementation exists. The `revocation-bootstrap.ts` module header explicitly states it is the designated wiring point, but no durable source has been constructed.

**Status: UNRESOLVED.**

### 1d. Which operations are blocked when the repository is absent?

When no repository is configured (the `_authoritativeRevocationRepo` binding is `null`), the following operations fail closed:

| Operation | Source file | Function | Blocking behavior |
|---|---|---|---|
| Load trusted revocation snapshot | `src/lib/jobs/mission15/guardrails.ts` | `loadTrustedRevocation()` (line 968) | Throws `'No authoritative revocation repository configured...'` |
| Ingestion run | `src/lib/jobs/mission15/ingestion-orchestrator.ts` | `IngestionOrchestrator.run()` (line 248) | Catches the throw, returns `BLOCKED_REVOCATION` with `blocked: true` |
| Search readiness | `src/lib/jobs/mission15/search-readiness.ts` | References `loadTrustedRevocation()` | Would throw (same path) |
| Permission enforcement | `src/lib/jobs/mission15/guardrails.ts` | `PermissionEnforcer` constructor (line 1043) | Requires a `TrustedRevocationSnapshot`; cannot be constructed without `loadTrustedRevocation()` |

All operations requiring revocation verification are blocked. The `NoopRevocationRepository` is NOT a fallback — it throws, so it cannot be used to bypass the block.

### 1e. Conclusion

The trust boundary architecture is partially correct (feature modules do not currently import the installation functions), but the boundary is not structurally enforced and no durable authoritative repository exists. Revocation trust is **PARTIALLY VERIFIED** for architecture and **UNRESOLVED** for durable source.

---

## 2. Cohort Completeness

### 2a. Adapter pagination

**Source file:** `src/lib/jobs/mission15/adapter-contract.ts`

The `FetchPage` interface (line 202) defines:
- `records: RawFetchedRecord[]` — records in the page
- `nextCursor: Cursor` — cursor for next page; `null` if exhausted
- `total: number | null` — total records reported by provider
- `skipped: number` — records skipped by provider
- `partial: boolean` — whether the fetch was partial (provider could not complete)
- `partialReason: string | null` — reason for partiality

The `Cursor` interface (line 133) defines:
- `value: string | null` — opaque cursor token
- `exhausted: boolean` — whether the cursor has been exhausted (no more pages)

**Explicit end-of-pagination signal:** YES. The adapter contract provides `nextCursor.exhausted` and `page.partial` as explicit end-of-pagination signals. A `completed` flag alone is NOT the signal — the contract requires `nextCursor.exhausted === true` or `nextCursor === null` for a clean end.

### 2b. Record normalization

**Source file:** `src/lib/jobs/mission15/ingestion-orchestrator.ts`

In `IngestionOrchestrator.run()` (line 179+), each page's records are fed through the ingestion boundary:
```
const boundaryResult = await boundary.processBatch(page.records);
```
The boundary (`ingestion-boundary.ts`) handles normalization: validation, deduplication, lifecycle classification. The `OrchestratorCounts` interface (line 67) extends `BoundaryCounts` and tracks all terminal outcomes: `fetched`, `validated`, `accepted`, `merged`, `skipped`, `rejected`, `unchanged`, `removed`, `expired`, `reinstated`, `invalid`, `pagesFetched`, `fetchErrors`, `retries`, `recordsFetched`, `completed`.

### 2c. Terminal accounting

**Source file:** `src/lib/jobs/mission15/source-metrics.ts`

The `computePopulationAccounting()` function (internal, called from `deriveInternalCohortCoverage()`) checks these exact invariants:

| Invariant | Equation | Meaning |
|---|---|---|
| INV-1 | `fetched === normalized + rejected` | Every fetched record is normalized or rejected |
| INV-3 | `normalized === persisted + skipped + unchanged + removed + expired + reinstated` | Every normalized record has exactly one terminal outcome |
| INV-4 | `fetched === persisted + rejected + skipped + unchanged + removed + expired + reinstated` | All terminal outcomes sum to fetched |
| INV-5 | `fetched >= normalized >= persisted` | Monotonic decrease |
| INV-6 | `quarantined <= rejected` | Quarantine is subset of rejection |
| END-OF-PAGINATION | `completed === true` AND `fetchErrors === 0` | Explicit pagination completion |
| MISSING-FINAL-PAGE-SIGNAL | `fetched > 0` AND `pagesFetched === 0` | No explicit end-of-pagination signal |

**Status: PARTIALLY VERIFIED.** The accounting model is implemented and tested. Every fetched record is required to reach exactly one terminal category. If any invariant is violated, completeness is `incomplete` and `totalUniqueRecords` is `null`.

### 2d. Persistence acknowledgement

**Source file:** `src/lib/jobs/mission15/persistence-boundary.ts`

The `JobRepository` interface (line 95) defines `saveJob()`, `saveCheckpoint()`, `getCheckpoint()`, etc. However:

**Production persistence is BLOCKED.** The module header explicitly states:

> "Therefore: **production persistence is BLOCKED pending DB governance.**"

The only implementation is `InMemoryJobRepository` (line 150), which is:

> "**NOT a production store.** Production persistence requires a governed migration and a Supabase-backed implementation of `JobRepository`."

The existing 40-migration schema does not provide the required `lifecycle_status` column, `provenance` table, `checkpoints` table, or `dead_letter` table. The proposed Mission012 migration (`docs/mission12/proposed-migrations/20261122000000_job_lifecycle_and_discovery.sql`) is NOT APPLIED.

**The `accepted` count in the orchestrator is incremented after the repository confirms the write — but the only repository that confirms writes is `InMemoryJobRepository`, which is a test double.** There is no durable persistence acknowledgement in production.

**Status: UNPROVEN.** In-memory acceptance is not durable persistence acknowledgement. Durable completion cannot be demonstrated.

### 2e. Checkpoint advancement

**Source file:** `src/lib/jobs/mission15/ingestion-orchestrator.ts`

In `IngestionOrchestrator.run()`:
- Line 152: `getCheckpoint()` loads the last checkpoint
- Line 209: If `page.partial === true`, the checkpoint is NOT advanced
- Line 223+: For a successful page, the cursor is advanced and `saveCheckpoint()` is called AFTER records are processed and persisted

The checkpoint advancement logic is correct in principle — it only advances after page processing. **However, since production persistence is blocked (2d), checkpoint persistence via `saveCheckpoint()` also cannot be durable in production.**

### 2f. Conclusion

The cohort completeness pipeline is partially implemented: adapter pagination signals, terminal accounting, and checkpoint advancement logic are all present and correct in the code. **However, durable persistence is blocked** — the only `JobRepository` implementation is a test double. Completeness claims that depend on durable persistence are **UNPROVEN**.

---

## 3. Migration Provenance

### 3a. Current 40-file digest

**VERIFIED.** The current `supabase/migrations/` directory contains exactly 40 `.sql` files. The raw-concatenation digest (sorted filename order, raw bytes concatenated, SHA-256) is:

```
f7395af079433743f9016866901eb1889d78e5c635c3ceded4c8a6516f8d6b1d
```

Verified by three independent implementations (shell `find|sort|xargs cat|sha256sum`, shell `for` loop, Python `hashlib`). All three agree.

### 3b. Pre-Mission007 40-file comparison

**VERIFIED.** All 40 files in the current `supabase/migrations/` directory have SHA-256 hashes identical to their counterparts in `checkpoints/pre-mission007-integration/project/supabase/migrations/`. The hash-only comparison shows zero mismatches:

```
diff <(sha256sum supabase/migrations/*.sql | awk '{print $1}' | sort) \
     <(sha256sum checkpoints/pre-mission007-integration/project/supabase/migrations/*.sql | awk '{print $1}' | sort)
# Result: no differences
```

No migration file was created, modified, deleted, renamed, or moved.

### 3c. Historical 50-file baseline claim

**UNRESOLVED.** The mission06 independent acceptance evidence (`checkpoints/mission06-independent-acceptance-evidence/11-migration-and-git-provenance/README.md`) records:

| Record | Files | Digest | Source |
|---|---|---|---|
| Current on-disk workspace | 40 | `f7395af0…` | Live observation |
| Historical approved baseline | 50 | `666b7a52aabc62a4aafab3d5c52b90acb42190a356387d28177777c01c8d75d5` | Prior handoff note; **no supporting repo artifact** |

The "50 / `666b7a52…`" figure appears **only** in `checkpoints/campaign-pre/STATE_REPORT.md` (a self-referential note). No migration file, checkpoint manifest, git object, or other repo artifact references 50 files. No checkpoint directory contains more than 40 migration files. The 10 "absent" files cannot be enumerated from available evidence.

**The 50-file baseline is NOT recovered and NOT resolved.** It remains a governance discrepancy.

### 3d. Disputed historical digest

**UNRESOLVED.** The current verified digest ends in `...8d6b1d`. Round 10 reported the digest ending in `...8d1b1d` (with a `1` instead of `6` at the final differing position). No original historical source (checkpoint, git object, or archive) has been found that independently confirms `...8d1b1d`. This **cannot be called a transcription error** without original historical proof. The current value `...8d6b1d` is verified against actual bytes by three implementations, but the Round 10 `...8d1b1d` figure remains a disputed discrepancy.

### 3e. Conclusion

The 40-file inventory and current digest are **VERIFIED**. The pre-Mission007 comparison is **VERIFIED**. The 50-file baseline is **UNRESOLVED** (unrecoverable). The disputed digest is **UNRESOLVED** (no original historical proof).

---

## 4. Regression Provenance

### 4a. 12-file/377-test suite

**VERIFIED.** The 12 original Mission006/007 test files pass 377/377 tests:

| # | File | Result |
|---|---|---|
| 1 | `tests/match.test.ts` | PASS |
| 2 | `tests/mission06-adversarial-suite.test.ts` | PASS |
| 3 | `tests/mission06-bare-skill-conflicts.test.ts` | PASS |
| 4 | `tests/mission06-canonical-contradiction.test.ts` | PASS |
| 5 | `tests/mission06-context-separation.test.ts` | PASS |
| 6 | `tests/mission06-evidence-guard.test.ts` | PASS |
| 7 | `tests/mission06-negation-contractions.test.ts` | PASS |
| 8 | `tests/mission06-requirement-extraction.test.ts` | PASS |
| 9 | `tests/mission06-round3-skill-and-negation-scope.test.ts` | PASS |
| 10 | `tests/mission06-round4-skill-level-attitude-compound.test.ts` | PASS |
| 11 | `tests/mission06-round5-years-predicate-context.test.ts` | PASS |
| 12 | `tests/mission07-integration.test.ts` | PASS |

**Total: 12 files, 377 tests, 377 PASS, 0 FAIL.**

### 4b. 14-file/396-test record

**UNPROVEN.** The "14-file/396-test" figure is referenced in Round 10's `VALIDATION.md` (line 125: "11 original mission006/007 files + `match.test.ts` + 2 recovered files = **14 files**"). However:

1. The **396-test count** does NOT appear in any checkpoint, log, or manifest as a verified test count. The number "396" appears in checkpoint files only as incidental substrings in SHA-256 hashes and line numbers — never as a test count.
2. The actual test counts are: 12 original files = 377 tests; 2 recovered files = 304 tests (255 PASS + 49 FAIL). Total 14 files = 681 tests, not 396.
3. The 14-file count itself is a composition of 12 original + 2 recovered, not a single accepted baseline of 14 files with 396 tests.

**The original 14-file/396-test baseline is unavailable.** Parity with that specific record is **UNPROVEN**. The 12-file/377-test suite is the only verifiable accepted baseline. It is NOT relabeled as the historical 14-file/396-test baseline.

### 4c. 49 recovered historical test failures

**UNRESOLVED.** The 2 recovered historical files (`mission06r-match-guard-adversarial.test.ts`, `mission06z-extended-adversarial.test.ts`) contain 304 tests: 255 PASS, 49 FAIL.

The 49 failures represent a mismatch between the historical test expectations (OLD `match.ts` behavior) and the current `match.ts` behavior. The Round 12 analysis documented each failure and claimed they were "INTENTIONAL and SUPPORTED" by documented `match.ts` evolution. However:

1. **The accepted Mission006 acceptance matrix** (`checkpoints/mission06-independent-acceptance-evidence/06-semantic-decisions/mission06-acceptance-matrix.md`) contains 110 rows of exact rules. Some failing tests (e.g., M07: "I have AWS experience and do not have AWS experience" → UNV) ARE justified by exact accepted rules. The current `match.ts` correctly returns UNVERIFIED for same-claim conflicts, matching the accepted matrix.

2. **However, not every failure can be traced to an exact accepted rule.** The 49 failures span 49 specific test scenarios (WB20, WB22, XB30, XB31, ZB16, ZB27, ZAA2, ZAB2, ZAB8, ZAB13, ZAB16, ZAB22, ZAB37, ZAB38, ZBB1, ZBB2, ZBB3, ZBB7, ZBB10, ZBB15, ZBB16, ZBB22, ZBB24, ZBB26, ZBB27, ZBB29, ZC-E02, ZC-E06, ZC-E07, ZC-E08, ZC-E09, ZC-E10, ZC-E11, ZC-F01, ZC-F03, ZC-F04, ZC-F05, ZC-G01, ZC-G02, ZC-H01, ZC-H02, ZC-H04, ZC-H07, ZC-H08, ZC-H09, ZC-J01, ZC-J02, ZC-L02). Many of these scenarios (especially the ZC-* series) involve specific phrasing patterns (parenthetical negation, complement negation, cross-field conflicts, coordinated rescue, alias equivalence) that may not have exact row-level matches in the 110-row acceptance matrix.

3. **The acceptance matrix is the authoritative accepted rule set.** If a failing test's scenario is not covered by an exact row in the matrix, the failure cannot be justified by an accepted rule. The Round 12 claim that all 49 are "INTENTIONAL and SUPPORTED" relies on general semantic evolution narratives, not exact row-level rule matches.

**The 49 failures remain VISIBLE and UNRESOLVED.** They cannot be closed unless every failure is traced to an exact accepted rule in the Mission006 acceptance matrix.

### 4d. Conclusion

The 12-file/377-test suite is **VERIFIED**. The 14-file/396-test record is **UNPROVEN** (unrecoverable). The 49 historical failures are **UNRESOLVED** (not all justified by exact accepted rules).

---

## 5. Evidence Integrity

### 5a. Actual uploaded filenames and sizes

The Round12 Dropbox package at `/Meridian/Backups/Mission015-Review-Round12/` contains 8 files:

| # | Filename | Size (bytes) |
|---|---|---|
| 1 | `mission15-review-round12-evidence.zip` | 122,361 |
| 2 | `ROUND12-HANDOFF.md` | 8,060 |
| 3 | `VALIDATION.md` | 4,180 |
| 4 | `migration-digest-analysis.md` | 10,249 |
| 5 | `regression-parity-analysis.md` | 14,981 |
| 6 | `dependency-import-graph.md` | 4,943 |
| 7 | `migration-file-hashes.txt` | 5,163 |
| 8 | `EVIDENCE-MANIFEST.txt` | 7,565 |

### 5b. Reported local ZIP SHA-256

**VERIFIED.** The local ZIP at `checkpoints/mission15-review-round12-evidence.zip`:
- Byte size: 122,361 bytes
- SHA-256 (implementation 1, `sha256sum`): `ff4448350e2610184a804ad144bf3a21f834fe181cdd5e9587c4a2ea37a53eae`
- SHA-256 (implementation 2, Python `hashlib`): `ff4448350e2610184a804ad144bf3a21f834fe181cdd5e9587c4a2ea37a53eae`

Both implementations agree. The handoff (`ROUND12-HANDOFF.md`) and validation (`VALIDATION.md`) both record this hash. The local ZIP size (122,361 bytes) matches the Dropbox uploaded size (122,361 bytes).

### 5c. Remote byte-level SHA-256 verification

**UNPROVEN.** The Dropbox `list_folder` response reports a `content_hash` for each uploaded file. For the ZIP:

```
content_hash: 86768570ed62b209215e0cf201939d7e4eeb05f8f6b09f984d1bc0741fb6999b
```

**This is NOT a SHA-256 hash.** Dropbox's `content_hash` is an internal hash (Dropbox uses a different hash algorithm, likely a variant of SHA-256 with different encoding or a different algorithm entirely). It is NOT comparable to the local SHA-256 `ff4448350e2610184a804ad144bf3a21f834fe181cdd5e9587c4a2ea37a53eae`.

**Remote byte-level SHA-256 was NOT verified.** Only the uploaded file size (122,361 bytes) was checked against the local file size. The Dropbox API does not provide a way to download and hash the file remotely within the connector tools available. The Dropbox `content_hash` cannot be used as a SHA-256 substitute.

**Limitation:** Remote byte-level SHA-256 verification is not possible with the available Dropbox connector tools. Only filename and file size were verified.

### 5d. Manifest entry count and file presence

**VERIFIED.** The `EVIDENCE-MANIFEST.txt` contains **60 entries** (all files in `checkpoints/mission15-review-round12/` except the manifest itself). Every entry was verified against actual bytes:
- All 60 referenced files exist on disk.
- All 60 SHA-256 hashes match the actual file bytes.
- All 60 byte sizes match the actual file sizes.

### 5e. Discrepancies between handoff, validation, manifest, and ZIP

| Item | Handoff | Validation | Manifest | ZIP | Discrepancy? |
|---|---|---|---|---|---|
| ZIP SHA-256 | `ff444835…` | `ff444835…` | (not in manifest) | `ff444835…` (local) | No — all agree |
| ZIP size | 122,361 | 122,361 | (not in manifest) | 122,361 (local & Dropbox) | No — all agree |
| Manifest entries | 60 (implied) | 60 (implied) | 60 | — | No |
| Migration count | 40 | 40 | 40 entries | 40 files | No |
| Migration digest | `f7395af0…8d6b1d` | `f7395af0…8d6b1d` | (in hashes) | (in sources) | No |

**Structural note:** The ZIP excludes `ROUND12-HANDOFF.md`, `VALIDATION.md`, and `EVIDENCE-MANIFEST.txt` to avoid a circular hash dependency (the handoff and validation record the ZIP hash, so including them in the ZIP would change the hash they reference). These three files are uploaded separately to Dropbox. The ZIP contains 59 file entries (the evidence logs, migration sources, source snapshots, and analysis documents). This is a known structural design, not an error.

**No discrepancies found** between handoff, validation, manifest, and ZIP. All values agree.

### 5f. Conclusion

Local ZIP SHA-256 is **VERIFIED** (two implementations agree). The manifest is **VERIFIED** (60 entries, all hashes and sizes match). Remote byte-level SHA-256 is **UNPROVEN** (Dropbox `content_hash` is not SHA-256; only file size was checked).

---

## Summary of Unresolved Gates

| Gate | Status | Reason |
|---|---|---|
| Revocation durable source | UNRESOLVED | No durable `RevocationRepository` implementation exists; only `NoopRevocationRepository` which throws |
| Revocation boundary enforcement | PARTIALLY VERIFIED | Import graph is correct but not structurally enforced |
| Cohort durable persistence | UNPROVEN | Production persistence is BLOCKED; only `InMemoryJobRepository` (test double) exists |
| 50-file migration baseline | UNRESOLVED | No evidence of 50 files in any checkpoint, archive, or git object |
| Disputed migration digest | UNRESOLVED | No original historical proof for `...8d1b1d`; current `...8d6b1d` is verified but the dispute remains |
| 14-file/396-test baseline | UNPROVEN | The 396-test count is unrecoverable; only 12-file/377-test is verifiable |
| 49 historical test failures | UNRESOLVED | Not all failures traced to exact accepted rules in the Mission006 acceptance matrix |
| Remote byte-level SHA-256 | UNPROVEN | Dropbox `content_hash` is not SHA-256; only file size verified |

## Final Statement

**Mission015 remains NOT ACCEPTED.**

The following gates remain open:
- Revocation trust: no durable authoritative repository exists; operations are fail-closed but the trust boundary is not structurally enforced.
- Cohort completeness: durable persistence is blocked; completeness claims depending on durable persistence are unproven.
- Migration provenance: the 50-file baseline is unrecoverable and the disputed digest remains unresolved.
- Regression provenance: the 14-file/396-test baseline is unrecoverable; 49 historical failures remain unresolved.
- Evidence integrity: remote byte-level SHA-256 verification is not possible with available tools.

**Mission016 is NOT recommended as an automatic next step.** The unresolved gates above require resolution before proceeding.

---

*This report is read-only. No source-code changes, no migration changes, no deployment actions were performed. All checkpoints and untracked files are preserved.*
