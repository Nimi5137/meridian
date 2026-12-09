# Mission06 Test Inventory

All test files that test or import `src/lib/jobs/match.ts`. Test counts are the
`it(` case counts in each file (verified against the vitest run in
`09-validation-logs/03-vitest.txt`).

| Path | Tests | Covers | Origin | Expectation changes during mission |
|------|------:|--------|--------|-----------------------------------|
| `tests/match.test.ts` | 2 | `matchSchema` output validation (compatibility export) | pre-Round 1 (existing) | none |
| `tests/mission06-canonical-contradiction.test.ts` | 72 | 13 canonical mandatory-contradiction examples + corrected expectations | added Round 1 | yes — recovered 06ZC expectations corrected (SD-1–SD-6) |
| `tests/mission06-adversarial-suite.test.ts` | 79 | adversarial dimensions A–H (positive/negative/conflict/scope/category/provenance/false-positive/regression) | added Round 1 | yes — recovered 06ZC expectations corrected (SD-1–SD-6) |
| `tests/mission06-requirement-extraction.test.ts` | 19 | requirement extraction: mandatory/preferred isolation, context, negation, no-invention, assessRequirement | added Round 1 | yes — Round 2 changed cases 1, 2, 6 (Defect A) |
| `tests/mission06-negation-contractions.test.ts` | 27 | negation contractions, BE-verb denials, speech-act, future-intention, punctuation | added Round 1 | yes — Round 2 strengthened the `"I wasn't certified in AWS."` case (Defect B) |
| `tests/mission06-bare-skill-conflicts.test.ts` | 17 | bare-skill genuine-positive/negative conflicts (Defect C) | added Round 1 | none (Round 1) |
| `tests/mission06-evidence-guard.test.ts` | 13 | evidence-sufficiency guard + score caps | added Round 1 | none |
| `tests/mission06-context-separation.test.ts` | 23 | Defect A extraction separation + conservative context assessment; Defect B BE-verb denials; required regression matrix M1–M13 | added Round 2 | new file |

**Mission06-relevant total: 8 files / 252 tests.**

## Notes

- `tests/match.test.ts` predates Mission06 and only exercises the `matchSchema`
  compatibility export (the schema shared with the production AI matcher). It does
  not exercise the deterministic engine functions.
- No shared test fixtures, helpers, factories, or mocks exist: every Mission06 test
  file is self-contained and imports only from `../src/lib/jobs/match` and `vitest`.
  See `04-test-fixtures-and-helpers/README.md`.
- The full `npx vitest run` (see validation log) collects 56 files / 690 tests,
  because 7 duplicate Mission06 test files inside
  `checkpoints/mission06-post-correction-round2/tests/` are re-collected by the
  vitest glob (`checkpoints/**` is not in the exclude list). The canonical
  `tests/` directory contains 49 test files. This duplication is disclosed in
  `README-REVIEW-GUIDE.md` and `09-validation-logs/`.
