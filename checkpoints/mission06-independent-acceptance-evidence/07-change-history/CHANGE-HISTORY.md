# Mission06 — Change History & Decision Record

This document records the full historical arc for Mission06 and 06U–06ZC, the
original 06ZC rejection, the first fresh-rebuild rejection, the Round-1
correction, the Round-1 independent-review findings, and the Round-2 correction.

**Convention:** items marked **[documented fact]** come from a file in the
workspace (cited). Items marked **[Arena interpretation]** are Arena's
synthesis of the available evidence, not a direct quotation. Disagreements and
rejected approaches are preserved, not summarized away.

## 1. 06U–06ZC (original campaign) — [documented fact + Arena interpretation]

- The original Mission06 (06U–06ZC) production source was a large
  `src/lib/jobs/match.ts` (the handoff cited final lines ~1611–2432) plus
  extensive adversarial tests. **[documented fact]** See
  `12-historical-checkpoints/06zc-recovered/RECOVERY_MANIFEST.md`.
- The workspace was reset to the bare initial commit (`99017ee`), and the
  original production source became **unrecoverable**. **[documented fact]**
  `RECOVERY_MANIFEST.md` states the handoff "is **not** the complete production
  source."
- **Recovered artifacts** (`recovery-06zc/`, preserved untouched):
  - `tests/mission06r-match-guard-adversarial.test.ts` — 1276 lines, **228** `it(` cases (verbatim).
  - `tests/mission06z-extended-adversarial.test.ts` — **76** `it(` cases (content-complete; blank-line formatting differs cosmetically). The manifest corrects a prior "116 cases" arithmetic error to the actual **76**.
  - `src/lib/jobs/match.ts` — **PARTIAL**: only the final 822 lines
    (`match.ts.PART2-FINAL-822-LINES.INCOMPLETE.txt`). **[documented fact]**

## 2. Original 06ZC rejection — [documented fact]

The recovered 06ZC adversarial tests encoded expectations that **contradicted the
campaign's mandatory contradiction semantics**. These were rejected and corrected
(SD-1–SD-6 in `../06-semantic-decisions/mission06-semantic-decisions.md`):

- SD-1: lone explicit experience denial → CONTRADICTED (was UNVERIFIED).
- SD-2: `"I use AWS. I do not have AWS experience."` → CONTRADICTED (was UNVERIFIED).
- SD-3: non-genuine positive (training/study/intent) does not create conflict → CONTRADICTED.
- SD-4: cross-subject contamination forbidden → AWS experience CONTRADICTED.
- SD-5: same exact claim pos+neg → UNVERIFIED (correct, preserved).
- SD-6: positive about another category not required for contradiction.

The original recovered files were **preserved untouched** in `recovery-06zc/`.

## 3. First fresh-rebuild rejection — [documented fact]

Because the 06ZC source was unrecoverable, Mission06 was **rebuilt fresh**
(Path B, explicitly authorized) as a new implementation in `src/lib/jobs/match.ts`.
The first fresh-rebuild submission was **rejected** by independent review, which
found residual defects. **[Arena interpretation]** The rejection is reflected in
the existence of the Round-1 correction checkpoint
(`mission06-pre-correction.zip`, SHA256 `e1fe77f3…`) and the Round-1
post-correction checkpoint (`mission06-post-correction.zip`, SHA256 `8b82d540…`).

## 4. Round-1 correction — [documented fact]

Round-1 corrections addressed defects A/B/C (reported-speech, future-intention,
bare-skill conflicts, contraction expansion, conservative requirement extraction).
See `mission06-semantic-decisions.md` SD-18–SD-22 and
`mission06-change-report.md`. The Round-1 post-correction checkpoint
(`8b82d540…`) was produced and delivered.

## 5. Round-1 independent-review findings — [documented fact]

The Round-1 independent review (packaged in `round1-independent-review-package/`)
found **two residual defects** in the Round-1 post-correction state:

- **Defect A** — `extractRequirements()` kept numeric/level tokens inside `text`
  while duplicating them in `context`, so `assessRequirement()` assessed a
  level-qualified string.
- **Defect B** — `"I wasn't certified in AWS."` (negated BE-verb) returned
  `UNVERIFIED` because a negated BE-verb is not a possession verb, so
  `negatesPossession` was false.

The review also recorded the **migration discrepancy** (40 files on disk vs a
historical "50 / `666b7a52…`" note) and the **test-suite discrepancy** (44 files
/ 341 tests on disk vs a historical "103 files / 1,543 tests" note). Both were
resolved as **unrecoverable self-referential figures** with no supporting repo
artifact — see `round1-independent-review-package/README.md` §3–§4.

## 6. Round-2 correction — [documented fact]

Round-2 corrected Defect A and Defect B in `src/lib/jobs/match.ts` and tests
(SD-23–SD-25):

- **SD-23 (Defect A):** qualification text isolated from years/level context.
- **SD-24 (Defect A):** requirement context verified conservatively.
- **SD-25 (Defect B):** negated BE-verb certification predicates negate
  certification possession (`predicateNegatesCertPossession()`).

Round-2 produced the `mission06-post-correction-round2.zip` checkpoint
(SHA256 `c3facb63…`).

## 7. Every test-expectation change (with justification)

### Round 1 (fresh rebuild → correction)

| Original assertion (recovered 06ZC) | New assertion | File / test | Reason | Authorizing decision | Reviewer-approved? |
|---|---|---|---|---|---|
| lone denial → UNVERIFIED | → CONTRADICTED | `mission06-canonical-contradiction.test.ts` (C1–C4) | mandatory semantics: explicit exact-claim negative is self-sufficient | SD-1 | Round-1 review (this is the correction being reviewed) |
| `"I use AWS. I do not have AWS experience."` → UNVERIFIED | → CONTRADICTED | adversarial D1/C04 | "use" is not a genuine experience positive | SD-2 | as above |
| non-genuine positive + denial → UNVERIFIED | → CONTRADICTED | adversarial D2/D3/C05 | training/study/intent not a genuine positive | SD-3 | as above |
| `"I have Python experience. I do not have AWS experience."` → AWS UNVERIFIED | → AWS CONTRADICTED | canonical S1/M06 | no cross-subject contamination | SD-4 | as above |
| (correct, preserved) same-claim pos+neg → UNVERIFIED | UNVERIFIED | canonical K1/M07 | rule 4 | SD-5 | preserved |

### Round 2 (Defect A / Defect B)

| Original assertion (Round-1 post-correction) | New assertion | File / test | Reason | Authorizing decision | Reviewer-approved? |
|---|---|---|---|---|---|
| `text` = `"5 years of AWS experience"` | `text` = `"AWS experience"`, `context` = `"5 years"` | `mission06-requirement-extraction.test.ts` case 1 | Defect A: isolate qualification from context | SD-23 | pending (this package) |
| `text` = `"3 years of Python experience"` | `text` = `"Python experience"`, `context` = `"3 years"` | case 2 | Defect A | SD-23 | pending |
| case 6: category `experience`, `text` = `"proficient in SQL"` | category `skill`, `text` = `"SQL"`, `context` = `"proficient"` | case 6 | Defect A: "proficient" is a level context, not the qualification | SD-23 | pending |
| `"I wasn't certified in AWS."` test only asserted consistency (both UNVERIFIED) | asserts `CONTRADICTED`, plus explicit `"I was not/am not certified"` cases | `mission06-negation-contractions.test.ts` | Defect B: negated BE-verb denies certification possession | SD-25 | pending |

## 8. Historical discrepancies (preserved, not reconciled)

- **Migrations:** current on-disk = **40 files**, digest `f7395af0…`. Historical
  baseline note = **50 files**, digest `666b7a52…` (found only in
  `checkpoints/campaign-pre/STATE_REPORT.md`, a self-referential note with no
  supporting repo artifact). **Preserved as-is; not reconciled.**
- **Test inventory:** current on-disk = **49 canonical test files** in `tests/`
  (full vitest run also re-collects 7 duplicate checkpoint copies → 56 files /
  690 tests). Historical note = **103 files / 1,543 tests** (self-referential,
  no supporting artifact). **Preserved as-is; not reconciled.**

See `round1-independent-review-package/README.md` §3–§4 for the full evidence-based
resolution of both discrepancies.

## 9. Files

- Current semantic decisions: `../06-semantic-decisions/mission06-semantic-decisions.md`.
- Current change report: `../06-semantic-decisions/mission06-change-report.md`.
- Current acceptance matrix: `../06-semantic-decisions/mission06-acceptance-matrix.md`.
- Current acceptance report: `../06-semantic-decisions/mission06-acceptance-report.md`.
- Round-1 independent review package: `round1-independent-review-package/`.
- 06ZC recovery manifest: `../12-historical-checkpoints/06zc-recovered/RECOVERY_MANIFEST.md`.
