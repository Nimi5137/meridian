# Validation Logs

All four gates were run against the **exact current source state** (the Round-2
corrected `src/lib/jobs/match.ts` and the current `tests/`), **before** any
packaging `.ts` copies were placed in the workspace (packaging copies are stored
with a `.txt` suffix to avoid glob pollution — see `README-REVIEW-GUIDE.md` §10).

All runs: working directory `/home/user/meridian`, Node v22.22.3, npm 10.9.8.

| Log file | Command | Exit code | Result |
|----------|---------|----------:|--------|
| `01-tsc.txt` | `npx tsc --noEmit` | **0** | PASS (no output = clean) |
| `02-eslint.txt` | `npx eslint src/lib/jobs/match.ts tests/mission06-*.test.ts` | **0** | PASS (0 errors, 0 warnings) |
| `03-vitest.txt` | `npx vitest run` | **0** | PASS — see counts below |
| `04-build.txt` | `npm run build` | **0** | PASS (compiled successfully, 19/19 static pages) |

## Vitest counts — important disclosure

The full `npx vitest run` reports **56 files / 690 tests, all passing (exit 0)**.

This count **includes 7 duplicate Mission06 test files** located at
`checkpoints/mission06-post-correction-round2/tests/*.test.ts`, which the vitest
glob re-collects because `checkpoints/**` is **not** in the vitest `exclude` list
(`vitest.config.mts` excludes only `node_modules`, `dist`, `.{idea,git,cache,output,temp}`,
and `recovery-06zc/**`).

- **Canonical `tests/` directory: 49 test files.**
- **Duplicate checkpoint copies re-collected: 7 files** (the mission06 test files
  inside the Round-2 checkpoint directory).
- 56 = 49 + 7; the 7 duplicates re-run the same 250 Mission06 tests, inflating the
  total to 690.

The Mission06-relevant canonical set is **8 files / 252 tests** (7 mission06 files
= 250 tests, plus `match.test.ts` = 2 tests). This is the authoritative inventory
for Mission06; the checkpoint duplicates are packaging/baseline artifacts, not
additional coverage.

**This is disclosed, not hidden.** The Round-2 change report stated "49 files /
440 tests"; the authoritative current full-suite count (with checkpoint duplicates)
is 56 files / 690 tests, and the canonical `tests/` count is 49 files. The
discrepancy is caused entirely by the checkpoint test copies being re-collected.

## No earlier-run reuse

Each log was produced by a fresh run in this packaging session. No gate result is
reported from an earlier run. The source that produced these logs is the current
`src/lib/jobs/match.ts` (SHA256 `9f4196a5…`, 1677 lines) and the current `tests/`.
