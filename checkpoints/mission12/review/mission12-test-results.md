# Mission012 — Test Results (Independent Review Package)

**Generated:** 2026-12-06T07:40Z
**Branch:** `arena/260b01b3-meridian` @ `99017ee9ac2119e3680400809bf65040892c68ff`
**Working directory for every command:** `/home/user/meridian`
**Node:** v22.22.3

Every exit code below is the **actual command's exit code**, captured directly
(not the last piped command). Raw logs: `checkpoints/mission12/review/logs/`.

## Validation evidence

| # | Command | Timestamp (UTC) | Exit code | Result |
|---|---|---|---|---|
| 1 | `./node_modules/.bin/tsc --noEmit` | 2026-12-06T07:39:20Z | **0** | clean (no errors) |
| 2 | `./node_modules/.bin/eslint .` | 2026-12-06T07:39:30Z | **0** | clean (no errors) |
| 3 | `./node_modules/.bin/vitest run` (full) | 2026-12-06T07:39:35Z | **0** | **61 files / 638 tests passed** |
| 4 | `./node_modules/.bin/vitest run <10 mission006 files>` | 2026-12-06T07:39:54Z | **0** | **10 files / 328 tests passed** |
| 5 | `./node_modules/.bin/vitest run tests/mission07-integration.test.ts` | 2026-12-06T07:39:56Z | **0** | **1 file / 47 tests passed** |
| 6 | `./node_modules/.bin/vitest run tests/match.test.ts` | 2026-12-06T07:39:57Z | **0** | **1 file / 2 tests passed** |
| 7 | `./node_modules/.bin/vitest run <8 mission012 files>` | 2026-12-06T07:39:58Z | **0** | **8 files / 73 tests passed** |
| 8 | `./node_modules/.bin/next build` | 2026-12-06T07:40:02Z | **0** | Compiled successfully; static pages generated |
| 9 | `./node_modules/.bin/tsx scripts/mission12-benchmark.ts` | 2026-12-06T07:40:50Z | **0** | 100k synthetic, ~41.5k rec/s, 243 MB heap |

## Mission012-specific test files (command #7)

`tests/normalize.test.ts tests/lifecycle.test.ts tests/dedupe.test.ts tests/enrichment.test.ts tests/pipeline.test.ts tests/sources.test.ts tests/observability.test.ts tests/mission12-benchmark.test.ts`
→ 8 files / 73 tests, all passing.

## Mission006 regression (command #4)

10 files:
`tests/mission06-adversarial-suite.test.ts tests/mission06-bare-skill-conflicts.test.ts tests/mission06-canonical-contradiction.test.ts tests/mission06-context-separation.test.ts tests/mission06-evidence-guard.test.ts tests/mission06-negation-contractions.test.ts tests/mission06-requirement-extraction.test.ts tests/mission06-round3-skill-and-negation-scope.test.ts tests/mission06-round4-skill-level-attitude-compound.test.ts tests/mission06-round5-years-predicate-context.test.ts`
→ 10 files / 328 tests, all passing. Protected engine `src/lib/jobs/match.ts`
SHA-256 verified unchanged: `f2c038d0067b6ef233fe7b6efcbd9743b43c93687e58fab72dc9131570e85a5`.

## Mission007 regression (command #5)

`tests/mission07-integration.test.ts` → 1 file / 47 tests, all passing.

## Production build (command #8)

`./node_modules/.bin/next build` → exit 0, "Compiled successfully", static
pages generated.

## Benchmark (command #9)

`scripts/mission12-benchmark.ts` → exit 0. Output:
```
records=100000 stored=90000 merged=10000 rejected=0
durationMs=2411 throughput=41482 rec/s
heapUsedMb=243.2 rssMb=342.5
```
**Synthetic, in-memory, no DB writes, no enrichment.** Throughput varies with
machine load (prior runs: ~60–66k rec/s). Not a production figure.

---

## Regression-count discrepancy: Mission006 (328 vs 330) and Mission007 (49 vs 47)

**Mission012 summary reports:** Mission006 = **328**, Mission007 = **49**.
**Earlier accepted evidence reports:** Mission006 = **330**, Mission007 = **47**.

### Root cause: categorization of the same 2 tests in `tests/match.test.ts`

The difference is **entirely** whether the 2 tests in `tests/match.test.ts`
(a base Mission006 match-engine test file) are counted under Mission006 or
under Mission007. **No test was added, removed, moved, consolidated, or
duplicated.** The two counts are the same set of tests, partitioned differently.

### Exact evidence

**Earlier accepted evidence counted `match.test.ts` under Mission006:**
- `docs/mission08/TEST-RESULTS.md:16` — command
  `./node_modules/.bin/vitest run tests/mission06-*.test.ts tests/match.test.ts`
  → **330 tests / 11 files**.
- `checkpoints/mission07/REGRESSION-RESULTS.txt:2` — "330 passed (330)".
- `docs/mission07-testing.md:26` — "`tests/mission06-*.test.ts` +
  `tests/match.test.ts` — **330 tests / 11 files**".
- `checkpoints/mission07/REPORT.md:53` — `vitest run tests/mission06-*.test.ts tests/match.test.ts` → 330 tests / 11 files.
- So: **10 mission006 files (328) + `match.test.ts` (2) = 330, 11 files.**

**Earlier accepted evidence counted Mission007 as `mission07-integration.test.ts` only:**
- `docs/mission08/TEST-RESULTS.md:17` — command
  `./node_modules/.bin/vitest run tests/mission07-integration.test.ts`
  → **47 tests**.
- `docs/mission07-acceptance-report.md:79,96` — `tests/mission07-integration.test.ts` (47 tests); "47 tests passed".
- So Mission007 = **47** (integration file alone).

**Mission012 summary reallocated `match.test.ts` to Mission007:**
- `docs/mission12/TEST-RESULTS.md:14` — Mission006 = **328** (the 10 mission006
  files only, **excluding** `match.test.ts`).
- `docs/mission12/TEST-RESULTS.md:15` — Mission007 = **49** =
  `tests/mission07-integration.test.ts` (47) **+** `tests/match.test.ts` (2).

### Reconciliation (verified this session)

| Component | Tests | Files |
|---|---|---|
| 10 `mission06-*.test.ts` files | 328 | 10 |
| `tests/match.test.ts` | 2 | 1 |
| `tests/mission07-integration.test.ts` | 47 | 1 |

- Earlier evidence: Mission006 = 328 + 2 = **330** (11 files); Mission007 = **47** (1 file). Total = **377**.
- Mission012 summary: Mission006 = **328** (10 files); Mission007 = 47 + 2 = **49** (2 files). Total = **377**.

**The totals are identical (377).** The 2-test `match.test.ts` file is the only
source of the difference, and it is counted in both missions' regression
selections depending on which mission's command included it. The canonical
Mission006 subset is explicitly documented as **10 files / 328 tests**
(`docs/mission06-acceptance-matrix.md:245`,
`checkpoints/mission06-post-correction-round5/README.md:52`), using
`npx vitest run tests/mission06 --exclude 'checkpoints/**'`.

### Conclusion

- **Test selection changed** in the sense that the Mission012 regression
  command for Mission007 added `tests/match.test.ts` and the Mission006 command
  omitted it (compared with the earlier accepted commands).
- **No tests were moved, consolidated, duplicated, or removed.**
- **No previously accepted regression test is no longer executed.** All 10
  mission006 files, `match.test.ts`, and `mission07-integration.test.ts` are
  present and passing (377 tests total).
- The counts represent the **same test definitions**, partitioned differently
  between the two missions.

### File lists used for each count

**Mission006 (328):** the 10 `tests/mission06-*.test.ts` files listed in
command #4 above.

**Mission006 (330, earlier):** the same 10 files **+** `tests/match.test.ts`.

**Mission007 (47):** `tests/mission07-integration.test.ts`.

**Mission007 (49, Mission012 summary):** `tests/mission07-integration.test.ts`
**+** `tests/match.test.ts`.

**No tests were changed to produce these numbers.**
